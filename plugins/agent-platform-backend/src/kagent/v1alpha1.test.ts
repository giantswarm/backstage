import { mockServices } from '@backstage/backend-test-utils';
import { create } from '@bufbuild/protobuf';
import {
  Code,
  ConnectError,
  createRouterTransport,
  type ConnectRouter,
  type HandlerContext,
} from '@connectrpc/connect';
import { KagentClient } from '../KagentClient';
import { A2AService } from './gen/a2a_pb';
import { AgentService } from './gen/kagent/api/v1/agents_pb';
import {
  SessionSchema as SessionV1Schema,
  SessionService,
} from './gen/kagent/api/v1/sessions_pb';
import { SystemService } from './gen/kagent/api/v1/system_pb';
import { AgentService as AgentServiceV1alpha1 } from './gen/kagent/api/v1alpha1/agents_pb';
import {
  RuntimeOperation,
  RuntimeState,
} from './gen/kagent/api/v1alpha1/runtime_pb';
import {
  SessionSchema,
  SessionService as SessionServiceV1alpha1,
  SessionSharePermission,
} from './gen/kagent/api/v1alpha1/sessions_pb';
import { SystemService as SystemServiceV1alpha1 } from './gen/kagent/api/v1alpha1/system_pb';
import { errorInfoDetail, withDetails } from './testing/errorInfo';
import { withV1alpha1 } from './v1alpha1';

const USER = { userToken: 'token' };
const AGENT = { namespace: 'kagent', name: 'sre-agent' };
const ID = '01a2a5ca-bf7b-7ed9-af94-009eef6f2042';

type Served = 'v1' | 'v1alpha1' | 'none';

/**
 * An installation behind agentgateway: the version it serves refuses a call
 * without a token, the other one ends with `otherCode`.
 */
function installation(options: { otherCode?: Code; busy?: ConnectError } = {}) {
  const state: { served: Served } = { served: 'v1alpha1' };
  const calls: { call: string; authorized: boolean }[] = [];
  const shares: SessionSharePermission[] = [];

  const enter = (version: Served, call: string, ctx: HandlerContext) => {
    const authorized = ctx.requestHeader.has('authorization');
    calls.push({ call: `${version}/${call}`, authorized });
    if (state.served !== version) {
      throw new ConnectError(
        'not served',
        state.served === 'none'
          ? Code.Unavailable
          : (options.otherCode ?? Code.Unimplemented),
      );
    }
    if (!authorized) {
      throw new ConnectError('no bearer token found', Code.Unauthenticated);
    }
  };

  const routes = (router: ConnectRouter) => {
    router.service(SystemServiceV1alpha1, {
      getVersion: (_, ctx) => {
        enter('v1alpha1', 'getVersion', ctx);
        return {};
      },
    });
    router.service(SystemService, {
      getVersion: (_, ctx) => {
        enter('v1', 'getVersion', ctx);
        return {};
      },
    });
    const session = create(SessionSchema, {
      id: ID,
      creator: 'dev@lab.local',
      agent: AGENT,
      name: 'A chat',
      state: RuntimeState.READY,
      operation: RuntimeOperation.NONE,
      providers: [{ provider: 'github.com' }],
      changed: ['acme/app'],
    });
    router.service(SessionServiceV1alpha1, {
      listSessions: (request, ctx) => {
        enter('v1alpha1', 'listSessions', ctx);
        expect(request.agent?.name ?? AGENT.name).toBe(AGENT.name);
        return { sessions: [session] };
      },
      getSession: (_, ctx) => {
        enter('v1alpha1', 'getSession', ctx);
        return { session };
      },
      createSessionShare: (request, ctx) => {
        enter('v1alpha1', 'createSessionShare', ctx);
        shares.push(request.permission);
        return {
          share: {
            id: 's1',
            sessionId: request.sessionId,
            permission: request.permission,
            expiresAt: { seconds: 1_800_000_000n },
          },
          token: 'share-token',
        };
      },
    });
    router.service(SessionService, {
      getSession: (_, ctx) => {
        enter('v1', 'getSession', ctx);
        return {
          session: create(SessionV1Schema, {
            id: ID,
            agent: { ref: AGENT, uid: 'uid-1' },
          }),
        };
      },
    });
    router.service(AgentServiceV1alpha1, {
      listAgents: (_, ctx) => {
        enter('v1alpha1', 'listAgents', ctx);
        return {
          agents: [
            {
              ref: AGENT,
              resource: { kind: 'Agent', value: { spec: { a: [1, null] } } },
            },
          ],
        };
      },
    });
    router.service(AgentService, {});
    router.service(A2AService, {
      sendMessage: () => {
        throw options.busy ?? new ConnectError('no turn', Code.Internal);
      },
    });
  };

  const client = new KagentClient(
    { name: 'gazelle', apiBaseUrl: 'https://kagent.test' },
    mockServices.logger.mock(),
    withV1alpha1(createRouterTransport(routes)),
    500,
    500,
  );
  return { client, calls, shares, state };
}

