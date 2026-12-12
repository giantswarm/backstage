import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { mockApis, TestApiProvider } from '@backstage/test-utils';
import { storageApiRef, type StorageApi } from '@backstage/core-plugin-api';
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { kagentApiRef } from '../../apis';
import { KagentApi, KagentInstallation } from '../../apis/types';
import { KagentSession } from '@giantswarm/backstage-plugin-agent-platform-common';
import { SessionsDataProvider, useSessions } from './SessionsDataProvider';
import { PortalSessionEndedError } from '@giantswarm/backstage-plugin-muster-react';

// Mock the fleet plumbing so the test drives the fan-out, classification and
// loading logic directly. `mock`-prefixed names are the only out-of-scope
// references jest allows inside a mock factory.
let mockConfigInstallations: string[] = ['gazelle', 'golem'];
// What the gs installation inventory reports for kagent: the installations
// whose API groups include kagent.dev and whose access is healthy (home first).
let mockKagent: {
  installations: string[];
  isProbing: boolean;
  isLoading?: boolean;
  home?: string;
} = {
  installations: ['gazelle', 'golem'],
  isProbing: false,
};
// The section's installation scope: everything, or one pinned installation.
let mockScope = 'all';
let mockAgentRows: unknown[] = [];
let mockCapabilities: Record<string, { isUserScoped?: boolean }> = {};

jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  ALL_INSTALLATIONS: 'all',
  applyInstallationScope: (installations: string[], scope: string) =>
    scope === 'all'
      ? installations
      : installations.filter(installation => installation === scope),
  useInstallations: () => ({
    installations: mockConfigInstallations.map(name => ({ name })),
    isLoading: false,
  }),
  useInstallationInventory: () => ({
    entries: [],
    home: mockKagent.home,
    isLoading: mockKagent.isLoading ?? false,
    isProbing: mockKagent.isProbing,
    // Only kagent matters to this provider; the inventory's other components
    // are somebody else's question.
    installationsWith: (component: string) =>
      component === 'kagent' ? mockKagent.installations : [],
    refresh: () => {},
  }),
  useInstallationScope: () => ({
    scope: mockScope,
    setScope: () => {},
    installations: [],
    home: mockKagent.home,
    isSingleInstallation: false,
    isLoading: false,
  }),
}));

jest.mock('../AgentsDataProvider', () => ({
  useAgents: () => ({ rows: mockAgentRows }),
}));

jest.mock('../../hooks/useKagentCapabilities', () => ({
  useKagentCapabilitiesMap: () => (installation: string) =>
    mockCapabilities[installation] ?? {},
}));

const listSessions = jest.fn();
const listSessionsIfComplete = jest.fn();
const listInstallations = jest.fn();

/** One entry of the backend's list; reachable unless said otherwise. */
function proxied(
  name: string,
  reachable: KagentInstallation['reachable'] = true,
  reason?: string,
): KagentInstallation {
  return { name, reachable, ...(reason && { reason }) };
}

const kagentApi = {
  listSessions,
  listSessionsIfComplete,
  listInstallations,
  getIdentity: jest.fn(),
} as unknown as KagentApi;

function session(overrides: Partial<KagentSession> = {}): KagentSession {
  return {
    id: 'gazelle/abc',
    sessionId: 'abc',
    installation: 'gazelle',
    title: 'A session',
    updatedAt: '2026-07-23T10:00:00Z',
    ...overrides,
  };
}

function namedError(name: string): Error {
  const error = new Error(name);
  error.name = name;
  return error;
}

function renderProvider(
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }),
  storage: StorageApi = mockApis.storage(),
  { enabled }: { enabled?: boolean } = {},
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestApiProvider
      apis={[
        [kagentApiRef, kagentApi],
        [storageApiRef, storage],
      ]}
    >
      <QueryClientProvider client={queryClient}>
        <SessionsDataProvider enabled={enabled}>
          {children}
        </SessionsDataProvider>
      </QueryClientProvider>
    </TestApiProvider>
  );
  return renderHook(() => useSessions(), { wrapper });
}

