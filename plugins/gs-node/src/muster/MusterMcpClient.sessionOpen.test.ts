import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
import { AddressInfo } from 'net';
import { mockServices } from '@backstage/backend-test-utils';
import {
  MUSTER_SESSION_OPEN_TIMEOUT_MS,
  MusterMcpClient,
} from './MusterMcpClient';
import { MusterUnreachableError } from './musterUnreachable';

/** An HTTP server that answers every request with `answer`, recording each. */
class Endpoint {
  readonly requests: string[] = [];
  private readonly server: Server;
  private readonly open = new Set<ServerResponse>();
  url = '';

  constructor(
    private readonly answer: (
      req: IncomingMessage,
      res: ServerResponse,
    ) => void,
  ) {
    this.server = createServer((req, res) => {
      this.requests.push(`${req.method} ${req.url}`);
      this.open.add(res);
      res.on('close', () => this.open.delete(res));
      this.answer(req, res);
    });
  }

  async start(): Promise<void> {
    await new Promise<void>(resolve =>
      this.server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = this.server.address() as AddressInfo;
    this.url = `http://127.0.0.1:${port}/mcp`;
  }

  /** Requests still waiting for an answer. */
  get pending(): number {
    return this.open.size;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>(resolve => this.server.close(() => resolve()));
  }
}

const notFound = () =>
  new Endpoint((_req, res) => {
    res
      .writeHead(404, { 'content-type': 'text/plain' })
      .end('404 page not found');
  });

/** Takes every request and never answers it. */
const silent = () => new Endpoint(() => {});

async function failureOf(
  call: Promise<unknown>,
): Promise<MusterUnreachableError> {
  const error = await call.then(
    () => {
      throw new Error('expected the call to fail');
    },
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(MusterUnreachableError);
  return error as MusterUnreachableError;
}

describe('MusterMcpClient opening a session', () => {
  const logger = mockServices.logger.mock();
  let endpoint: Endpoint;
  let client: MusterMcpClient;

  async function serve(next: Endpoint) {
    endpoint = next;
    await endpoint.start();
    client = new MusterMcpClient(
      { name: 'wallaby', url: endpoint.url },
      logger,
    );
  }

  afterEach(async () => {
    await client.dispose();
    await endpoint.stop();
  });

  it('reports an address without an MCP endpoint as such, without retrying', async () => {
    await serve(notFound());

    const error = await failureOf(
      client.callTool('core_mcpserver_list', {}, { authToken: 't' }),
    );

    expect(error.message).toBe(
      'wallaby did not answer: no MCP endpoint answers at this address (HTTP 404)',
    );
    expect(error.endpointUnreachable).toBe(true);
    expect(
      endpoint.requests.filter(request => request.startsWith('POST')),
    ).toHaveLength(2);
  });

  it('gives up on a session that does not open within the deadline, and leaves no request behind', async () => {
    await serve(silent());
    const started = Date.now();

    const error = await failureOf(
      client.callTool('core_mcpserver_list', {}, { authToken: 't' }),
    );

    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(
      MUSTER_SESSION_OPEN_TIMEOUT_MS - 100,
    );
    expect(elapsed).toBeLessThan(MUSTER_SESSION_OPEN_TIMEOUT_MS + 1_500);
    expect(error.message).toBe(
      'wallaby did not answer: the MCP session did not open in time',
    );
    expect(error.endpointUnreachable).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(endpoint.pending).toBe(0);
  }, 15_000);

  it('bounds a call with progress the same way', async () => {
    await serve(silent());
    const started = Date.now();

    const error = await failureOf(
      client.callToolWithProgress(
        'x_tool',
        {},
        { authToken: 't', onProgress: () => {} },
      ),
    );

    expect(Date.now() - started).toBeLessThan(
      MUSTER_SESSION_OPEN_TIMEOUT_MS + 1_500,
    );
    expect(error.message).toBe(
      'wallaby did not answer: the MCP session did not open in time',
    );
    expect(error.endpointUnreachable).toBe(false);
  }, 15_000);
});
