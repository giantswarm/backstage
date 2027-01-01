import { mockServices } from '@backstage/backend-test-utils';
import { ConfigReader } from '@backstage/config';
import { Code, ConnectError, createRouterTransport } from '@connectrpc/connect';
import {
  deriveKagentApiBaseUrl,
  isTransportFailure,
  KagentClient,
  readKagentInstallationsFromConfig,
  TURN_PENDING_ERROR_NAME,
} from './KagentClient';
import { httpStatusOf, kagentFailureOf } from './kagent/errors';
import {
  errorInfoDetail,
  sendNotAccepted,
  turnActive,
  withDetails,
} from './kagent/testing/errorInfo';
import {
  A2A_EXTENSIONS_HEADER,
  HITL_EXTENSION_URI,
  REQUESTED_A2A_EXTENSIONS,
} from './kagent/hitl';
import { A2A_PROTOCOL_VERSION, A2A_VERSION_HEADER } from './kagent/protocol';
import {
  createFakeController,
  FakeController,
  FakeControllerOptions,
  TurnScript,
} from './kagent/testing/fakeController';

const installation = { name: 'gazelle', apiBaseUrl: 'https://kagent.test' };
const logger = mockServices.logger.mock();
const USER = { userToken: 'user-token' };
const OTHER = { userToken: 'other-token' };
const AGENT = { namespace: 'kagent', name: 'sre-agent' };
const AGENTS: NonNullable<FakeControllerOptions['agents']> = [
  { namespace: 'kagent', name: 'sre-agent', ready: true },
  { namespace: 'kagent', name: 'orphan', ready: false },
];

/** A client wired to a fresh fake controller over an in-memory transport. */
function build(options: FakeControllerOptions = {}) {
  const fake = createFakeController({ agents: AGENTS, ...options });
  const client = new KagentClient(
    installation,
    logger,
    createRouterTransport(fake.routes),
    500,
    800,
  );
  return { fake, client };
}

/** Start a session, as agent-manager does, and return its id. */
function created(
  fake: FakeController,
  requestId = 'req-1',
  options = USER,
  agent = AGENT,
): string {
  return fake.startSession(options.userToken, agent, {
    requestId,
    name: 'Ingress check',
  }).id;
}

/** Drain a streaming Response into its SSE `data:` payloads, parsed. */
async function frames(response: Response): Promise<unknown[]> {
  const text = await response.text();
  return text
    .split('\n\n')
    .filter(Boolean)
    .map(frame => {
      expect(frame.startsWith('data: ')).toBe(true);
      return JSON.parse(frame.slice('data: '.length));
    });
}

describe('deriveKagentApiBaseUrl', () => {
  it('derives the gRPC origin on the controller route hostname, with no path', () => {
    expect(deriveKagentApiBaseUrl('gazelle.example.io')).toBe(
      'https://agentgateway.gazelle.example.io',
    );
    expect(deriveKagentApiBaseUrl(undefined)).toBeUndefined();
  });
});

describe('readKagentInstallationsFromConfig', () => {
  it('preserves an empty allowlist when fleet entries enable kagent', () => {
    const config = new ConfigReader({
      gs: {
        installations: {
          gazelle: {
            baseDomain: 'gazelle.example.io',
            agentPlatform: { kagent: { enabled: true } },
          },
        },
      },
      agentPlatform: { kagent: { installations: {} } },
    });

    expect(readKagentInstallationsFromConfig(config, logger).size).toBe(0);
  });

  it('derives one origin per installation with a baseDomain', () => {
    const config = new ConfigReader({
      gs: {
        installations: {
          gazelle: { baseDomain: 'gazelle.example.io' },
          noDomain: {},
        },
      },
    });
    const result = readKagentInstallationsFromConfig(config, logger);
    expect([...result.values()]).toEqual([
      {
        name: 'gazelle',
        apiBaseUrl: 'https://agentgateway.gazelle.example.io',
      },
    ]);
  });

  it('treats an explicit block as the allowlist, stripping a trailing slash', () => {
    const config = new ConfigReader({
      gs: {
        installations: {
          gazelle: { baseDomain: 'gazelle.example.io' },
          golem: { baseDomain: 'golem.example.io' },
        },
      },
      agentPlatform: {
        kagent: {
          installations: {
            golem: { apiBaseUrl: 'http://kagent-controller.kagent.svc:8083/' },
            lab: { apiBaseUrl: 'kagent-controller.kagent.svc:8083' },
          },
        },
      },
    });
    const result = readKagentInstallationsFromConfig(config, logger);
    expect([...result.values()]).toEqual([
      { name: 'golem', apiBaseUrl: 'http://kagent-controller.kagent.svc:8083' },
    ]);
    // `lab` had no scheme and was skipped with a warning; `gazelle` is not in
    // the allowlist.
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("installation 'lab'"),
      expect.anything(),
    );
  });
  it('uses a tunnel for an allowlisted target and never adds targets to the allowlist', () => {
    const config = new ConfigReader({
      gs: {
        installations: {
          gazelle: {
            baseDomain: 'gazelle.example.io',
            agentPlatform: {
              agentgateway: {
                origin: 'https://agentgateway-gazelle.example.io',
              },
            },
          },
          golem: {
            baseDomain: 'golem.example.io',
            agentPlatform: { kagent: { enabled: true } },
          },
          wombat: {
            baseDomain: 'wombat.example.io',
            agentPlatform: {
              kagent: { enabled: true },
              agentgateway: {
                origin: 'https://agentgateway-wombat.agent-platform.svc:8443/',
              },
            },
          },
          snail: {
            baseDomain: 'snail.example.io',
            agentPlatform: {
              muster: { enabled: true },
              kagent: { enabled: false },
            },
          },
        },
      },
      agentPlatform: {
        kagent: {
          installations: {
            wombat: {},
            gazelle: { apiBaseUrl: 'https://explicit.gazelle.example.io' },
          },
        },
      },
    });
    const result = readKagentInstallationsFromConfig(config, logger);
    expect([...result.values()]).toEqual([
      {
        name: 'wombat',
        apiBaseUrl: 'https://agentgateway-wombat.agent-platform.svc:8443',
      },
      {
        name: 'gazelle',
        apiBaseUrl: 'https://explicit.gazelle.example.io',
      },
    ]);
  });

  it('derives kagent routes only for fleet entries with kagent enabled or unspecified', () => {
    const config = new ConfigReader({
      gs: {
        installations: {
          gazelle: { baseDomain: 'gazelle.example.io' },
          snail: {
            baseDomain: 'snail.example.io',
            agentPlatform: { kagent: { enabled: false } },
          },
        },
      },
    });
    const result = readKagentInstallationsFromConfig(config, logger);
    expect([...result.keys()]).toEqual(['gazelle']);
  });
});

