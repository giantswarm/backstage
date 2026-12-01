import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { callMusterApprovalTool } from './approvalTool';

describe('MCP approval boundary', () => {
  let server: Server;
  let url: string;
  let redirect: boolean;
  let toolError: boolean;
  let legacy: boolean;
  let noReply: string | undefined;
  let httpStatus: number | undefined;
  let protocolError: boolean;
  let invalidJson: boolean;
  let inputRequired: boolean;
  let mismatchedDiscoveryId: boolean;
  let cleanupPending: boolean;
  let toolDelay: number;
  let discoveryDelay: number;
  let discoveryCompleted: boolean;
  let timers: Array<ReturnType<typeof setTimeout>>;
  let landingCalls: number;
  let calls: Array<{
    path: string;
    method: string;
    authorization?: string;
    workload?: string;
    arguments?: unknown;
  }>;

  beforeEach(async () => {
    redirect = false;
    toolError = false;
    legacy = false;
    noReply = undefined;
    httpStatus = undefined;
    protocolError = false;
    invalidJson = false;
    inputRequired = false;
    mismatchedDiscoveryId = false;
    cleanupPending = false;
    toolDelay = 0;
    discoveryDelay = 0;
    discoveryCompleted = false;
    timers = [];
    landingCalls = 0;
    calls = [];
    server = createServer(async (request, response) => {
      if (request.url === '/landing') landingCalls++;
      if (redirect) {
        response.writeHead(302, { location: '/landing' });
        response.end();
        return;
      }
      if (request.method !== 'POST') {
        if (request.method === 'DELETE' && cleanupPending) return;
        response.writeHead(405);
        response.end();
        return;
      }
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const message = JSON.parse(Buffer.concat(chunks).toString());
      calls.push({
        path: request.url!,
        method: message.method,
        authorization: request.headers.authorization,
        workload: request.headers['x-muster-approval-client'] as
          string | undefined,
        arguments: message.params?.arguments,
      });
      if (httpStatus) {
        response.writeHead(httpStatus, {
          'content-type': 'application/json',
          'www-authenticate': 'Bearer error="invalid_token"',
        });
        response.end(
          JSON.stringify({ error: 'invalid_token', token: 'private-response' }),
        );
        return;
      }
      if (legacy && message.method === 'server/discover') {
        response.writeHead(400);
        response.end('Session is not initialized');
        return;
      }
      if (
        message.method === noReply ||
        message.method === 'notifications/initialized'
      ) {
        response.writeHead(202);
        response.end();
        return;
      }
      if (invalidJson && message.method === 'tools/call') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end('{private-response');
        return;
      }
      if (protocolError && message.method === 'tools/call') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: message.id,
            error: { code: -32602, message: 'Unknown tool: private-response' },
          }),
        );
        return;
      }
      if (inputRequired && message.method === 'tools/call') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: message.id,
            result: {
              resultType: 'input_required',
              inputRequests: {
                approval: {
                  method: 'elicitation/create',
                  params: {
                    mode: 'url',
                    message: 'Open the approval page',
                    url: 'https://muster.example/approvals/ABC',
                    elicitationId: 'ABC',
                  },
                },
              },
              structuredContent: { status: 'approved' },
            },
          }),
        );
        return;
      }
      if (message.method === 'initialize') {
        response.writeHead(200, {
          'content-type': 'application/json',
          'mcp-session-id': 'fixture-session',
        });
        response.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: message.id,
            result: {
              protocolVersion: '2025-11-25',
              capabilities: { tools: {} },
              serverInfo: { name: 'approval-fixture', version: '1' },
            },
          }),
        );
        return;
      }
      const result =
        message.method === 'server/discover'
          ? {
              resultType: 'complete',
              supportedVersions: ['2026-07-28'],
              capabilities: { tools: {} },
              serverInfo: { name: 'approval-fixture', version: '1' },
            }
          : {
              resultType: 'complete',
              content: [],
              structuredContent: toolError
                ? { message: 'tool not found' }
                : { status: 'approved' },
              isError: toolError,
            };
      const send = () => {
        if (message.method === 'server/discover') discoveryCompleted = true;
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id:
              mismatchedDiscoveryId && message.method === 'server/discover'
                ? 'unrelated-request'
                : message.id,
            result,
          }),
        );
      };
      const delay =
        message.method === 'server/discover' ? discoveryDelay : toolDelay;
      if (delay) timers.push(setTimeout(send, delay));
      else send();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  });

  afterEach(async () => {
    for (const timer of timers) clearTimeout(timer);
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve())),
    );
  });

  function decide(
    personToken: string,
    workloadToken?: string,
    timeoutMs = 2000,
  ) {
    return callMusterApprovalTool({
      installation: {
        name: 'test',
        url,
        headers: {
          authorization: 'Bearer configured-credential',
          'x-muster-approval-client': 'configured-proof',
        },
      },
      personToken,
      workloadToken,
      tool: 'core_approval_decide',
      arguments: { id: 'ABC', decision: 'approve', digest: 'displayed-digest' },
      timeoutMs,
    });
  }

  it('isolates concurrent people and rotating workload proofs on real HTTP requests', async () => {
    await expect(
      Promise.all([decide('alice', 'proof-one'), decide('bob', 'proof-two')]),
    ).resolves.toEqual([{ status: 'approved' }, { status: 'approved' }]);
    await expect(decide('alice')).resolves.toEqual({ status: 'approved' });
    const toolCalls = calls.filter(call => call.method === 'tools/call');
    expect(toolCalls).toHaveLength(3);
    expect(toolCalls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          authorization: 'Bearer alice',
          workload: 'proof-one',
        }),
        expect.objectContaining({
          authorization: 'Bearer bob',
          workload: 'proof-two',
        }),
        expect.objectContaining({
          authorization: 'Bearer alice',
          workload: undefined,
        }),
      ]),
    );
    for (const call of toolCalls) {
      expect(call.path).toBe('/mcp');
      expect(call.arguments).toEqual({
        name: 'core_approval_decide',
        arguments: {
          id: 'ABC',
          decision: 'approve',
          digest: 'displayed-digest',
        },
      });
    }
  });

  it('does not follow redirects with either credential', async () => {
    redirect = true;
    await expect(decide('alice', 'proof-one')).resolves.toEqual({
      refusal: expect.objectContaining({ status: 502 }),
    });
    expect(landingCalls).toBe(0);
  });

  it('does not retry a hidden or failed tool through the HTTP decision API', async () => {
    toolError = true;
    await expect(decide('alice', 'proof-one')).resolves.toEqual({
      refusal: expect.objectContaining({ error: 'tool_error' }),
    });
    expect(calls.filter(call => call.method === 'tools/call')).toHaveLength(1);
    expect(calls.every(call => call.path === '/mcp')).toBe(true);
  });

  it.each(['server/discover', 'initialize', 'tools/call'])(
    'bounds a completed HTTP %s request with no RPC response',
    async method => {
      legacy = method === 'initialize';
      noReply = method;
      const started = Date.now();
      await expect(decide('alice', 'proof-one', 100)).resolves.toEqual({
        refusal: expect.objectContaining({ status: 504, error: 'timeout' }),
      });
      expect(Date.now() - started).toBeLessThan(1500);
      expect(calls.filter(call => call.method === method)).toHaveLength(1);
      expect(calls.filter(call => call.method === 'tools/call')).toHaveLength(
        method === 'tools/call' ? 1 : 0,
      );
    },
  );

  it('uses one deadline across discovery and the decision', async () => {
    discoveryDelay = 150;
    toolDelay = 300;
    const started = Date.now();
    await expect(decide('alice', 'proof-one', 350)).resolves.toEqual({
      refusal: expect.objectContaining({ status: 504, error: 'timeout' }),
    });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(discoveryCompleted).toBe(true);
    expect(calls.filter(call => call.method === 'tools/call')).toHaveLength(1);
  });

  it('bounds discovery when the HTTP response belongs to another RPC request', async () => {
    mismatchedDiscoveryId = true;
    await expect(decide('alice', 'proof-one', 100)).resolves.toEqual({
      refusal: expect.objectContaining({ status: 504, error: 'timeout' }),
    });
    expect(calls.map(call => call.method)).toEqual(['server/discover']);
  });

  it('bounds legacy session cleanup after a confirmed decision', async () => {
    legacy = true;
    cleanupPending = true;
    const started = Date.now();
    await expect(decide('alice', 'proof-one', 150)).resolves.toEqual({
      status: 'approved',
    });
    expect(Date.now() - started).toBeLessThan(1500);
    expect(calls.filter(call => call.method === 'tools/call')).toHaveLength(1);
  });

  it.each([401, 403, 503])(
    'preserves HTTP %i without exposing its body or retrying',
    async status => {
      httpStatus = status;
      const answer = await decide('alice', 'proof-one');
      expect(answer).toEqual({
        refusal: expect.objectContaining({
          status,
          error: status === 401 ? 'authentication_required' : 'http_error',
        }),
      });
      expect(JSON.stringify(answer)).not.toContain('private-response');
      expect(calls).toHaveLength(1);
    },
  );

  it('distinguishes a missing-tool protocol error from a network failure', async () => {
    protocolError = true;
    const answer = await decide('alice', 'proof-one');
    expect(answer).toEqual({
      refusal: expect.objectContaining({
        status: 502,
        error: 'protocol_error',
      }),
    });
    expect(JSON.stringify(answer)).not.toContain('private-response');
    expect(calls.filter(call => call.method === 'tools/call')).toHaveLength(1);
  });

  it('does not fulfill input or treat an input-required result as a decision', async () => {
    inputRequired = true;
    await expect(decide('alice', 'proof-one')).resolves.toEqual({
      refusal: expect.objectContaining({
        status: 502,
        error: 'protocol_error',
      }),
    });
    expect(calls.filter(call => call.method === 'tools/call')).toHaveLength(1);
  });

  it('distinguishes malformed JSON from a network failure', async () => {
    invalidJson = true;
    const answer = await decide('alice', 'proof-one');
    expect(answer).toEqual({
      refusal: expect.objectContaining({
        status: 502,
        error: 'protocol_error',
      }),
    });
    expect(JSON.stringify(answer)).not.toContain('private-response');
    expect(calls.filter(call => call.method === 'tools/call')).toHaveLength(1);
  });

  it('recognizes a network failure wrapped by protocol discovery', async () => {
    await expect(
      callMusterApprovalTool({
        installation: { name: 'test', url },
        personToken: 'alice',
        tool: 'core_approval_get',
        arguments: { id: 'ABC' },
        timeoutMs: 2000,
        fetchFn: async () => {
          throw new TypeError('fetch failed');
        },
      }),
    ).resolves.toEqual({
      refusal: expect.objectContaining({ status: 502, error: 'unreachable' }),
    });
    expect(calls).toHaveLength(0);
  });
});
