import { PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { analyticsApiRef, storageApiRef } from '@backstage/core-plugin-api';
import { mockApis, TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';
import type { KagentSession } from '@giantswarm/backstage-plugin-agent-platform-common';

import { kagentApiRef } from '../apis';
import type { KagentApi } from '../apis/types';
import type { AgentRow } from '../components/AgentsDataProvider';
import { toAgentIdentifier } from '../components/SessionsDataProvider/helpers';
import {
  SessionStartCancelledError,
  useCreateSession,
} from './useCreateSession';

jest.mock('../components/OrganizationDirectoryProvider', () => ({
  ...jest.requireActual('../components/OrganizationDirectoryProvider'),
  useOrganizationDirectory: () =>
    jest.requireActual('../lib/__fixtures__/organizations')
      .TEST_ORGANIZATION_DIRECTORY,
}));

// The person's answer to the notice: the dialog's own test shows it.
const confirm = jest.fn(async (_request: unknown) => true);
jest.mock('../components/PublicAgentNotice', () => ({
  usePublicAgentNotice: () => confirm,
}));

// Opaque public namespaces: the organization comes from agent-manager.
const LUMEN_PUBLIC = 'share-3fa';
const PAYMENTS_PUBLIC = 'share-91c';

/** How many `list_organizations` calls fail first, as a timeout would. */
let listingFailures = 0;

/**
 * agent-manager on gazelle: the person belongs to payments, whose public
 * namespace is theirs, and is no member of lumen, whose public namespace
 * `list_agents` names.
 */
const callTool = jest.fn(
  async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    switch (name) {
      case 'x_agent-manager_get_info':
        return {
          capabilities: { organizations: true },
          namespaces: { default: 'kagent', managed: [] },
        };
      case 'x_agent-manager_list_organizations':
        if (listingFailures > 0) {
          listingFailures -= 1;
          throw new Error('backend_error: the API server did not answer');
        }
        return {
          organizations: [
            {
              name: 'payments',
              namespace: 'agents-payments',
              publicNamespace: PAYMENTS_PUBLIC,
              permissions: { updateOrganization: false, listAgents: true },
            },
          ],
        };
      case 'x_agent-manager_list_agents':
        return {
          public: true,
          agents: [],
          publicNamespaces: [
            { namespace: LUMEN_PUBLIC, organization: 'lumen' },
            { namespace: PAYMENTS_PUBLIC, organization: 'payments' },
          ],
        };
      case 'x_agent-manager_start_session':
        return { session: { id: `session-of-${String(args.requestId)}` } };
      default:
        throw new Error(`unexpected tool ${name}`);
    }
  },
);
const musterApi = { callTool } as unknown as MusterApi;

function agentIn(namespace: string): AgentRow {
  return {
    id: `gazelle/${namespace}/guide`,
    installation: 'gazelle',
    namespace,
    name: 'Onboarding guide',
    technicalName: 'guide',
    description: '',
    tags: [],
    skillCount: 0,
    readiness: 'ready',
  };
}

const analyticsApi = mockApis.analytics.mock();

function renderWith(listSessions: KagentApi['listSessions']) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  const kagentApi = { listSessions } as unknown as KagentApi;
  const wrapper = ({ children }: PropsWithChildren<{}>) => (
    <TestApiProvider
      apis={[
        [musterApiRef, musterApi],
        [kagentApiRef, kagentApi],
        [analyticsApiRef, analyticsApi],
        [storageApiRef, mockApis.storage()],
      ]}
    >
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </TestApiProvider>
  );
  return renderHook(() => useCreateSession('sessionsList'), { wrapper });
}

const noSessions = async () => [];

function startCalls() {
  return callTool.mock.calls
    .filter(([name]) => name === 'x_agent-manager_start_session')
    .map(([, args]) => args);
}

beforeEach(() => {
  listingFailures = 0;
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  callTool.mockClear();
  jest.mocked(analyticsApi.captureEvent).mockClear();
});