describe('KagentClient against a fake controller', () => {
  describe('listSessionAgents', () => {
    it("lists everyone's sessions by id and Agent where all_creators is granted", async () => {
      const { fake, client } = build({ allCreators: ['dev@lab.local'] });
      const mine = created(fake, 'req-1', USER);
      const theirs = created(fake, 'req-2', OTHER);
      const result = await client.listSessionAgents(USER);
      expect(result.available).toBe(true);
      expect(result.sessions).toEqual(
        expect.arrayContaining([
          { id: mine, agent: AGENT },
          { id: theirs, agent: AGENT },
        ]),
      );
      // Nothing but the id and the Agent.
      expect(Object.keys(result.sessions[0]).sort()).toEqual(['agent', 'id']);
    });

    it('answers not available, without failing, where it is refused', async () => {
      const { fake, client } = build();
      created(fake, 'req-2', OTHER);
      await expect(client.listSessionAgents(USER)).resolves.toEqual({
        available: false,
        sessions: [],
      });
    });
  });

  describe('identity', () => {
    it('sends the bearer and never an identity header, on every RPC', async () => {
      const { fake, client } = build();
      const id = created(fake);
      await client.listSessions(USER);
      await client.getSession(id, USER);
      await client.updateSessionName(id, 'Renamed', USER);
      await client.listSessionTasks(id, USER);
      await client.getMe(USER);
      await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'hi' },
        USER,
      );
      const response = await client.streamMessage(
        id,
        AGENT,
        { messageId: 'm2', text: 'hi again' },
        USER,
        new AbortController().signal,
      );
      await frames(response);
      await client.deleteSession(id, USER);

      const services = new Set(
        fake.calls.map(call => `${call.service}/${call.method}`),
      );
      expect(services).toEqual(
        new Set([
          'SessionService/ListSessions',
          'SessionService/GetSession',
          'SessionService/UpdateSessionName',
          'A2AService/ListTasks',
          'SystemService/GetCurrentUser',
          'A2AService/SendMessage',
          'A2AService/SendStreamingMessage',
          'SessionService/DeleteSession',
        ]),
      );
      for (const call of fake.calls) {
        expect(call.headers.authorization).toBe('Bearer user-token');
        // D4: the gateway derives the identity from the verified token and drops
        // any inbound identity header. Sending one would be dead weight at best
        // and impersonation at worst, so the client never does: no `x-user-id`,
        // and no other `x-` header than the instance route on the A2A calls.
        expect(call.headers['x-user-id']).toBeUndefined();
        expect(
          Object.keys(call.headers).filter(name => name.startsWith('x-')),
        ).toEqual([]);
      }
    });

    // Not Backstage's AuthenticationError: the page reads that name as the
    // portal refusing the session token.
    it("maps a refused token to the installation's own 401", async () => {
      const { client } = build();
      await expect(
        client.listSessions({ userToken: 'nope' }),
      ).rejects.toMatchObject({
        name: 'InstallationAuthenticationError',
        statusCode: 401,
        message: expect.stringContaining(': token missing or invalid'),
      });
      await expect(client.getMe({})).rejects.toMatchObject({
        name: 'InstallationAuthenticationError',
      });
    });

    it('answers the claims the controller resolved for the caller', async () => {
      const { client } = build();
      await expect(client.getMe(USER)).resolves.toEqual({
        sub: 'dev@lab.local',
      });
      await expect(client.getMe(OTHER)).resolves.toEqual({
        sub: 'other@lab.local',
      });
    });
  });

  describe('agent namespaces', () => {
    it('answers the namespaces of the Agents the caller may list, once each and sorted', async () => {
      const { client } = build({
        agents: [
          { namespace: 'org-b', name: 'sales', ready: true },
          { namespace: 'kagent', name: 'sre-agent', ready: true },
          { namespace: 'org-a', name: 'triage', ready: true },
          { namespace: 'org-a', name: 'review', ready: true },
        ],
        listableNamespaces: { 'dev@lab.local': ['kagent', 'org-a'] },
      });

      await expect(client.listAgentNamespaces(USER)).resolves.toEqual({
        namespaces: ['kagent', 'org-a'],
      });
      // A person the authorizer does not narrow lists every namespace, as
      // `noop` mode answers.
      await expect(client.listAgentNamespaces(OTHER)).resolves.toEqual({
        namespaces: ['kagent', 'org-a', 'org-b'],
      });
    });

    it('walks every page of the Agents', async () => {
      const { AgentService } =
        require('./kagent/gen/kagent/api/v1/agents_pb') as typeof import('./kagent/gen/kagent/api/v1/agents_pb');
      const tokens: string[] = [];
      const client = new KagentClient(
        installation,
        logger,
        createRouterTransport(router => {
          router.service(AgentService, {
            listAgents: request => {
              const token = request.page?.pageToken ?? '';
              tokens.push(token);
              return token === ''
                ? {
                    agents: [{ ref: { namespace: 'org-b', name: 'a' } }],
                    page: { nextPageToken: 'p2' },
                  }
                : { agents: [{ ref: { namespace: 'org-a', name: 'b' } }] };
            },
          });
        }),
        500,
        500,
      );

      await expect(client.listAgentNamespaces(USER)).resolves.toEqual({
        namespaces: ['org-a', 'org-b'],
      });
      expect(tokens).toEqual(['', 'p2']);
    });

    it('logs that it stopped before the last page of the Agents', async () => {
      const { AgentService } =
        require('./kagent/gen/kagent/api/v1/agents_pb') as typeof import('./kagent/gen/kagent/api/v1/agents_pb');
      const ownLogger = mockServices.logger.mock();
      const client = new KagentClient(
        installation,
        ownLogger,
        createRouterTransport(router => {
          router.service(AgentService, {
            listAgents: () => ({
              agents: [{ ref: { namespace: 'org-a', name: 'a' } }],
              page: { nextPageToken: 'more' },
            }),
          });
        }),
        500,
        500,
      );

      await expect(client.listAgentNamespaces(USER)).resolves.toEqual({
        namespaces: ['org-a'],
      });
      expect(ownLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining('it has more'),
      );
    });
  });

  describe('sessions are Session records', () => {
    it('lists only the caller’s sessions, walking every page', async () => {
      const { fake, client } = build();
      for (let i = 0; i < 3; i += 1) {
        created(fake, `mine-${i}`);
      }
      created(fake, 'theirs', OTHER);

      const mine = (await client.listSessions(USER)) as {
        sessions: { creator: string }[];
      };
      const theirs = (await client.listSessions(OTHER)) as {
        sessions: { creator: string }[];
      };

      expect(mine.sessions).toHaveLength(3);
      expect(mine.sessions.every(i => i.creator === 'dev@lab.local')).toBe(
        true,
      );
      expect(theirs.sessions).toHaveLength(1);
    });

    it('says a listing cut at the page limit is truncated', async () => {
      const { SessionService } =
        require('./kagent/gen/kagent/api/v1/sessions_pb') as typeof import('./kagent/gen/kagent/api/v1/sessions_pb');
      let calls = 0;
      const client = new KagentClient(
        installation,
        logger,
        createRouterTransport(router => {
          router.service(SessionService, {
            listSessions() {
              calls += 1;
              // Always another page: a listing longer than the limit.
              return { sessions: [], page: { nextPageToken: `p${calls}` } };
            },
          });
        }),
        500,
        500,
      );

      expect(await client.listSessions(USER)).toEqual({ truncated: true });
      expect(calls).toBe(20);
    });

    it('says nothing of truncation when the listing ends', async () => {
      const { fake, client } = build();
      created(fake, 'only');

      const listing = (await client.listSessions(USER)) as Record<
        string,
        unknown
      >;

      expect(listing).not.toHaveProperty('truncated');
    });

    it('narrows the listing to one Agent on request', async () => {
      const { fake, client } = build({
        agents: [
          ...AGENTS,
          { namespace: 'kagent', name: 'other', ready: true },
        ],
      });
      created(fake, 'a');
      created(fake, 'b', USER, { namespace: 'kagent', name: 'other' });

      const narrowed = (await client.listSessions(USER, {
        agent: { namespace: 'kagent', name: 'other' },
      })) as { sessions: { agent: { ref: { name: string } } }[] };

      expect(narrowed.sessions.map(i => i.agent.ref.name)).toEqual(['other']);
    });

    it('answers an empty listing without a sessions key, which is an empty list', async () => {
      const { client } = build();
      expect(await client.listSessions(USER)).toEqual({});
    });

    it('reads, renames and deletes one session, scoped to the caller', async () => {
      const { fake, client } = build();
      const id = created(fake);

      expect(await client.getSession(id, USER)).toEqual({
        session: expect.objectContaining({ id, name: 'Ingress check' }),
      });
      // Somebody else's session is indistinguishable from a missing one.
      await expect(client.getSession(id, OTHER)).rejects.toMatchObject({
        name: 'NotFoundError',
      });

      expect(await client.updateSessionName(id, 'Renamed', USER)).toEqual({
        session: expect.objectContaining({ id, name: 'Renamed' }),
      });
      await expect(
        client.updateSessionName(id, 'x'.repeat(201), USER),
      ).rejects.toMatchObject({ name: 'InputError' });

      expect(await client.deleteSession(id, USER)).toEqual({
        session: expect.objectContaining({
          id,
          state: 'RUNTIME_STATE_DELETING',
        }),
      });
      expect(fake.sessions.has(id)).toBe(false);
      await expect(client.getSession(id, USER)).rejects.toMatchObject({
        name: 'NotFoundError',
      });
    });
  });

  describe('turns over A2A v1', () => {
    it('addresses a turn to the Agent with the session’s context, so no new session starts', async () => {
      const { fake, client } = build();
      const id = created(fake);

      await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm0', text: 'hello' },
        USER,
      );

      const send = fake.calls.find(call => call.method === 'SendMessage')!;
      expect(send.tenant).toBe('kagent/sre-agent');
      expect(send.headers['x-kagent-agent-instance-id']).toBeUndefined();
      expect(fake.sessions.size).toBe(1);
      expect(fake.tasks.get(id)?.[0]?.task.contextId).toBe(id);
    });

    it('sends the images of a message as raw parts after its text', async () => {
      const { fake, client } = build();
      const id = created(fake);
      const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

      const response = await client.streamMessage(
        id,
        AGENT,
        {
          messageId: 'm0',
          text: 'what is wrong here?',
          images: [{ mediaType: 'image/png', bytes, name: 'shot.png' }],
        },
        USER,
        new AbortController().signal,
      );
      await response.text();

      const [user] = fake.tasks.get(id)![0].task.history;
      expect(user.parts).toHaveLength(2);
      expect(user.parts[0].content).toEqual({
        case: 'text',
        value: 'what is wrong here?',
      });
      expect(user.parts[1].content).toEqual({ case: 'raw', value: bytes });
      expect(user.parts[1].mediaType).toBe('image/png');
      expect(user.parts[1].filename).toBe('shot.png');
    });

    it('keeps the token it did not follow when a task read is cut short', async () => {
      const { SessionService } =
        require('./kagent/gen/kagent/api/v1/sessions_pb') as typeof import('./kagent/gen/kagent/api/v1/sessions_pb');
      const { A2AService } =
        require('./kagent/gen/a2a_pb') as typeof import('./kagent/gen/a2a_pb');
      let pages = 0;
      const client = new KagentClient(
        installation,
        logger,
        createRouterTransport(router => {
          router.service(SessionService, {
            getSession: request => ({
              session: { id: request.sessionId, agent: { ref: AGENT } },
            }),
          });
          router.service(A2AService, {
            listTasks() {
              pages += 1;
              // Always another page, and no `total_size`: the count alone
              // would claim the read is complete.
              return { tasks: [], nextPageToken: `p${pages}` };
            },
          });
        }),
        500,
        500,
      );

      const listed = (await client.listSessionTasks('s1', USER)) as {
        totalSize?: number;
        nextPageToken?: string;
      };

      expect(pages).toBe(10);
      expect(listed.nextPageToken).toBe('p10');
      expect(listed.totalSize).toBeUndefined();
    });

    it('sends no page token once a task read has reached the end', async () => {
      const { fake, client } = build();
      const id = created(fake);
      await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'one' },
        USER,
      );

      const listed = (await client.listSessionTasks(id, USER)) as {
        nextPageToken?: string;
      };

      expect(listed.nextPageToken).toBeUndefined();
    });

    it('reads a conversation too large for one answer in smaller pages', async () => {
      // A task with an image is large: two of these overflow the cap, one fits.
      const { fake, client } = build({ maxListTasksBytes: 2_500 });
      const id = created(fake);
      for (let turn = 0; turn < 5; turn += 1) {
        await client.sendMessage(
          id,
          AGENT,
          {
            messageId: `m${turn}`,
            text: 'look',
            images: [{ mediaType: 'image/png', bytes: new Uint8Array(1_000) }],
          },
          USER,
        );
      }

      const before = fake.calls.length;
      const listed = (await client.listSessionTasks(id, USER)) as {
        tasks: unknown[];
        totalSize: number;
      };

      expect(listed.tasks).toHaveLength(5);
      expect(listed.totalSize).toBe(5);
      // Refused at 100, 50, 25, 13, 7, 4 and 2; then read one task at a time.
      const listCalls = (from: number) =>
        fake.calls.slice(from).filter(call => call.method === 'ListTasks');
      expect(listCalls(before)).toHaveLength(12);

      // The next read of the session — the next poll — starts at the size
      // that fitted instead of being refused all over again.
      const next = fake.calls.length;
      await client.listSessionTasks(id, USER);
      expect(listCalls(next)).toHaveLength(5);
    });

    it('counts the images the person’s messages in a session carry', async () => {
      const { fake, client } = build();
      const id = created(fake);
      await client.sendMessage(
        id,
        AGENT,
        {
          messageId: 'm0',
          text: 'look',
          images: [
            { mediaType: 'image/png', bytes: new Uint8Array(100) },
            { mediaType: 'image/jpeg', bytes: new Uint8Array(50) },
          ],
        },
        USER,
      );
      await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'and now?' },
        USER,
      );

      expect(await client.readSessionImageUsage(id, AGENT, USER)).toEqual({
        bytes: 150,
        count: 2,
      });
    });

    it('reads a session’s tasks through the Agent it remembers, and through a fresh read otherwise', async () => {
      const { fake, client } = build();
      const id = created(fake);
      await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm0', text: 'hi' },
        USER,
      );

      // A second client knows nothing about the session yet.
      const fresh = new KagentClient(
        installation,
        logger,
        createRouterTransport(fake.routes),
        500,
        800,
      );
      const listed = (await fresh.listSessionTasks(id, USER)) as {
        tasks: unknown[];
      };
      expect(listed.tasks).toHaveLength(1);
      const [read, list] = fake.calls.slice(-2);
      expect(`${read.service}/${read.method}`).toBe(
        'SessionService/GetSession',
      );
      expect(list.method).toBe('ListTasks');
      expect(list.tenant).toBe('kagent/sre-agent');
    });

    it('streams the turn as SSE frames of StreamResponse JSON, routed by the session header with HITL requested', async () => {
      const { fake, client } = build();
      const id = created(fake);

      const response = await client.streamMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'why is the ingress failing?' },
        USER,
        new AbortController().signal,
      );

      expect(response.headers.get('content-type')).toContain(
        'text/event-stream',
      );
      const events = (await frames(response)) as Record<string, unknown>[];
      expect(events[0]).toEqual({
        task: expect.objectContaining({
          id: expect.any(String),
          status: expect.objectContaining({ state: 'TASK_STATE_SUBMITTED' }),
          history: [
            expect.objectContaining({ messageId: 'm1', role: 'ROLE_USER' }),
          ],
        }),
      });
      expect(events[1]).toEqual({
        statusUpdate: expect.objectContaining({
          status: expect.objectContaining({ state: 'TASK_STATE_WORKING' }),
        }),
      });
      expect(events.filter(e => 'artifactUpdate' in e)).toHaveLength(3);
      expect(events.at(-1)).toEqual({
        statusUpdate: expect.objectContaining({
          status: expect.objectContaining({ state: 'TASK_STATE_COMPLETED' }),
        }),
      });

      const stream = fake.calls.find(
        call => call.method === 'SendStreamingMessage',
      )!;
      expect(stream.tenant).toBe('kagent/sre-agent');
      expect(stream.headers[A2A_EXTENSIONS_HEADER]).toBe(
        REQUESTED_A2A_EXTENSIONS,
      );
      expect(stream.headers[A2A_VERSION_HEADER]).toBe(A2A_PROTOCOL_VERSION);
    });

    it('answers the finished task for a unary send', async () => {
      const { fake, client } = build();
      const id = created(fake);

      const body = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'hello' },
        USER,
      )) as { task: Record<string, unknown> };

      expect(body.task).toEqual(
        expect.objectContaining({
          status: expect.objectContaining({ state: 'TASK_STATE_COMPLETED' }),
          artifacts: [
            expect.objectContaining({ artifactId: expect.any(String) }),
          ],
        }),
      );
    });

    it('lists the conversation oldest first, shaped as asked', async () => {
      const { fake, client } = build();
      const id = created(fake);
      await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'one' },
        USER,
      );
      await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm2', text: 'two' },
        USER,
      );

      const full = (await client.listSessionTasks(id, USER)) as {
        tasks: { history: unknown[]; artifacts: unknown[] }[];
        totalSize: number;
      };
      expect(full.totalSize).toBe(2);
      expect(
        full.tasks.map(t => (t.history[0] as { messageId: string }).messageId),
      ).toEqual(['m1', 'm2']);
      expect(full.tasks[0].artifacts).toHaveLength(1);

      const statusOnly = (await client.listSessionTasks(id, USER, {
        historyLength: 0,
        includeArtifacts: false,
      })) as { tasks: Record<string, unknown>[] };
      expect(statusOnly.tasks[0].history).toBeUndefined();
      expect(statusOnly.tasks[0].artifacts).toBeUndefined();
      expect(statusOnly.tasks[0].status).toEqual(
        expect.objectContaining({ state: 'TASK_STATE_COMPLETED' }),
      );
    });

    it('reads one task by id with the session header', async () => {
      const { fake, client } = build();
      const id = created(fake);
      const sent = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'one' },
        USER,
      )) as {
        task: { id: string };
      };

      const task = (await client.getTask(id, sent.task.id, USER)) as {
        id: string;
      };

      expect(task.id).toBe(sent.task.id);
      expect(fake.calls.at(-1)?.tenant).toBe('kagent/sre-agent');
    });

    it('refuses a second message during a turn as a 409', async () => {
      const { fake, client } = build({ turn: () => ({ kind: 'long' }) });
      const id = created(fake);
      const first = client.streamMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'long' },
        USER,
        new AbortController().signal,
      );
      await first;

      await expect(
        client.sendMessage(id, AGENT, { messageId: 'm2', text: 'again' }, USER),
      ).rejects.toMatchObject({
        name: 'TurnActiveError',
        message: expect.stringContaining('still working'),
      });
    });

    it('cancels a running turn server-side and reports the task canceled', async () => {
      const { fake, client } = build({
        turn: ({ message }) =>
          message.parts[0]?.content.case === 'text' &&
          message.parts[0].content.value === 'take your time'
            ? { kind: 'long' }
            : { kind: 'reply', text: 'Back to work.' },
      });
      const id = created(fake);
      // Not awaited: the in-memory router transport hands the stream over only
      // once the handler returns, and the handler returns on the cancel. (The
      // h2c suite reads the stream live and cancels mid-way.)
      const streaming = client.streamMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'take your time' },
        USER,
        new AbortController().signal,
      );
      let taskId: string | undefined;
      for (let attempt = 0; attempt < 50 && !taskId; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 10));
        taskId = fake.tasks.get(id)?.[0]?.task.id;
      }
      expect(taskId).toBeDefined();

      const canceled = (await client.cancelTask(id, taskId!, USER)) as {
        status: { state: string };
      };

      expect(canceled.status.state).toBe('TASK_STATE_CANCELED');
      // The stream sees the turn end, and a cancel of a finished turn is a no-op
      // answering the task as it is.
      const events = (await frames(await streaming)) as Record<
        string,
        unknown
      >[];
      expect(JSON.stringify(events.at(-1))).toContain('TASK_STATE_CANCELED');
      const again = (await client.cancelTask(id, taskId!, USER)) as {
        status: { state: string };
      };
      expect(again.status.state).toBe('TASK_STATE_CANCELED');
      // The session takes a following turn.
      const next = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm2', text: 'next' },
        USER,
      )) as {
        task: { status: { state: string } };
      };
      expect(next.task.status.state).toBe('TASK_STATE_COMPLETED');
    });

    it('ends a stream that dies mid-turn with one error frame', async () => {
      const { fake, client } = build({
        turn: () => ({ kind: 'fail', reason: 'model_not_found' }),
      });
      const id = created(fake);

      const response = await client.streamMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'x' },
        USER,
        new AbortController().signal,
      );
      const events = (await frames(response)) as Record<string, unknown>[];

      // A failed turn is a terminal status update, not a broken stream.
      expect(events.at(-1)).toEqual({
        statusUpdate: expect.objectContaining({
          status: expect.objectContaining({
            state: 'TASK_STATE_FAILED',
            message: expect.objectContaining({
              parts: [{ text: 'model_not_found' }],
            }),
          }),
        }),
      });
    });

    it('maps a rejection before the stream opens to the caller’s error', async () => {
      const { client } = build();
      await expect(
        client.streamMessage(
          'not-a-session',
          AGENT,
          { messageId: 'm1', text: 'x' },
          USER,
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({ name: 'NotFoundError' });
    });
  });

  describe('a send kagent did not take yet', () => {
    /** A client whose controller refuses every send with `refusal`. */
    function refusingSends(refusal: () => ConnectError) {
      const { A2AService } =
        require('./kagent/gen/a2a_pb') as typeof import('./kagent/gen/a2a_pb');
      return new KagentClient(
        installation,
        logger,
        createRouterTransport(router => {
          router.service(A2AService, {
            // eslint-disable-next-line require-yield
            async *sendStreamingMessage() {
              throw refusal();
            },
            sendMessage() {
              throw refusal();
            },
          });
        }),
        500,
        500,
      );
    }

    it('is a retryable 503 carrying kagent’s delay, not a busy session', async () => {
      const client = refusingSends(() => sendNotAccepted('100'));
      const error = await client
        .streamMessage(
          's1',
          AGENT,
          { messageId: 'm1', text: 'hello' },
          USER,
          new AbortController().signal,
        )
        .catch((e: unknown) => e);

      expect(error).toMatchObject({
        name: 'SendNotAcceptedError',
        retryAfterMs: 100,
      });
      expect(httpStatusOf(error as Error)).toBe(503);
      expect((error as Error).message).not.toContain('still working');
    });

    it('is the same on the unary send', async () => {
      const client = refusingSends(() => sendNotAccepted('400'));
      await expect(
        client.sendMessage('s1', AGENT, { messageId: 'm1', text: 'x' }, USER),
      ).rejects.toMatchObject({
        name: 'SendNotAcceptedError',
        retryAfterMs: 400,
      });
    });

    it('reads an open turn from KAGENT_TURN_ACTIVE as a busy 409', async () => {
      const client = refusingSends(turnActive);
      await expect(
        client.streamMessage(
          's1',
          AGENT,
          { messageId: 'm1', text: 'x' },
          USER,
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({
        name: 'TurnActiveError',
        message: expect.stringContaining('still working'),
      });
    });

    it('does not read a busy session from the message text', async () => {
      const client = refusingSends(
        () =>
          new ConnectError(
            'session s1 already has an active task',
            Code.FailedPrecondition,
          ),
      );
      const error = await client
        .sendMessage('s1', AGENT, { messageId: 'm1', text: 'x' }, USER)
        .catch((e: unknown) => e);
      expect(error).toMatchObject({
        name: 'ConflictError',
        message: expect.stringContaining('reported a conflict'),
      });
      expect((error as Error).message).not.toContain('still working');
    });
  });

  describe('sharing a session', () => {
    const SHARE_REFUSAL =
      "This Session cannot be shared: its agent runs code from each turn, which would then run with the next person's credentials. Ask the others to start a Session of their own.";

    it('passes on kagent’s refusal of a read-write share of a claude or codex Session as a 409', async () => {
      const { SessionService } =
        require('./kagent/gen/kagent/api/v1/sessions_pb') as typeof import('./kagent/gen/kagent/api/v1/sessions_pb');
      const client = new KagentClient(
        installation,
        logger,
        createRouterTransport(router => {
          router.service(SessionService, {
            createSessionShare() {
              throw new ConnectError(SHARE_REFUSAL, Code.FailedPrecondition);
            },
          });
        }),
        500,
        500,
      );
      const error = await client
        .createSessionShare('s1', { permission: 'read-write' }, USER)
        .catch((e: unknown) => e);
      expect(error).toMatchObject({
        name: 'ConflictError',
        message: SHARE_REFUSAL,
      });
      expect(httpStatusOf(error as Error)).toBe(409);
    });
  });

  describe('following a running turn again', () => {
    /** Start a long turn and return its task id once the controller has it. */
    async function longTurn(fake: FakeController, client: KagentClient) {
      const id = created(fake);
      const streaming = client.streamMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'take your time' },
        USER,
        new AbortController().signal,
      );
      let taskId: string | undefined;
      for (let attempt = 0; attempt < 50 && !taskId; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 10));
        taskId = fake.tasks.get(id)?.[0]?.task.id;
      }
      expect(taskId).toBeDefined();
      return { id, taskId: taskId!, streaming };
    }

    it('relays the task’s snapshot and then its events, as the person, routed and typed like the stream', async () => {
      const { fake, client } = build({ turn: () => ({ kind: 'long' }) });
      const { id, taskId, streaming } = await longTurn(fake, client);

      // Not awaited, for the same reason as the stream: the in-memory
      // transport hands it over once the handler returns, on the cancel.
      const following = client.subscribeToTask(
        id,
        AGENT,
        taskId,
        USER,
        new AbortController().signal,
      );
      await new Promise(resolve => setTimeout(resolve, 10));
      await client.cancelTask(id, taskId, USER);

      const events = (await frames(await following)) as Record<
        string,
        unknown
      >[];
      expect(events[0]).toEqual({
        task: expect.objectContaining({
          id: taskId,
          status: expect.objectContaining({ state: 'TASK_STATE_WORKING' }),
        }),
      });
      expect(JSON.stringify(events.at(-1))).toContain('TASK_STATE_CANCELED');
      const call = fake.calls.find(c => c.method === 'SubscribeToTask')!;
      expect(call.tenant).toBe('kagent/sre-agent');
      expect(call.headers.authorization).toBe('Bearer user-token');
      expect(call.headers[A2A_EXTENSIONS_HEADER]).toBe(
        REQUESTED_A2A_EXTENSIONS,
      );
      expect(call.headers[A2A_VERSION_HEADER]).toBe(A2A_PROTOCOL_VERSION);
      await streaming;
    });

    it('answers the final event of a turn already over', async () => {
      const { fake, client } = build();
      const id = created(fake);
      const sent = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'hello' },
        USER,
      )) as { task: { id: string } };

      const events = await frames(
        await client.subscribeToTask(
          id,
          AGENT,
          sent.task.id,
          USER,
          new AbortController().signal,
        ),
      );

      expect(events).toEqual([
        {
          statusUpdate: expect.objectContaining({
            status: expect.objectContaining({ state: 'TASK_STATE_COMPLETED' }),
          }),
        },
      ]);
    });

    it('never takes the Agent the caller names as the session’s', async () => {
      // A subscription carries no context the gateway checks; remembering the
      // body's Agent would send every later agent-less call on the session to
      // whatever tenant the last subscribe named.
      const { fake, client } = build();
      const id = created(fake);
      const sent = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'hello' },
        USER,
      )) as { task: { id: string } };

      await client
        .subscribeToTask(
          id,
          { namespace: 'kagent', name: 'orphan' },
          sent.task.id,
          USER,
          new AbortController().signal,
        )
        .catch(() => undefined);
      await client.listSessionTasks(id, USER);

      expect(fake.calls.at(-1)?.method).toBe('ListTasks');
      expect(fake.calls.at(-1)?.tenant).toBe('kagent/sre-agent');
    });

    it('refuses a turn of another session as one this session does not have', async () => {
      const { fake, client } = build();
      const mine = created(fake, 'req-1');
      const other = created(fake, 'req-2');
      const sent = (await client.sendMessage(
        other,
        AGENT,
        { messageId: 'm1', text: 'hello' },
        USER,
      )) as { task: { id: string } };

      await expect(
        client.subscribeToTask(
          mine,
          AGENT,
          sent.task.id,
          USER,
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({ name: 'NotFoundError' });
    });

    it('refuses somebody else’s turn as a 404 decision', async () => {
      const { fake, client } = build();
      const id = created(fake);
      const sent = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'hello' },
        USER,
      )) as { task: { id: string } };

      await expect(
        client.subscribeToTask(
          id,
          AGENT,
          sent.task.id,
          OTHER,
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({ name: 'NotFoundError' });
    });

    it('answers a controller that is not there yet in-band, for the page to retry, without a warning', async () => {
      // Mid-rollout: a 5xx here would reach Sentry once per running turn.
      const { client } = build({
        subscribeError: new ConnectError(
          'no healthy upstream',
          Code.Unavailable,
        ),
      });
      logger.warn.mockClear();
      logger.error.mockClear();

      const response = await client.subscribeToTask(
        'any-session',
        AGENT,
        'task-1',
        USER,
        new AbortController().signal,
      );

      expect(response.status).toBe(200);
      expect(await frames(response)).toEqual([
        { error: { code: 'Unavailable', message: 'no healthy upstream' } },
      ]);
      expect(logger.warn).not.toHaveBeenCalled();
      expect(logger.error).not.toHaveBeenCalled();
    });

    it('throws a turn kagent will not follow any more as a 409', async () => {
      const { client } = build({
        subscribeError: withDetails(
          new ConnectError(
            'task in a terminal state "TASK_STATE_COMPLETED": this operation is not supported',
            Code.FailedPrecondition,
          ),
          errorInfoDetail({ reason: 'UNSUPPORTED_OPERATION' }),
        ),
      });

      await expect(
        client.subscribeToTask(
          'any-session',
          AGENT,
          'task-1',
          USER,
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({
        name: 'ConflictError',
        message: expect.stringContaining('cannot be followed any more'),
      });
    });
  });

  describe('human in the loop', () => {
    const approval: TurnScript = {
      kind: 'hitl',
      request: {
        type: 'tool_approval_request',
        hint: 'The agent wants to run a tool.',
        tools: [
          {
            id: 'appr-1',
            call_id: 'call-1',
            name: 'x_kubernetes_delete',
            args: { name: 'pod-a' },
          },
        ],
      },
    };
    const question: TurnScript = {
      kind: 'hitl',
      request: {
        type: 'ask_user_request',
        id: 'ask-1',
        questions: [
          {
            question: 'Which cluster?',
            choices: ['gazelle', 'golem'],
            multiple: false,
          },
          { question: 'Why?' },
        ],
      },
    };

    it('pauses the turn with the typed request, because the extension was requested', async () => {
      const { fake, client } = build({ turn: () => approval });
      const id = created(fake);

      const body = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'delete it' },
        USER,
      )) as {
        task: { status: { state: string; message: Record<string, unknown> } };
      };

      expect(body.task.status.state).toBe('TASK_STATE_INPUT_REQUIRED');
      expect(body.task.status.message.extensions).toEqual([HITL_EXTENSION_URI]);
      expect(
        (body.task.status.message.metadata as Record<string, unknown>)[
          HITL_EXTENSION_URI
        ],
      ).toEqual(expect.objectContaining({ type: 'tool_approval_request' }));
    });

    it('resumes the paused task with the decision built from the recorded request', async () => {
      const { fake, client } = build({ turn: () => approval });
      const id = created(fake);
      const paused = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'delete it' },
        USER,
      )) as {
        task: { id: string };
      };

      const resumed = (await client.answerConfirmation(
        id,
        AGENT,
        {
          messageId: 'm2',
          taskId: paused.task.id,
          decision: 'reject',
          rejectionReason: 'not today',
        },
        USER,
      )) as {
        task: {
          id: string;
          status: { state: string };
          history: Record<string, unknown>[];
        };
      };

      expect(resumed.task.id).toBe(paused.task.id);
      expect(resumed.task.status.state).toBe('TASK_STATE_COMPLETED');
      // a2a-go appends the reply, then moves the replaced prompt behind it.
      const reply = resumed.task.history.find(m => m.messageId === 'm2')!;
      expect(reply.taskId).toBe(paused.task.id);
      expect(reply.extensions).toEqual([HITL_EXTENSION_URI]);
      expect(
        (reply.metadata as Record<string, unknown>)[HITL_EXTENSION_URI],
      ).toEqual({
        type: 'tool_approval_response',
        approvals: [
          { id: 'appr-1', approved: false, rejection_reason: 'not today' },
        ],
      });
      // The transcript carries a rendering of the decision when no words were given.
      expect(reply.parts).toEqual([{ text: 'Rejected.' }]);
      // The request the decision answers stays in history, with the timeline
      // position that sorts it back ahead of the reply.
      const prompt = resumed.task.history.at(-1)!;
      expect(prompt.metadata).toEqual(
        expect.objectContaining({
          'kagent.dev/a2a/timeline-position': expect.any(String),
        }),
      );
      expect(
        (prompt.metadata as Record<string, unknown>)[HITL_EXTENSION_URI],
      ).toEqual(expect.objectContaining({ type: 'tool_approval_request' }));
      // The reply was routed to the session and asked for the extension too.
      const send = fake.calls
        .filter(call => call.method === 'SendMessage')
        .at(-1)!;
      expect(send.tenant).toBe('kagent/sre-agent');
      expect(send.headers[A2A_EXTENSIONS_HEADER]).toBe(
        REQUESTED_A2A_EXTENSIONS,
      );
      expect(send.headers[A2A_VERSION_HEADER]).toBe(A2A_PROTOCOL_VERSION);
    });

    it('streams the resumed turn for an answer, routed and typed like the unary one', async () => {
      // The answer path the page uses: the same task resumed with the same
      // payload, but over SendStreamingMessage — so no deadline of ours ends the
      // agent's turn, and the events arrive as they happen.
      const { fake, client } = build({ turn: () => approval });
      const id = created(fake);
      const paused = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'delete it' },
        USER,
      )) as {
        task: { id: string };
      };

      const response = await client.streamAnswer(
        id,
        AGENT,
        { messageId: 'm2', taskId: paused.task.id, decision: 'approve' },
        USER,
        new AbortController().signal,
      );

      expect(response.headers.get('content-type')).toContain(
        'text/event-stream',
      );
      const events = (await frames(response)) as Record<string, unknown>[];
      expect(events).toEqual([
        {
          statusUpdate: expect.objectContaining({
            taskId: paused.task.id,
            status: expect.objectContaining({ state: 'TASK_STATE_WORKING' }),
          }),
        },
        {
          statusUpdate: expect.objectContaining({
            taskId: paused.task.id,
            status: expect.objectContaining({ state: 'TASK_STATE_COMPLETED' }),
          }),
        },
      ]);

      const stream = fake.calls
        .filter(call => call.method === 'SendStreamingMessage')
        .at(-1)!;
      expect(stream.tenant).toBe('kagent/sre-agent');
      expect(stream.headers[A2A_EXTENSIONS_HEADER]).toBe(
        REQUESTED_A2A_EXTENSIONS,
      );
      expect(stream.headers[A2A_VERSION_HEADER]).toBe(A2A_PROTOCOL_VERSION);

      // The controller recorded the resume against the same task, with the
      // typed approval it validates strictly.
      const { tasks } = (await client.listSessionTasks(id, USER)) as {
        tasks: {
          id: string;
          status: { state: string };
          history: Record<string, unknown>[];
        }[];
      };
      const resumed = tasks.find(task => task.id === paused.task.id)!;
      expect(resumed.status.state).toBe('TASK_STATE_COMPLETED');
      const reply = resumed.history.find(m => m.messageId === 'm2')!;
      expect(reply.role).toBe('ROLE_USER');
      expect(reply.taskId).toBe(paused.task.id);
      expect(
        (reply.metadata as Record<string, unknown>)[HITL_EXTENSION_URI],
      ).toEqual({
        type: 'tool_approval_response',
        approvals: [{ id: 'appr-1', approved: true }],
      });
    });

    it('refuses to stream an answer to a task that is not waiting, as a 409', async () => {
      const { fake, client } = build();
      const id = created(fake);
      const done = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'x' },
        USER,
      )) as {
        task: { id: string };
      };
      await expect(
        client.streamAnswer(
          id,
          AGENT,
          { messageId: 'm2', taskId: done.task.id, decision: 'approve' },
          USER,
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({ name: 'ConflictError' });
    });

    it('answers a question positionally and refuses a mismatched answer count', async () => {
      const { fake, client } = build({ turn: () => question });
      const id = created(fake);
      const paused = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'go' },
        USER,
      )) as {
        task: { id: string };
      };

      await expect(
        client.answerConfirmation(
          id,
          AGENT,
          {
            messageId: 'm2',
            taskId: paused.task.id,
            decision: 'approve',
            answers: [['gazelle']],
          },
          USER,
        ),
      ).rejects.toMatchObject({
        name: 'InputError',
        message: expect.stringContaining('2 question(s)'),
      });

      const resumed = (await client.answerConfirmation(
        id,
        AGENT,
        {
          messageId: 'm3',
          taskId: paused.task.id,
          decision: 'approve',
          answers: [['gazelle'], ['because']],
          text: 'gazelle, because',
        },
        USER,
      )) as {
        task: { status: { state: string }; history: Record<string, unknown>[] };
      };

      expect(resumed.task.status.state).toBe('TASK_STATE_COMPLETED');
      expect(
        (
          resumed.task.history.find(m => m.messageId === 'm3')!
            .metadata as Record<string, unknown>
        )[HITL_EXTENSION_URI],
      ).toEqual({
        type: 'ask_user_response',
        id: 'ask-1',
        answers: [{ answer: ['gazelle'] }, { answer: ['because'] }],
      });
    });

    it('refuses an answer to a request the task no longer asks, as a 409', async () => {
      const { fake, client } = build({ turn: () => approval });
      const id = created(fake);
      const paused = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'delete it' },
        USER,
      )) as {
        task: { id: string; status: { message: { messageId: string } } };
      };

      await expect(
        client.answerConfirmation(
          id,
          AGENT,
          {
            messageId: 'm2',
            taskId: paused.task.id,
            decision: 'approve',
            askedIn: 'an-earlier-status-message',
          },
          USER,
        ),
      ).rejects.toMatchObject({
        name: 'ConflictError',
        message: expect.stringContaining('already answered'),
      });

      const resumed = (await client.answerConfirmation(
        id,
        AGENT,
        {
          messageId: 'm3',
          taskId: paused.task.id,
          decision: 'approve',
          askedIn: paused.task.status.message.messageId,
        },
        USER,
      )) as { task: { status: { state: string } } };
      expect(resumed.task.status.state).toBe('TASK_STATE_COMPLETED');
    });

    it('refuses to answer a task that is not waiting, as a 409', async () => {
      const { fake, client } = build();
      const id = created(fake);
      const done = (await client.sendMessage(
        id,
        AGENT,
        { messageId: 'm1', text: 'x' },
        USER,
      )) as {
        task: { id: string };
      };
      await expect(
        client.answerConfirmation(
          id,
          AGENT,
          { messageId: 'm2', taskId: done.task.id, decision: 'approve' },
          USER,
        ),
      ).rejects.toMatchObject({ name: 'ConflictError' });
    });
  });

  describe('a delete right after a turn', () => {
    const NOT_SETTLED =
      'begin Session operation: runtime cleanup or lifecycle work is not yet settled: precondition failed';

    /** A client whose controller refuses the delete with `refusals` in turn, then deletes. */
    function refusing(refusals: string[], delaysMs = [0, 0, 0]) {
      let attempts = 0;
      const client = new KagentClient(
        installation,
        logger,
        createRouterTransport(router => {
          router.service(
            (
              require('./kagent/gen/kagent/api/v1/sessions_pb') as typeof import('./kagent/gen/kagent/api/v1/sessions_pb')
            ).SessionService,
            {
              deleteSession(request) {
                const refusal = refusals[attempts];
                attempts += 1;
                if (refusal !== undefined) {
                  throw new ConnectError(refusal, Code.FailedPrecondition);
                }
                return { session: { id: request.sessionId } };
              },
            },
          );
        }),
        500,
        500,
        delaysMs,
      );
      return { client, attempts: () => attempts };
    }

    it('retries while the last turn settles, and answers the delete', async () => {
      const { client, attempts } = refusing([NOT_SETTLED, NOT_SETTLED]);
      await expect(client.deleteSession('s1', USER)).resolves.toEqual({
        session: { id: 's1' },
      });
      expect(attempts()).toBe(3);
    });

    it('answers a 409 with kagent’s reason once the retries are spent', async () => {
      const { client, attempts } = refusing(
        [NOT_SETTLED, NOT_SETTLED, NOT_SETTLED, NOT_SETTLED],
        [0, 0],
      );
      await expect(client.deleteSession('s1', USER)).rejects.toMatchObject({
        name: 'ConflictError',
        message: expect.stringContaining(
          'is still settling its last turn; try deleting it again in a moment. (begin Session operation: runtime cleanup or lifecycle work is not yet settled',
        ),
      });
      expect(attempts()).toBe(3);
    });

    it('does not retry any other precondition', async () => {
      const { client, attempts } = refusing([
        'the Agent has no ready revision',
      ]);
      await expect(client.deleteSession('s1', USER)).rejects.toMatchObject({
        name: 'ConflictError',
        message: expect.stringContaining(
          'reported a conflict: the Agent has no ready revision',
        ),
      });
      expect(attempts()).toBe(1);
    });
  });

  describe('failure mapping', () => {
    it('logs a session list refused with a 4xx with its call, status and request id', async () => {
      const failing = mockServices.logger.mock();
      const sent: Array<string | null> = [];
      const client = new KagentClient(
        installation,
        failing,
        createRouterTransport(router => {
          router.service(
            (
              require('./kagent/gen/kagent/api/v1/sessions_pb') as typeof import('./kagent/gen/kagent/api/v1/sessions_pb')
            ).SessionService,
            {
              listSessions(_request, context) {
                sent.push(context.requestHeader.get('x-request-id'));
                throw new ConnectError(
                  'authentication failure: token uses the unknown key',
                  Code.Unauthenticated,
                );
              },
            },
          );
        }),
        500,
        500,
      );

      await expect(
        client.listSessions({ ...USER, requestId: 'req-42' }),
      ).rejects.toMatchObject({ name: 'InstallationAuthenticationError' });

      expect(sent).toEqual(['req-42']);
      // A refused token is a decision the page reports, not a fault: `info`,
      // which keeps it out of Sentry, with the installation in the metadata.
      expect(failing.warn).not.toHaveBeenCalled();
      expect(failing.info).toHaveBeenCalledWith(
        'kagent SessionService/ListSessions failed with status 401',
        {
          installation: 'gazelle',
          call: 'SessionService/ListSessions',
          status: 401,
          code: 'Unauthenticated',
          requestId: 'req-42',
          error: 'authentication failure: token uses the unknown key',
        },
      );
    });

    describe('an upstream failure carries its call for the router to log once', () => {
      const { SessionService } =
        require('./kagent/gen/kagent/api/v1/sessions_pb') as typeof import('./kagent/gen/kagent/api/v1/sessions_pb');
      const { A2AService } =
        require('./kagent/gen/a2a_pb') as typeof import('./kagent/gen/a2a_pb');

      /** A controller whose every read answers `code`. */
      function failingWith(code: Code, message: string) {
        const log = mockServices.logger.mock();
        const fail = () => {
          throw new ConnectError(message, code);
        };
        const client = new KagentClient(
          installation,
          log,
          createRouterTransport(router => {
            router.service(SessionService, {
              listSessions: fail,
              getSession: fail,
            });
          }),
          500,
          500,
        );
        return { client, log };
      }

      it.each([
        [
          'the session list',
          'SessionService/ListSessions',
          (client: KagentClient) =>
            client.listSessions({ ...USER, requestId: 'req-44' }),
          { requestId: 'req-44' },
        ],
        [
          'a session',
          'SessionService/GetSession',
          // An untraced call carries its request id too.
          (client: KagentClient) =>
            client.getSession('s1', { ...USER, requestId: 'req-45' }),
          { requestId: 'req-45' },
        ],
        [
          // The session's Agent is looked up first, and that call failed.
          "a session's tasks",
          'SessionService/GetSession',
          (client: KagentClient) => client.listSessionTasks('s1', USER),
          {},
        ],
      ])(
        'a timed-out read of %s names %s',
        async (_what, call, read, extra) => {
          const { client, log } = failingWith(
            Code.DeadlineExceeded,
            'context deadline exceeded',
          );
          const error = (await read(client).catch((e: unknown) => e)) as Error;

          // What the browser gets is unchanged, the installation included.
          expect(error).toMatchObject({
            name: 'UpstreamError',
            reason: 'timeout',
            message:
              "The kagent API for installation 'gazelle' did not respond in time.",
          });
          expect(kagentFailureOf(error)).toEqual({
            installation: 'gazelle',
            call,
            code: 'DeadlineExceeded',
            error: 'context deadline exceeded',
            ...extra,
          });
          // Not logged here: the router answers it and logs it once.
          expect(log.warn).not.toHaveBeenCalled();
          expect(log.error).not.toHaveBeenCalled();
        },
      );

      it('names the task list when the session lookup succeeded', async () => {
        const log = mockServices.logger.mock();
        const client = new KagentClient(
          installation,
          log,
          createRouterTransport(router => {
            router.service(SessionService, {
              getSession: request => ({
                session: { id: request.sessionId, agent: { ref: AGENT } },
              }),
            });
            router.service(A2AService, {
              listTasks() {
                throw new ConnectError('database down', Code.Internal);
              },
            });
          }),
          500,
          500,
        );

        const error = (await client
          .listSessionTasks('s1', USER)
          .catch((e: unknown) => e)) as Error;

        expect(error.name).toBe('UpstreamError');
        expect(kagentFailureOf(error)).toEqual({
          installation: 'gazelle',
          call: 'A2AService/ListTasks',
          code: 'Internal',
        });
        expect(log.warn).not.toHaveBeenCalled();
      });

      describe('kagent unavailable behind its gateway (giantswarm/giantswarm#39044)', () => {
        // agentgateway's words while the controller was down: the gateway
        // answered, so there is no socket error on our side, and this is not
        // "kagent is not deployed here".
        const GATEWAY_MESSAGE =
          'upstream call failed: Connect: Connection refused (os error 111)';

        it('reports a unary call as unavailable, not as kagent absent', async () => {
          const { client, log } = failingWith(
            Code.Unavailable,
            GATEWAY_MESSAGE,
          );

          const error = (await client
            .listSessions({ ...USER, requestId: 'req-46' })
            .catch((e: unknown) => e)) as Error;

          expect(error).toMatchObject({
            name: 'UpstreamError',
            reason: 'unavailable',
          });
          expect(isTransportFailure(error)).toBe(false);
          expect(kagentFailureOf(error)).toEqual({
            installation: 'gazelle',
            call: 'SessionService/ListSessions',
            code: 'Unavailable',
            error: GATEWAY_MESSAGE,
            requestId: 'req-46',
          });
          expect(log.warn).not.toHaveBeenCalled();
        });

        it('reports a streaming send that could not open as unavailable', async () => {
          const log = mockServices.logger.mock();
          const client = new KagentClient(
            installation,
            log,
            createRouterTransport(router => {
              router.service(A2AService, {
                // eslint-disable-next-line require-yield
                async *sendStreamingMessage() {
                  throw new ConnectError(GATEWAY_MESSAGE, Code.Unavailable);
                },
              });
            }),
            500,
            500,
          );

          const error = (await client
            .streamMessage(
              's1',
              AGENT,
              { messageId: 'm1', text: 'why is the ingress failing?' },
              { ...USER, requestId: 'req-47' },
              new AbortController().signal,
            )
            .catch((e: unknown) => e)) as Error;

          // Not a pending turn, not kagent absent: the router answers it as a
          // 500 with this reason, which the page names.
          expect(error).toMatchObject({
            name: 'UpstreamError',
            reason: 'unavailable',
          });
          expect(isTransportFailure(error)).toBe(false);
          expect(kagentFailureOf(error)).toEqual({
            installation: 'gazelle',
            call: 'A2AService/SendStreamingMessage',
            code: 'Unavailable',
            error: GATEWAY_MESSAGE,
            requestId: 'req-47',
          });
        });
      });

      it('attaches nothing to an answer that is not a 5xx', async () => {
        const { client } = failingWith(Code.NotFound, 'no such session');
        const error = (await client
          .getSession('s1', USER)
          .catch((e: unknown) => e)) as Error;
        expect(error.name).toBe('NotFoundError');
        expect(kagentFailureOf(error)).toBeUndefined();
      });
    });

    it('keeps an absent kagent off the warn log', async () => {
      const quiet = mockServices.logger.mock();
      const client = new KagentClient(
        { name: 'nowhere', apiBaseUrl: 'http://127.0.0.1:1' },
        quiet,
        undefined,
        500,
        500,
      );
      await client
        .listSessions({ ...USER, requestId: 'req-43' })
        .catch(() => undefined);
      expect(quiet.warn).not.toHaveBeenCalled();
      expect(quiet.debug).toHaveBeenCalledWith(
        expect.stringContaining('with status 404'),
        expect.objectContaining({ requestId: 'req-43', status: 404 }),
      );
    });

    it('reports a socket-level failure as a transport-borne 404', async () => {
      const client = new KagentClient(
        { name: 'nowhere', apiBaseUrl: 'http://127.0.0.1:1' },
        logger,
        undefined,
        500,
        500,
      );
      const error = (await client
        .listSessions(USER)
        .catch((e: unknown) => e)) as Error;
      expect(error.name).toBe('NotFoundError');
      expect(isTransportFailure(error)).toBe(true);
    });

    it('reports a turn that outlives its timeout as pending once the message landed', async () => {
      const { fake, client } = build({ turn: () => ({ kind: 'long' }) });
      const id = created(fake);

      const error = (await client
        .sendMessage(id, AGENT, { messageId: 'm1', text: 'slow' }, USER)
        .catch((e: unknown) => e)) as Error;

      expect(error.name).toBe(TURN_PENDING_ERROR_NAME);
    });

    it('does not verify a decision away', async () => {
      const { client } = build();
      const error = (await client
        .sendMessage('missing', AGENT, { messageId: 'm1', text: 'x' }, USER)
        .catch((e: unknown) => e)) as Error;
      expect(error.name).toBe('NotFoundError');
      expect(isTransportFailure(error)).toBe(false);
    });

    it('reports a controller that lacks an RPC as a 404 naming the endpoint', async () => {
      const client = new KagentClient(
        installation,
        logger,
        createRouterTransport(() => {}),
        500,
        500,
      );
      await expect(client.getMe(USER)).rejects.toMatchObject({
        name: 'NotFoundError',
        message: expect.stringContaining('current user'),
      });
    });

    it('keeps a Connect failure it cannot classify as an upstream error', async () => {
      const client = new KagentClient(
        installation,
        logger,
        createRouterTransport(router => {
          router.service(
            (
              require('./kagent/gen/kagent/api/v1/system_pb') as typeof import('./kagent/gen/kagent/api/v1/system_pb')
            ).SystemService,
            {
              getCurrentUser() {
                throw new ConnectError('database down', Code.Internal);
              },
            },
          );
        }),
        500,
        500,
      );
      await expect(client.getMe(USER)).rejects.toMatchObject({
        name: 'UpstreamError',
        message: expect.stringContaining('database down'),
      });
    });
  });
});
