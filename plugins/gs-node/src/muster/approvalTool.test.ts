import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { callMusterApprovalTool } from './approvalTool';

describe('MCP approval boundary', () => {
  let server: Server;
  let url: string;
  let redirect: boolean;
  let toolError: boolean;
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
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve())),
    );
  });

  function decide(token: string, workload?: string) {
    return callMusterApprovalTool({
      installation: {
        name: 'test',
        url,
        headers: {
          authorization: 'Bearer configured-credential',
          'x-muster-approval-client': 'configured-proof',
        },
      },
      token,
      workloadToken: workload,
      tool: 'core_approval_decide',
      arguments: { id: 'ABC', decision: 'approve', digest: 'displayed-digest' },
      timeoutMs: 2000,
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
    await expect(decide('alice', 'proof-one')).rejects.toThrow();
    expect(landingCalls).toBe(0);
  });

  it('does not retry a hidden or failed tool through the HTTP decision API', async () => {
    toolError = true;
    await expect(decide('alice', 'proof-one')).rejects.toThrow(
      'Approval tool refused',
    );
    expect(calls.filter(call => call.method === 'tools/call')).toHaveLength(1);
    expect(calls.every(call => call.path === '/mcp')).toBe(true);
  });
});