beforeEach(() => {
  listSessions.mockReset();
  listSessionsIfComplete.mockReset();
  // A fresh complete read lists what the list read did.
  listSessionsIfComplete.mockImplementation((installation: string) =>
    listSessions(installation),
  );
  listInstallations.mockReset();
  listInstallations.mockResolvedValue([proxied('gazelle'), proxied('golem')]);
  mockConfigInstallations = ['gazelle', 'golem'];
  mockKagent = { installations: ['gazelle', 'golem'], isProbing: false };
  mockAgentRows = [];
  mockCapabilities = {};
});

describe('SessionsDataProvider', () => {
  it('aggregates rows across installations, newest first', async () => {
    listSessions.mockImplementation((installation: string) =>
      Promise.resolve(
        installation === 'gazelle'
          ? [
              session({
                id: 'gazelle/old',
                createdAt: '2026-07-20T10:00:00Z',
                title: 'older',
              }),
            ]
          : [
              session({
                id: 'golem/new',
                installation: 'golem',
                createdAt: '2026-07-23T10:00:00Z',
                title: 'newer',
              }),
            ],
      ),
    );

    const { result } = renderProvider();

    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    expect(result.current.rows.map(row => row.title)).toEqual([
      'newer',
      'older',
    ]);
    // Every row carries its origin, since the list is fleet-wide.
    expect(result.current.rows.map(row => row.installation)).toEqual([
      'golem',
      'gazelle',
    ]);
  });

  it('queries one installation per kagent installation the backend proxies', async () => {
    listSessions.mockResolvedValue([]);

    renderProvider();

    await waitFor(() => expect(listSessions).toHaveBeenCalledTimes(2));
    expect(listSessions).toHaveBeenCalledWith('gazelle');
    expect(listSessions).toHaveBeenCalledWith('golem');
  });

  it('never queries an installation the backend lists but whose inventory lacks kagent', async () => {
    // The backend derives a kagent URL for every installation with a base
    // domain, so its list says nothing about who runs kagent. Before the
    // inventory, every such installation was asked and answered 404 or, when
    // its hostname is private, a 500 after the proxy timeout — on every view.
    mockConfigInstallations = ['gazelle', 'golem', 'wombat'];
    listInstallations.mockResolvedValue([
      proxied('gazelle'),
      proxied('golem'),
      proxied('wombat'),
    ]);
    mockKagent = { installations: ['gazelle', 'golem'], isProbing: false };
    listSessions.mockResolvedValue([]);

    renderProvider();

    await waitFor(() => expect(listSessions).toHaveBeenCalledTimes(2));
    expect(listSessions).toHaveBeenCalledWith('gazelle');
    expect(listSessions).toHaveBeenCalledWith('golem');
    expect(listSessions).not.toHaveBeenCalledWith('wombat');
  });

  it('trims the fan-out to the backend’s kagent allowlist', async () => {
    // kagent runs on only some installations; querying the rest is wasted work —
    // and each wasted request mints that installation's Dex token before it can
    // fail.
    listInstallations.mockResolvedValue([proxied('gazelle')]);
    listSessions.mockResolvedValue([]);

    renderProvider();

    await waitFor(() => expect(listSessions).toHaveBeenCalledTimes(1));
    expect(listSessions).toHaveBeenCalledWith('gazelle');
    expect(listSessions).not.toHaveBeenCalledWith('golem');
  });

  it('reads nothing, and lists nothing, while not enabled', async () => {
    listSessions.mockResolvedValue([session()]);

    const { result } = renderProvider(undefined, undefined, {
      enabled: false,
    });

    await waitFor(() => expect(listInstallations).toHaveBeenCalled());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(listSessions).not.toHaveBeenCalled();
    expect(result.current.rows).toEqual([]);
    expect(result.current.isLoadingMore).toBe(false);
  });

  it('queries nothing until the allowlist resolves', async () => {
    // The whole point of waiting: no request may go out before we know which
    // installations actually have kagent, or the fan-out is doomed-by-default.
    let resolveAllowlist: (value: KagentInstallation[]) => void = () => {};
    listInstallations.mockReturnValue(
      new Promise<KagentInstallation[]>(resolve => {
        resolveAllowlist = resolve;
      }),
    );
    listSessions.mockResolvedValue([]);

    const { result } = renderProvider();

    await waitFor(() => expect(result.current.isLoading).toBe(true));
    expect(listSessions).not.toHaveBeenCalled();

    resolveAllowlist([proxied('gazelle')]);

    await waitFor(() => expect(listSessions).toHaveBeenCalledTimes(1));
  });

  it('falls back to the inventory’s kagent installations when the backend list fails', async () => {
    // A backend hiccup must not look like "you have no sessions".
    listInstallations.mockRejectedValue(new Error('backend down'));
    listSessions.mockResolvedValue([session()]);

    const { result } = renderProvider();

    await waitFor(() => expect(listSessions).toHaveBeenCalledTimes(2));
    expect(result.current.rows.length).toBeGreaterThan(0);
  });

  describe('endpoint reachability', () => {
    it('never queries an installation the backend reports as not reachable from this portal', async () => {
      // The backend's unauthenticated probe already knows the answer; the
      // per-user request would only mint a token and wait out the proxy's
      // timeout into a 500, on every page view.
      listInstallations.mockResolvedValue([
        proxied('gazelle'),
        proxied('golem', false, 'DNS lookup failed (ENOTFOUND)'),
      ]);
      listSessions.mockResolvedValue([session()]);

      const { result } = renderProvider();

      await waitFor(() => expect(result.current.rows).toHaveLength(1));
      expect(listSessions).toHaveBeenCalledTimes(1);
      expect(listSessions).toHaveBeenCalledWith('gazelle');
      expect(result.current.notReachableInstallations).toEqual(['golem']);
      // Not a read failure: nothing was read.
      expect(result.current.unreachableInstallations).toEqual([]);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isLoadingMore).toBe(false);
    });

    it("queries an installation whose reachability is still 'unknown'", async () => {
      // The backend answers 'unknown' until its first probe settles; that is
      // not a verdict, so the installation is treated as it always was.
      listInstallations.mockResolvedValue([
        proxied('gazelle'),
        proxied('golem', 'unknown'),
      ]);
      listSessions.mockResolvedValue([]);

      const { result } = renderProvider();

      await waitFor(() => expect(listSessions).toHaveBeenCalledTimes(2));
      expect(listSessions).toHaveBeenCalledWith('golem');
      expect(result.current.notReachableInstallations).toEqual([]);
    });

    it('lists only installations that run kagent as not reachable', async () => {
      // The backend derives a kagent URL for every installation with a base
      // domain, so it also probes installations without kagent; an
      // unreachable URL there is nothing the Sessions tab needs to mention.
      mockConfigInstallations = ['gazelle', 'golem', 'wombat'];
      mockKagent = { installations: ['gazelle', 'golem'], isProbing: false };
      listInstallations.mockResolvedValue([
        proxied('gazelle'),
        proxied('golem', false, 'no answer within 3000 ms'),
        proxied('wombat', false, 'no answer within 3000 ms'),
      ]);
      listSessions.mockResolvedValue([]);

      const { result } = renderProvider();

      await waitFor(() => expect(listSessions).toHaveBeenCalledTimes(1));
      expect(result.current.notReachableInstallations).toEqual(['golem']);
    });

    it('ignores a names-only list persisted under the previous query key', async () => {
      // The agent-platform cache is persisted across releases. Before this
      // shape the list lived under ['agent-platform','kagent','installations']
      // as an array of names, for up to an hour; it must not be read as the
      // new shape, and must not stop the new key from being fetched.
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      queryClient.setQueryData(
        ['agent-platform', 'kagent', 'installations'],
        ['gazelle', 'golem', 'wombat'],
      );
      listInstallations.mockResolvedValue([
        proxied('gazelle'),
        proxied('golem', false, 'connection refused (ECONNREFUSED)'),
      ]);
      listSessions.mockResolvedValue([]);

      const { result } = renderProvider(queryClient);

      await waitFor(() => expect(listInstallations).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(result.current.notReachableInstallations).toEqual(['golem']),
      );
      expect(listSessions).toHaveBeenCalledTimes(1);
      expect(listSessions).toHaveBeenCalledWith('gazelle');
    });
  });

  it('excludes A2A subagent sessions', async () => {
    listSessions.mockImplementation((installation: string) =>
      Promise.resolve(
        installation === 'gazelle'
          ? [session({ id: 'gazelle/sub', source: 'agent' }), session()]
          : [],
      ),
    );

    const { result } = renderProvider();

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.rows[0].id).toBe('gazelle/abc');
  });

  describe('per-installation failure classification', () => {
    it.each([
      ['NotFoundError', 'kagent is not deployed there'],
      ['ServiceUnavailableError', 'the host does not resolve'],
    ])('stays silent for %s (%s)', async errorName => {
      // The common case across a fleet where kagent runs on a couple of
      // installations, and not something a user can act on.
      listSessions.mockImplementation((installation: string) =>
        installation === 'gazelle'
          ? Promise.resolve([session()])
          : Promise.reject(namedError(errorName)),
      );

      const { result } = renderProvider();

      await waitFor(() => expect(result.current.rows).toHaveLength(1));
      expect(result.current.unreachableInstallations).toEqual([]);
    });

    it.each([
      'ForbiddenError',
      'UnauthorizedError',
      // Raised by the backend for a 5xx/429, a timeout, or an unreadable body —
      // kagent answered and failed, so it is deployed and unwell. Must not share
      // the silent path with "unreachable", or a degraded installation's sessions
      // would vanish with no alert.
      'UpstreamError',
      'Error',
    ])('surfaces %s', async errorName => {
      listSessions.mockImplementation((installation: string) =>
        installation === 'gazelle'
          ? Promise.resolve([session()])
          : Promise.reject(namedError(errorName)),
      );

      const { result } = renderProvider();

      await waitFor(() =>
        expect(result.current.unreachableInstallations).toEqual(['golem']),
      );
      // The healthy installation's rows still render.
      expect(result.current.rows).toHaveLength(1);
    });

    it('carries why each installation could not be read', async () => {
      listSessions.mockImplementation((installation: string) =>
        installation === 'gazelle'
          ? Promise.resolve([session()])
          : Promise.reject(
              Object.assign(namedError('UpstreamError'), {
                status: 500,
                reason: 'timeout',
                requestId: 'req-9',
              }),
            ),
      );

      const { result } = renderProvider();

      await waitFor(() =>
        expect(result.current.readFailures).toEqual({
          golem: { reason: 'timed out', requestId: 'req-9' },
        }),
      );
    });

    it('does not let one failing installation empty the table', async () => {
      listSessions.mockImplementation((installation: string) =>
        installation === 'gazelle'
          ? Promise.resolve([session()])
          : Promise.reject(namedError('ForbiddenError')),
      );

      const { result } = renderProvider();

      await waitFor(() => expect(result.current.rows).toHaveLength(1));
      expect(result.current.isLoading).toBe(false);
    });
  });

  it('says the portal session ended when the portal refused the session token', async () => {
    listSessions.mockImplementation((installation: string) =>
      installation === 'gazelle'
        ? Promise.reject(new PortalSessionEndedError())
        : Promise.reject(namedError('NotFoundError')),
    );

    const { result } = renderProvider();

    await waitFor(() => expect(result.current.sessionEnded).toBe(true));
    expect(result.current.unreachableInstallations).toEqual(['gazelle']);
  });

  it('says the portal session ended on a refetch refused over rows read before', async () => {
    listSessions.mockImplementation((installation: string) =>
      installation === 'gazelle'
        ? Promise.resolve([session()])
        : Promise.reject(namedError('NotFoundError')),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { result } = renderProvider(queryClient);
    await waitFor(() => expect(result.current.rows).toHaveLength(1));

    listSessions.mockImplementation(() =>
      Promise.reject(new PortalSessionEndedError()),
    );
    await act(() => queryClient.refetchQueries());

    await waitFor(() => expect(result.current.sessionEnded).toBe(true));
    // The rows read before stay on screen, under the alert.
    expect(result.current.rows).toHaveLength(1);
  });

  describe('a failed read the person can retry', () => {
    const unavailable = () =>
      Object.assign(namedError('Error'), {
        status: 500,
        reason: 'unavailable',
      });

    it('is the whole answer only when no installation answered', async () => {
      listSessions.mockImplementation((installation: string) =>
        installation === 'gazelle'
          ? Promise.reject(unavailable())
          : Promise.reject(namedError('NotFoundError')),
      );

      const { result } = renderProvider();

      await waitFor(() =>
        expect(result.current.unreachableInstallations).toEqual(['gazelle']),
      );
      expect(result.current.nothingRead).toBe(true);
    });

    it('is partial when another installation answered, even with no sessions', async () => {
      listSessions.mockImplementation((installation: string) =>
        installation === 'gazelle'
          ? Promise.reject(unavailable())
          : Promise.resolve([]),
      );

      const { result } = renderProvider();

      await waitFor(() =>
        expect(result.current.unreachableInstallations).toEqual(['gazelle']),
      );
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.rows).toEqual([]);
      expect(result.current.nothingRead).toBe(false);
    });

    it('reads again, once, only the installations whose failure is reported', async () => {
      // The client's own policy retries; a person's Try again does not.
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: 3, retryDelay: 0 } },
      });
      listSessions.mockImplementation((installation: string) =>
        installation === 'gazelle'
          ? Promise.reject(unavailable())
          : Promise.reject(namedError('NotFoundError')),
      );

      const { result } = renderProvider(queryClient);
      await waitFor(() =>
        expect(result.current.unreachableInstallations).toEqual(['gazelle']),
      );
      const calls = (installation: string) =>
        listSessions.mock.calls.filter(([name]) => name === installation)
          .length;
      const before = { gazelle: calls('gazelle'), golem: calls('golem') };

      act(() => result.current.retry());
      await waitFor(() => expect(result.current.isRetrying).toBe(false));
      await act(() => new Promise(resolve => setTimeout(resolve, 50)));

      expect(calls('gazelle')).toBe(before.gazelle + 1);
      // kagent is not deployed there: no retry changes that.
      expect(calls('golem')).toBe(before.golem);
      expect(result.current.unreachableInstallations).toEqual(['gazelle']);
    });

    it('shows the rows once the retry answers', async () => {
      listSessions.mockImplementation((installation: string) =>
        installation === 'gazelle'
          ? Promise.reject(unavailable())
          : Promise.resolve([]),
      );
      const { result } = renderProvider();
      await waitFor(() =>
        expect(result.current.unreachableInstallations).toEqual(['gazelle']),
      );

      listSessions.mockImplementation(() => Promise.resolve([session()]));
      act(() => result.current.retry());

      await waitFor(() => expect(result.current.rows).toHaveLength(1));
      expect(result.current.unreachableInstallations).toEqual([]);
      expect(result.current.nothingRead).toBe(false);
    });
  });

  describe('loading states', () => {
    it('reports isLoadingMore, not isLoading, once some rows are in', async () => {
      // One installation answers, the other never settles: the table must show
      // what it has rather than a blocking skeleton.
      listSessions.mockImplementation((installation: string) =>
        installation === 'gazelle'
          ? Promise.resolve([session()])
          : new Promise(() => {}),
      );

      const { result } = renderProvider();

      await waitFor(() => expect(result.current.rows).toHaveLength(1));
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isLoadingMore).toBe(true);
    });

    it('keeps loading, not empty, while a failed read waits to retry', async () => {
      // A 500 whose retry is paused (the tab is in the background) leaves the
      // query pending but not `isLoading`: the table must not claim "No sessions".
      focusManager.setFocused(false);
      mockKagent = { installations: ['gazelle'], isProbing: false };
      listInstallations.mockResolvedValue([proxied('gazelle')]);
      listSessions
        .mockRejectedValueOnce(new Error('500 Internal Server Error'))
        .mockResolvedValue([session()]);

      try {
        const { result } = renderProvider(
          new QueryClient({
            defaultOptions: { queries: { retry: 1, retryDelay: 0 } },
          }),
        );

        await waitFor(() => expect(listSessions).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(result.current.isLoading).toBe(true));
        expect(result.current.rows).toHaveLength(0);

        act(() => focusManager.setFocused(true));

        await waitFor(() => expect(result.current.rows).toHaveLength(1));
        expect(result.current.isLoading).toBe(false);
      } finally {
        focusManager.setFocused(undefined);
      }
    });

    it('is not loading when no installations are configured', async () => {
      // useReachableInstallations reports isProbing forever on an empty fleet, so
      // without the hasInstallations gate this would pin isLoading true and hide
      // the "no installations configured" empty state.
      mockConfigInstallations = [];
      mockKagent = { installations: [], isProbing: true };

      const { result } = renderProvider();

      await waitFor(() => expect(result.current.hasInstallations).toBe(false));
      expect(result.current.isLoading).toBe(false);
    });
  });

  describe('user scoping', () => {
    it('flags an installation whose kagent is not user-scoped', async () => {
      mockCapabilities = { golem: { isUserScoped: false } };
      listSessions.mockImplementation((installation: string) =>
        Promise.resolve([session({ id: `${installation}/x`, installation })]),
      );

      const { result } = renderProvider();

      await waitFor(() => expect(result.current.rows).toHaveLength(2));
      expect(result.current.notUserScopedInstallations).toEqual(['golem']);
    });

    it.each([
      ['unknown', undefined],
      ['confirmed scoped', true],
    ])('stays silent when scoping is %s', async (_label, isUserScoped) => {
      // `undefined` means the probe hasn't resolved or kagent reported no subject
      // — warning there would flag a healthy installation for no reason.
      mockCapabilities = { golem: { isUserScoped } };
      listSessions.mockImplementation((installation: string) =>
        Promise.resolve([session({ id: `${installation}/x`, installation })]),
      );

      const { result } = renderProvider();

      await waitFor(() => expect(result.current.rows).toHaveLength(2));
      expect(result.current.notUserScopedInstallations).toEqual([]);
    });

    it('does not flag an installation contributing no rows', async () => {
      // Warning that a list "isn't yours" is meaningless when it's empty.
      mockCapabilities = { golem: { isUserScoped: false } };
      listSessions.mockImplementation((installation: string) =>
        Promise.resolve(installation === 'gazelle' ? [session()] : []),
      );

      const { result } = renderProvider();

      await waitFor(() => expect(result.current.rows).toHaveLength(1));
      expect(result.current.notUserScopedInstallations).toEqual([]);
    });
  });

  it('resolves agent display names from the loaded Agent CRs', async () => {
    mockAgentRows = [
      {
        id: 'gazelle/kagent/sre-agent',
        installation: 'gazelle',
        namespace: 'kagent',
        name: 'SRE agent',
        technicalName: 'sre-agent',
        description: '',
        skillCount: 0,
      },
    ];
    listSessions.mockImplementation((installation: string) =>
      Promise.resolve(
        installation === 'gazelle'
          ? [session({ agentId: 'kagent__NS__sre_agent' })]
          : [],
      ),
    );

    const { result } = renderProvider();

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.rows[0].agentName).toBe('SRE agent');
    expect(result.current.rows[0].agentTechnicalName).toBe('sre-agent');
  });

  it('throws when used outside the provider', () => {
    // React logs the render error itself; silence it so the suite output stays
    // readable.
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => renderHook(() => useSessions())).toThrow(
        /must be used within a SessionsDataProvider/,
      );
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe('SessionsDataProvider installation scope', () => {
  beforeEach(() => {
    mockKagent = {
      installations: ['gazelle', 'golem'],
      isProbing: false,
      home: 'gazelle',
    };
    mockScope = 'all';
  });

  it('requests the home installation alone until it has answered, then the rest', async () => {
    let answerHome!: (sessions: KagentSession[]) => void;
    listSessions.mockImplementation((installation: string) =>
      installation === 'gazelle'
        ? new Promise<KagentSession[]>(resolve => {
            answerHome = resolve;
          })
        : Promise.resolve([
            session({ id: 'golem/g1', sessionId: 'g1', installation: 'golem' }),
          ]),
    );

    const { result } = renderProvider();

    await waitFor(() => expect(listSessions).toHaveBeenCalledWith('gazelle'));
    // Nothing leaves for the other installation before the home has answered.
    expect(listSessions).not.toHaveBeenCalledWith('golem');
    expect(result.current.isLoading).toBe(true);

    answerHome([session()]);

    await waitFor(() => expect(listSessions).toHaveBeenCalledWith('golem'));
    await waitFor(() =>
      expect(result.current.rows.map(row => row.installation)).toEqual([
        'gazelle',
        'golem',
      ]),
    );
    expect(result.current.isLoading).toBe(false);
  });

  it('narrows the reads to a pinned installation', async () => {
    mockScope = 'golem';
    listSessions.mockResolvedValue([
      session({ id: 'golem/g1', sessionId: 'g1', installation: 'golem' }),
    ]);

    const { result } = renderProvider();

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(listSessions).toHaveBeenCalledTimes(1);
    expect(listSessions).toHaveBeenCalledWith('golem');
    expect(result.current.scope).toBe('golem');
    expect(result.current.installations).toEqual(['golem']);
  });

  it('counts an installation the portal cannot reach, without querying it', async () => {
    listInstallations.mockResolvedValue([
      proxied('gazelle'),
      proxied('golem', false, 'no answer within 3000 ms'),
    ]);
    listSessions.mockResolvedValue([session()]);

    const { result } = renderProvider();

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    // In `installations` — the scope's kagent installations — but never asked,
    // so it contributes no rows and lands in `notReachableInstallations`.
    expect(result.current.installations).toEqual(['gazelle', 'golem']);
    expect(result.current.notReachableInstallations).toEqual(['golem']);
    expect(listSessions).not.toHaveBeenCalledWith('golem');
  });

  describe('the notification record', () => {
    async function storedRecord() {
      const storage = mockApis.storage();
      const bucket = storage.forBucket('agent-platform');
      await bucket.set('sessionNotificationSettings', {
        sessions: {
          'gazelle/abc': { origin: 'portal', at: 1 },
          'gazelle/gone': { origin: 'portal', level: 'all', at: 1 },
          'golem/xyz': { level: 'muted', at: 1 },
        },
      });
      await bucket.set('notificationSeenMarks', {
        sessions: {
          'gazelle/abc': { mark: 'mark-abc', at: 1 },
          'gazelle/gone': { mark: 'mark-gone', at: 1 },
        },
        mcpSignIn: { gazelle: { mark: 'mark-mcp', at: 1 } },
      });
      return storage;
    }

    const settingsKeys = (storage: StorageApi) =>
      Object.keys(
        (
          storage
            .forBucket('agent-platform')
            .snapshot('sessionNotificationSettings').value as {
            sessions: object;
          }
        ).sessions,
      );
    const seenOf = (storage: StorageApi) =>
      storage.forBucket('agent-platform').snapshot('notificationSeenMarks')
        .value as {
        sessions: Record<string, unknown>;
        mcpSignIn: Record<string, unknown>;
      };

    const listing = (installation: string) =>
      Promise.resolve(
        installation === 'gazelle'
          ? [session({ id: 'gazelle/abc', sessionId: 'abc' })]
          : [
              session({
                id: 'golem/xyz',
                sessionId: 'xyz',
                installation: 'golem',
              }),
            ],
      );

    it('drops the entries of sessions a complete read no longer lists', async () => {
      listSessions.mockImplementation(listing);
      const storage = await storedRecord();

      renderProvider(undefined, storage);

      await waitFor(() =>
        expect(settingsKeys(storage)).toEqual(['gazelle/abc', 'golem/xyz']),
      );
      await waitFor(() =>
        expect(Object.keys(seenOf(storage).sessions)).toEqual(['gazelle/abc']),
      );
      // The MCP sign-in row's mark is per installation, not per session.
      expect(seenOf(storage).mcpSignIn).toEqual({
        gazelle: { mark: 'mark-mcp', at: 1 },
      });
      // Only the installation with something to prune is read again.
      expect(listSessionsIfComplete).toHaveBeenCalledTimes(1);
      expect(listSessionsIfComplete).toHaveBeenCalledWith('gazelle');
    });

    it('prunes nothing when the fresh read is not complete', async () => {
      listSessions.mockImplementation(listing);
      // Rows that did not parse, or a listing cut at the page limit.
      listSessionsIfComplete.mockResolvedValue(undefined);
      const storage = await storedRecord();

      renderProvider(undefined, storage);

      await waitFor(() =>
        expect(listSessionsIfComplete).toHaveBeenCalledWith('gazelle'),
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(settingsKeys(storage)).toEqual([
        'gazelle/abc',
        'gazelle/gone',
        'golem/xyz',
      ]);
    });

    it('keeps the entries of an installation whose read failed', async () => {
      listSessions.mockImplementation((installation: string) =>
        installation === 'gazelle'
          ? Promise.reject(namedError('UpstreamError'))
          : listing(installation),
      );
      const storage = await storedRecord();

      const { result } = renderProvider(undefined, storage);

      await waitFor(() =>
        expect(result.current.unreachableInstallations).toEqual(['gazelle']),
      );
      expect(listSessionsIfComplete).not.toHaveBeenCalled();
      expect(settingsKeys(storage)).toEqual([
        'gazelle/abc',
        'gazelle/gone',
        'golem/xyz',
      ]);
    });

    it('keeps the entries of an installation that is not read at all', async () => {
      mockKagent = { installations: ['gazelle'], isProbing: false };
      listSessions.mockImplementation(listing);
      const storage = await storedRecord();

      renderProvider(undefined, storage);

      await waitFor(() =>
        expect(settingsKeys(storage)).toEqual(['gazelle/abc', 'golem/xyz']),
      );
      expect(listSessionsIfComplete).not.toHaveBeenCalledWith('golem');
    });

    it('looks again only when the sessions change, not on every refetch', async () => {
      listSessions.mockImplementation(listing);
      // The fresh read fails, so no interval holds the next attempt back:
      // only a change of the listed sessions may start one.
      listSessionsIfComplete.mockRejectedValue(namedError('UpstreamError'));
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const storage = await storedRecord();

      renderProvider(queryClient, storage);
      await waitFor(() =>
        expect(listSessionsIfComplete).toHaveBeenCalledTimes(1),
      );
      await act(async () => {
        await queryClient.refetchQueries();
      });
      expect(listSessions).toHaveBeenCalledTimes(4);
      expect(listSessionsIfComplete).toHaveBeenCalledTimes(1);

      // A session appears: the set changed, so the record is compared again.
      listSessions.mockImplementation((installation: string) =>
        installation === 'gazelle'
          ? Promise.resolve([
              session({ id: 'gazelle/abc', sessionId: 'abc' }),
              session({ id: 'gazelle/new', sessionId: 'new' }),
            ])
          : listing(installation),
      );
      await act(async () => {
        await queryClient.refetchQueries();
      });
      await waitFor(() =>
        expect(listSessionsIfComplete).toHaveBeenCalledTimes(2),
      );
    });
  });
});
