import { mockServices } from '@backstage/backend-test-utils';
import { Code, ConnectError } from '@connectrpc/connect';
import { connectNodeAdapter } from '@connectrpc/connect-node';
import http2 from 'http2';
import { AddressInfo } from 'net';
import { KagentClient } from './KagentClient';
import { A2AService } from './kagent/gen/a2a_pb';
import { SystemService as SystemServiceV1alpha1 } from './kagent/gen/kagent/api/v1alpha1/system_pb';
import { A2A_EXTENSIONS_HEADER } from './kagent/hitl';
import { probeKagentGrpc } from './kagent/reachability';
import { errorInfoDetail, withDetails } from './kagent/testing/errorInfo';
import { createFakeController } from './kagent/testing/fakeController';

/**
 * The transport for real: the fake controller behind a plaintext HTTP/2 (h2c)
 * server, spoken to over connect-node's native gRPC transport — the shape the
 * controller's `:8083` and the connectivity chart's route present. The
 * in-memory router transport the other suite uses skips the wire; this one
 * proves gRPC framing, HTTP/2 and the metadata actually cross it.
 */
describe('KagentClient over native gRPC (h2c)', () => {
  const logger = mockServices.logger.mock();
  const fake = createFakeController({
    agents: [{ namespace: 'kagent', name: 'sre-agent', ready: true }],
    turn: ({ message }) =>
      message.parts[0]?.content.case === 'text' &&
      message.parts[0].content.value === 'wait'
        ? { kind: 'long' }
        : { kind: 'reply', text: 'Streamed over h2c.' },
  });
  let server: http2.Http2Server;
  let origin: string;
  /** The raw HTTP/2 request headers, per request, as the socket saw them. */
  const rawHeaders: http2.IncomingHttpHeaders[] = [];
  const connections = new Set<http2.ServerHttp2Session>();

  beforeAll(async () => {
    const handler = connectNodeAdapter({ routes: fake.routes });
    server = http2.createServer((request, response) => {
      rawHeaders.push({ ...request.headers });
      handler(request, response);
    });
    server.on('session', connection => {
      connections.add(connection);
      connection.on('close', () => connections.delete(connection));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    connections.forEach(connection => connection.destroy());
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  function client() {
    return new KagentClient(
      { name: 'lab', apiBaseUrl: origin },
      logger,
      undefined,
      2_000,
      2_000,
    );
  }

  it('streams, cancels and lists over one HTTP/2 origin', async () => {
    const c = client();
    const options = { userToken: 'user-token' };

    // Started as agent-manager starts it; the portal never creates one.
    const { id } = fake.startSession(
      options.userToken,
      { namespace: 'kagent', name: 'sre-agent' },
      { requestId: 'req-h2c', name: 'Over the wire' },
    );

    const stream = await c.streamMessage(
      id,
      { namespace: 'kagent', name: 'sre-agent' },
      { messageId: 'm1', text: 'hello' },
      options,
      new AbortController().signal,
    );
    const text = await stream.text();
    expect(text).toContain('"state":"TASK_STATE_COMPLETED"');
    expect(text).toContain('Streamed over h2c.');

    const longTurn = await c.streamMessage(
      id,
      { namespace: 'kagent', name: 'sre-agent' },
      { messageId: 'm2', text: 'wait' },
      options,
      new AbortController().signal,
    );
    const reader = longTurn.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    const taskId = (
      JSON.parse(first.split('\n\n')[0].slice('data: '.length)) as {
        task: { id: string };
      }
    ).task.id;
    const canceled = (await c.cancelTask(id, taskId, options)) as {
      status: { state: string };
    };
    expect(canceled.status.state).toBe('TASK_STATE_CANCELED');
    for (;;) {
      const { done } = await reader.read();
      if (done) break;
    }

    const tasks = (await c.listSessionTasks(id, options)) as {
      tasks: unknown[];
    };
    expect(tasks.tasks).toHaveLength(2);

    // Every request crossed as gRPC over HTTP/2 with the bearer and, on the A2A
    // calls, the extension — and no identity or session header: the gateway
    // routes by the request's tenant and the message's context.
    expect(rawHeaders.length).toBeGreaterThan(0);
    for (const headers of rawHeaders) {
      expect(headers['content-type']).toMatch(/^application\/grpc/);
      expect(headers[':method']).toBe('POST');
      expect(headers.authorization).toBe('Bearer user-token');
      expect(headers['x-user-id']).toBeUndefined();
    }
    const a2a = rawHeaders.filter(h =>
      String(h[':path']).startsWith('/lf.a2a.v1.A2AService/'),
    );
    expect(a2a.length).toBeGreaterThanOrEqual(4);
    for (const headers of a2a) {
      expect(headers['x-kagent-agent-instance-id']).toBeUndefined();
      expect(headers[A2A_EXTENSIONS_HEADER]).toBe(
        'https://kagent.dev/extensions/hitl/v1, https://kagent.dev/extensions/usage/v1',
      );
    }
  });

  it('probes the origin as reachable with one unauthenticated call', async () => {
    // The fake refuses a missing token as the gateway does; a refusal is an
    // answer, and an answer is the proof.
    await expect(
      probeKagentGrpc(origin, { timeoutMs: 2_000 }),
    ).resolves.toEqual(expect.objectContaining({ reachable: true }));
    const probe = rawHeaders.at(-1)!;
    expect(probe[':path']).toBe('/kagent.api.v1.SystemService/GetVersion');
    expect(probe.authorization).toBeUndefined();
  });

  it('probes nothing listening as not reachable, with a reason from the code only', async () => {
    const result = await probeKagentGrpc('http://127.0.0.1:1', {
      timeoutMs: 2_000,
    });
    expect(result.reachable).toBe(false);
    expect(result.reason).toBe('connection refused (ECONNREFUSED)');
    expect(result.reason).not.toContain('127.0.0.1');
  });

  it("closes the probe's HTTP/2 session once it has settled", async () => {
    // The installations' transports keep a session alive between calls; a
    // probe must not leave one idling for connect-node's 15-minute default.
    const closed = new Promise<void>(resolve =>
      server.once('session', session => session.once('close', resolve)),
    );

    await probeKagentGrpc(origin, { timeoutMs: 2_000 });

    await expect(closed).resolves.toBeUndefined();
  });

  describe('a probe that runs out of budget', () => {
    // Accepts every stream and never answers, as a black-holed route behaves.
    let stalling: http2.Http2Server;
    let stallingOrigin: string;
    const sessions: http2.ServerHttp2Session[] = [];

    beforeAll(async () => {
      stalling = http2.createServer(() => undefined);
      stalling.on('session', session => sessions.push(session));
      await new Promise<void>(resolve =>
        stalling.listen(0, '127.0.0.1', resolve),
      );
      stallingOrigin = `http://127.0.0.1:${(stalling.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
      sessions.forEach(session => session.destroy());
      await new Promise<void>(resolve => stalling.close(() => resolve()));
    });

    it('is not reachable when the event loop had time to notice an answer', async () => {
      const result = await probeKagentGrpc(stallingOrigin, {
        timeoutMs: 50,
        loopMeter: () => () => 0.05,
      });

      expect(result).toEqual({
        reachable: false,
        reason: 'no answer within 50 ms',
        checkedAt: expect.any(Number),
      });
    });

    it('is inconclusive when this process was too busy to have noticed one', async () => {
      const result = await probeKagentGrpc(stallingOrigin, {
        timeoutMs: 50,
        loopMeter: () => () => 0.97,
      });

      expect(result).toEqual({
        reachable: false,
        reason:
          'no answer within 50 ms while this process was busy (event loop 97% utilised)',
        checkedAt: expect.any(Number),
        inconclusive: true,
      });
    });
  });
});

describe('KagentClient toward kagent 1.x over native gRPC (h2c)', () => {
  let server: http2.Http2Server;
  let origin: string;
  const connections = new Set<http2.ServerHttp2Session>();

  beforeAll(async () => {
    server = http2.createServer(
      connectNodeAdapter({
        routes: router => {
          router.service(SystemServiceV1alpha1, { getVersion: () => ({}) });
          router.service(A2AService, {
            // eslint-disable-next-line require-yield
            async *sendStreamingMessage() {
              throw withDetails(
                new ConnectError('resource conflict', Code.FailedPrecondition),
                errorInfoDetail({ reason: 'UNSUPPORTED_OPERATION' }),
              );
            },
          });
        },
      }),
    );
    server.on('session', connection => connections.add(connection));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    connections.forEach(connection => connection.destroy());
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  it('names a streamed send during an open turn a TurnActiveError', async () => {
    const client = new KagentClient(
      { name: 'lab', apiBaseUrl: origin },
      mockServices.logger.mock(),
      undefined,
      2_000,
      2_000,
    );

    await expect(
      client.streamMessage(
        '01a2a5ca-bf7b-7ed9-af94-009eef6f2042',
        { namespace: 'kagent', name: 'sre-agent' },
        { messageId: 'm1', text: 'hi' },
        { userToken: 'token' },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ name: 'TurnActiveError' });
  });
});