const conflict = (message = 'resource conflict') =>
  withDetails(
    new ConnectError(message, Code.FailedPrecondition),
    errorInfoDetail({ reason: 'UNSUPPORTED_OPERATION' }),
  );

const MESSAGE = { messageId: 'm1', text: 'hi' };

describe('an installation on kagent 1.x', () => {
  it('answers its Sessions as v1 Sessions', async () => {
    const { client } = installation();

    await expect(client.listSessions(USER, { agent: AGENT })).resolves.toEqual({
      sessions: [
        {
          id: ID,
          creator: 'dev@lab.local',
          agent: { ref: AGENT },
          name: 'A chat',
          state: 'RUNTIME_STATE_READY',
          operation: 'RUNTIME_OPERATION_NONE',
          changed: ['acme/app'],
          providers: [{ provider: 'github.com' }],
        },
      ],
    });
    await expect(client.getSession(ID, USER)).resolves.toMatchObject({
      session: {
        agent: { ref: AGENT },
        providers: [{ provider: 'github.com' }],
      },
    });
  });

  it('keeps a share’s permission and expiry, which v1 numbers differently', async () => {
    const { client, shares } = installation();

    await expect(
      client.createSessionShare(
        ID,
        { permission: 'read-only', ttlSeconds: 60 },
        USER,
      ),
    ).resolves.toMatchObject({
      share: {
        id: 's1',
        permission: 'SESSION_SHARE_PERMISSION_READ_ONLY',
        expiresAt: '2027-01-15T08:00:00Z',
      },
      token: 'share-token',
    });
    expect(shares).toEqual([SessionSharePermission.READ_ONLY]);
  });

  it('lists the namespaces of its Agents', async () => {
    const { client } = installation();

    await expect(client.listAgentNamespaces(USER)).resolves.toEqual({
      namespaces: ['kagent'],
    });
  });

  it.each([
    ['answers Unimplemented', Code.Unimplemented],
    ['lets a catch-all route answer', Code.Unknown],
  ])(
    'never gets a person’s token on v1 when the gateway %s',
    async (_, otherCode) => {
      const { client, calls } = installation({ otherCode });

      await client.getSession(ID, USER);
      await client.getSession(ID, USER);

      expect(calls.filter(({ call }) => call.startsWith('v1/'))).toEqual([
        { call: 'v1/getVersion', authorized: false },
      ]);
      expect(
        calls.filter(({ call }) => call === 'v1alpha1/getSession'),
      ).toHaveLength(2);
    },
  );

  it.each([
    'resource conflict',
    `session ${ID} already has an active task: resource conflict`,
  ])(
    'names a send during an open turn a TurnActiveError (%s)',
    async message => {
      const { client } = installation({ busy: conflict(message) });

      await expect(
        client.sendMessage(ID, AGENT, MESSAGE, USER),
      ).rejects.toMatchObject({ name: 'TurnActiveError', statusCode: 409 });
    },
  );

  it.each([
    'Agent has no successful revision',
    `session ${ID} has a checkpoint being created: resource conflict`,
  ])(
    'keeps any other refusal of a send in kagent’s words (%s)',
    async message => {
      const { client } = installation({ busy: conflict(message) });

      await expect(
        client.sendMessage(ID, AGENT, MESSAGE, USER),
      ).rejects.toMatchObject({
        name: 'ConflictError',
        message: expect.stringContaining(message),
      });
    },
  );
});

describe('an installation that changes version', () => {
  it.each([Code.Unimplemented, Code.Unknown])(
    'is followed to kagent 2 and back without a restart (code %s)',
    async otherCode => {
      const { client, state } = installation({ otherCode });
      await client.getSession(ID, USER);

      state.served = 'v1';
      await expect(client.getSession(ID, USER)).resolves.toMatchObject({
        session: { agent: { ref: AGENT, uid: 'uid-1' } },
      });

      state.served = 'v1alpha1';
      await expect(client.getSession(ID, USER)).resolves.toMatchObject({
        session: { agent: { ref: AGENT }, creator: 'dev@lab.local' },
      });
    },
  );

  it('is asked again after it answered neither version', async () => {
    const { client, calls, state } = installation();
    state.served = 'none';
    await expect(client.getSession(ID, USER)).rejects.toMatchObject({
      name: 'UpstreamError',
    });
    expect(calls.filter(({ authorized }) => authorized)).toEqual([]);

    state.served = 'v1alpha1';
    await expect(client.getSession(ID, USER)).resolves.toMatchObject({
      session: { id: ID },
    });
  });
});

describe('an installation on kagent 2', () => {
  it('keeps a conflict that is no open turn a ConflictError', async () => {
    const { client, state } = installation({ busy: conflict() });
    state.served = 'v1';

    await expect(
      client.sendMessage(ID, AGENT, MESSAGE, USER),
    ).rejects.toMatchObject({ name: 'ConflictError' });
  });
});