describe('useCreateSession on a public agent', () => {
  it.each<[string, KagentApi['listSessions']]>([
    ['with no session of the agent yet', noSessions],
    [
      'whose sessions cannot be read',
      async () => {
        throw new Error('kagent did not answer');
      },
    ],
  ])(
    'asks a person who is no member of its organization first, %s, then starts it in the public namespace',
    async (_case, listSessions) => {
      const { result } = renderWith(listSessions);
      const agent = agentIn(LUMEN_PUBLIC);

      let sessionId: string | undefined;
      await act(async () => {
        sessionId = await result.current.createSession({
          agent,
          prompt: 'How do I join?',
        });
      });

      expect(confirm).toHaveBeenCalledWith({
        agent,
        owner: { organization: 'lumen', member: false },
      });
      expect(sessionId).toMatch(/^session-of-/);
      expect(startCalls()).toEqual([
        expect.objectContaining({
          organization: 'lumen',
          public: true,
          name: 'guide',
        }),
      ]);
      expect(startCalls()[0]).not.toHaveProperty('namespace');
    },
  );

  it('starts nothing on Cancel, and reports neither an error nor a start', async () => {
    confirm.mockResolvedValue(false);
    const { result } = renderWith(noSessions);

    await act(async () => {
      await expect(
        result.current.createSession({
          agent: agentIn(LUMEN_PUBLIC),
          prompt: 'How do I join?',
        }),
      ).rejects.toBeInstanceOf(SessionStartCancelledError);
    });

    expect(startCalls()).toEqual([]);
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
  });

  it('asks nothing of a member of its organization', async () => {
    const { result } = renderWith(noSessions);

    await act(async () => {
      await result.current.createSession({
        agent: agentIn(PAYMENTS_PUBLIC),
        prompt: 'Sort this request',
      });
    });

    expect(confirm).not.toHaveBeenCalled();
    expect(startCalls()).toEqual([
      expect.objectContaining({ organization: 'payments', public: true }),
    ]);
  });

  it('asks nothing before a second session of the agent', async () => {
    const { result } = renderWith(async () => [
      {
        agentId: toAgentIdentifier(LUMEN_PUBLIC, 'guide'),
      } as KagentSession,
    ]);

    await act(async () => {
      await result.current.createSession({
        agent: agentIn(LUMEN_PUBLIC),
        prompt: 'And then?',
      });
    });

    expect(confirm).not.toHaveBeenCalled();
    expect(startCalls()).toHaveLength(1);
  });

  it('starts nothing, and says why, where it cannot read where the agent is', async () => {
    // Read again by the start, a later answer would place the public agent
    // with no notice decided.
    listingFailures = 1;
    const { result } = renderWith(noSessions);

    await act(async () => {
      await expect(
        result.current.createSession({
          agent: agentIn(LUMEN_PUBLIC),
          prompt: 'How do I join?',
        }),
      ).rejects.toThrow('the API server did not answer');
    });

    expect(confirm).not.toHaveBeenCalled();
    expect(startCalls()).toEqual([]);
    expect(result.current.error?.message).toMatch(
      'the API server did not answer',
    );
  });

  it('is under way while the notice is open; a second press of it answers the first, another submission gets its own session', async () => {
    let answer: (start: boolean) => void = () => {};
    confirm.mockImplementationOnce(
      () =>
        new Promise<boolean>(resolve => {
          answer = resolve;
        }),
    );
    const { result } = renderWith(noSessions);
    const agent = agentIn(LUMEN_PUBLIC);

    let first!: Promise<string>;
    let again!: Promise<string>;
    await act(async () => {
      first = result.current.createSession({ agent, prompt: 'How do I join?' });
    });
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(result.current.isCreating).toBe(true);
    let other!: Promise<string>;
    await act(async () => {
      again = result.current.createSession({ agent, prompt: 'How do I join?' });
      other = result.current.createSession({ agent, prompt: 'Who runs it?' });
    });
    await act(async () => {
      answer(true);
      await Promise.all([first, again, other]);
    });

    expect(await again).toBe(await first);
    expect(await other).not.toBe(await first);
    expect(startCalls()).toHaveLength(2);
    expect(result.current.isCreating).toBe(false);
  });
});
