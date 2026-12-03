import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  QueryClient,
  QueryClientProvider,
  type Query,
} from '@tanstack/react-query';
import type { AgentReadiness } from '@giantswarm/backstage-plugin-kubernetes-react';
import type { InstallationInventoryEntry } from '@giantswarm/backstage-plugin-gs';
import { markAgentDeployed } from '../../lib/pendingAgentCreations';
import { musterPublicAgentsQueryKey } from '../../lib/queryKeys';
import type {
  PublicAgentSummary,
  PublicOwner,
} from '../../lib/publicNamespaces';
import { buildResourceErrors } from '../resourceErrorFixtures';
import { AgentsDataProvider, useAgents } from './AgentsDataProvider';

// Mock the fleet-query plumbing so the test drives the loading/partial-result
// and sticky-accumulation logic directly (see also helpers.test.ts for the row
// mapping itself). One stub answers both reads the provider makes per render —
// the Agents and their carrier RemoteMCPServers — so the first call of
// a render is always the Agents' and the last the carriers'. The
// `mock`-prefixed names are the only out-of-scope references jest allows inside
// a mock factory.
const mockUseResources = jest.fn();
let mockConfigInstallations: string[] = ['alpha', 'beta', 'gaggle'];
// What the gs installation inventory reports for kagent: the installations
// whose API groups include kagent.dev and whose access is healthy (home
// first), and whether some installation may still answer.
let mockKagent: {
  installations: string[];
  isProbing: boolean;
  isLoading?: boolean;
  home?: string;
  /** The inventory's entries, for the kagent-missing rule. */
  entries?: InstallationInventoryEntry[];
} = {
  installations: ['alpha', 'beta', 'gaggle'],
  isProbing: false,
};
// The section's installation scope: everything, or one pinned installation.
let mockScope = 'all';

jest.mock('@giantswarm/backstage-plugin-gs', () => ({
  // The pure inventory selectors (`installationsWithoutComponent` and the
  // like) are the real ones.
  ...jest.requireActual('@giantswarm/backstage-plugin-gs'),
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
    entries: mockKagent.entries ?? [],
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

// Which installations' agent-manager can start a session as the person;
// the hook itself is covered in useMusterServerAvailability's tests.
let mockAgentManagerPresence: Record<string, string> = {};
jest.mock('../../hooks/useAgentManager', () => ({
  useAgentManagerAvailability: () => ({
    presenceOf: (name: string) => mockAgentManagerPresence[name] ?? 'available',
    isLoading: false,
    isUnavailable: false,
  }),
}));

// The public agents agent-manager lists per installation (`list_agents` with
// `public: true`) when it is asked, and the organization of each public
// namespace. The organization directory's `publicAgentsOf` answers the
// listing as last read into the query cache (`readPublicListings` stands for
// the directory's own read), so a summary changes only when it is read again.
let mockPublic: {
  agents: Record<string, PublicAgentSummary[]>;
  owners: Record<string, PublicOwner>;
} = { agents: {}, owners: {} };
// The installations whose agent-manager serves organizations, as the
// directory names them (`installations`).
let mockOrganizationInstallations: string[] = [];
const mockListPublicAgents = jest.fn();
const listPublicAgents = async (installation: string) => ({
  agents: mockPublic.agents[installation] ?? [],
  publicNamespaces: [],
});
jest.mock('../../hooks/useMusterPluginApi', () => ({
  useMusterPluginApi: () => ({}),
}));
jest.mock('../../hooks/publicAgentsQuery', () => {
  const { musterPublicAgentsQueryKey: keyOf } = jest.requireActual(
    '../../lib/queryKeys',
  );
  return {
    publicAgentsQuery: (_musterApi: unknown, installation: string) => ({
      queryKey: keyOf(installation),
      queryFn: () => mockListPublicAgents(installation),
      staleTime: 60_000,
      retry: false,
    }),
  };
});
jest.mock('../OrganizationDirectoryProvider', () => {
  const actual = jest.requireActual('../OrganizationDirectoryProvider');
  const { useQueryClient } = jest.requireActual('@tanstack/react-query');
  const { musterPublicAgentsQueryKey: keyOf } = jest.requireActual(
    '../../lib/queryKeys',
  );
  return {
    ...actual,
    useOrganizationDirectory: () => {
      const client = useQueryClient();
      return {
        ...actual.useOrganizationDirectory(),
        installations: mockOrganizationInstallations,
        publicAgentsOf: (installation: string) =>
          client.getQueryData(keyOf(installation))?.agents ?? [],
        publicOwnerOf: (_installation: string, namespace: string) =>
          mockPublic.owners[namespace],
      };
    },
  };
});

jest.mock('../ModelConfigsProvider', () => ({
  useModelConfigs: () => ({ modelConfigsFor: () => [], isLoading: false }),
}));

// No serving layer in view here: the rows carry no model state, which is the
// provider's contract when nobody mounted a ServingProvider above it.
jest.mock('../ServingProvider', () => ({
  useOptionalServing: () => undefined,
}));

jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => {
  // Harness reads answer empty, so `mockUseResources` sees only the Agents
  // and the carriers.
  const MockHarness = class {};
  const actual = jest.requireActual(
    '@giantswarm/backstage-plugin-kubernetes-react',
  );
  return {
    // The real module underneath: the toolset read pulls in the muster plugin,
    // whose resource classes extend this library's KubeObject at import time.
    ...actual,
    Agent: class {
      static group = actual.Agent.group;
      static plural = actual.Agent.plural;
    },
    Harness: MockHarness,
    ModelConfig: class {},
    RemoteMCPServer: class {},
    useResources: (...args: unknown[]) =>
      args[1] === MockHarness
        ? { resources: [], clustersData: [], isLoading: false, errors: [] }
        : mockUseResources(...args),
    isNotFoundError: (e: { type?: string; error?: { name?: string } }) =>
      e.type !== 'incompatibility' && e.error?.name === 'NotFoundError',
  };
});

// The namespace-by-namespace read of the installations a cluster-wide list
// was refused on (its own test is useNamespacedResources.test.tsx): an
// installation named here is read with these agents, and with empty Harness
// and RemoteMCPServer lists; one marked pending has not answered yet; any
// other refused installation is refused in every namespace too.
type MockNamespacedAgents = {
  agents: unknown[];
  data: unknown[];
  /** The RemoteMCPServers (toolset carriers) its namespaces answer with. */
  carriers?: unknown[];
  /** The namespaces whose Agent lists answered; others refused. */
  namespaces?: string[];
};
// One marked refused refused the list in every namespace (no tenant binds
// the person there).
let mockNamespacedRead: Record<
  string,
  MockNamespacedAgents | 'pending' | 'refused'
> = {};
jest.mock('../../hooks/useNamespacedResources', () => {
  const actual = jest.requireActual('../../hooks/useNamespacedResources');
  return {
    useNamespacedFallback: (base: { errors: unknown[] }, Resource: unknown) => {
      const { Agent, RemoteMCPServer } = jest.requireMock(
        '@giantswarm/backstage-plugin-kubernetes-react',
      );
      const forbidden: string[] = actual.forbiddenInstallationsOf(base.errors);
      const answer = (cluster: string) => mockNamespacedRead[cluster];
      const readOf = (cluster: string) =>
        answer(cluster) as MockNamespacedAgents;
      const read = forbidden.filter(
        cluster =>
          answer(cluster) &&
          answer(cluster) !== 'pending' &&
          answer(cluster) !== 'refused',
      );
      const agentsRead = Resource === Agent;
      const carriersOf = (cluster: string) =>
        Resource === RemoteMCPServer ? (readOf(cluster).carriers ?? []) : [];
      return actual.mergeNamespaced(base, {
        resources: agentsRead
          ? read.flatMap(cluster => readOf(cluster).agents)
          : read.flatMap(carriersOf),
        clustersData: read.map(cluster => ({
          cluster,
          data: agentsRead
            ? readOf(cluster).data
            : carriersOf(cluster).map(() => ({
                metadata: { name: 'carrier', resourceVersion: '1' },
              })),
          ...(agentsRead && readOf(cluster).namespaces
            ? { namespaces: readOf(cluster).namespaces }
            : {}),
        })),
        pendingInstallations: forbidden.filter(
          cluster => answer(cluster) === 'pending',
        ),
        unreadInstallations: forbidden.filter(
          cluster => !answer(cluster) || answer(cluster) === 'refused',
        ),
        refusedInstallations: forbidden.filter(
          cluster => answer(cluster) === 'refused',
        ),
      });
    },
  };
});

type AgentSpec = {
  name: string;
  /** Default `team-a`. */
  namespace?: string;
  resourceVersion?: string;
  description?: string;
  readiness?: AgentReadiness;
  /** Binds the gateway through a carrier of its own name. */
  bindsGateway?: boolean;
};

// Duck-typed stand-in for an Agent instance — only the getters toAgentRow uses.
function fakeAgent(cluster: string, spec: AgentSpec) {
  return {
    cluster,
    getNamespace: () => spec.namespace ?? 'team-a',
    getName: () => spec.name,
    getDisplayName: () => spec.name,
    getDescription: () => spec.description ?? '',
    getTags: () => [],
    getModelConfigName: () => undefined,
    getTemplateRef: () => undefined,
    getSkillCount: () => 0,
    getSkills: () => [],
    getReadiness: () => spec.readiness ?? 'ready',
    getHarnessName: () => 'kagent',
    getReadinessMessage: () => undefined,
    getHarnessWarnings: () => [],
    getAnnotations: () => undefined,
    getCreatedTimestamp: () => undefined,
    getMcpBindings: () =>
      spec.bindsGateway ? [{ server: { name: spec.name } }] : [],
  };
}

/**
 * alpha's namespace-by-namespace read of Agents, answered in `namespaces`,
 * holding `names` in share-3fa.
 */
function alphaReadHolding(
  names: string[],
  namespaces: string[] = ['share-3fa'],
): MockNamespacedAgents {
  return {
    agents: names.map(name =>
      fakeAgent('alpha', { name, namespace: 'share-3fa' }),
    ),
    data: names.map(name => ({ metadata: { name, resourceVersion: '1' } })),
    namespaces,
  };
}

/**
 * agent-manager's summary of a public agent of quince in share-3fa: by
 * default, one whose release has rendered no Agent yet.
 */
function publicSummary(
  fields: Partial<PublicAgentSummary> & { name: string },
): PublicAgentSummary {
  return {
    namespace: 'share-3fa',
    organization: 'quince',
    ready: null,
    exists: false,
    ...fields,
  };
}

/**
 * Build a `useResources` return value. `succeeded` maps each successfully-read
 * installation to the agents it returned (a name string, or a spec with
 * resourceVersion/description); `failed` lists installations whose read errored
 * (403/unreachable); `notFound` lists installations that 404'd (kagent not
 * installed).
 */
function result({
  succeeded = {},
  failed = [],
  notFound = [],
  isLoading = false,
}: {
  succeeded?: Record<string, Array<string | AgentSpec>>;
  failed?: string[];
  notFound?: string[];
  isLoading?: boolean;
}) {
  const specs = (entries: Array<string | AgentSpec>): AgentSpec[] =>
    entries.map(e => (typeof e === 'string' ? { name: e } : e));

  const resources = Object.entries(succeeded).flatMap(([cluster, entries]) =>
    specs(entries).map(spec => fakeAgent(cluster, spec)),
  );
  const clustersData = Object.entries(succeeded).map(([cluster, entries]) => ({
    cluster,
    data: specs(entries).map(spec => ({
      metadata: { name: spec.name, resourceVersion: spec.resourceVersion },
    })),
  }));
  const errors = buildResourceErrors({ failed, notFound });
  return { resources, clustersData, isLoading, errors };
}

function inventoryEntry(
  installation: string,
  overrides: Partial<InstallationInventoryEntry> & { kagent?: boolean } = {},
): InstallationInventoryEntry {
  const { kagent = true, ...rest } = overrides;
  return {
    installation,
    home: false,
    accessState: 'healthy',
    muted: false,
    probe: 'answered',
    components: { kagent, muster: true, kserve: false, capi: true },
    ...rest,
  };
}

let queryClient: QueryClient;

/** The directory's read of every listing in `mockPublic`. */
function readPublicListings() {
  for (const installation of Object.keys(mockPublic.agents)) {
    queryClient.setQueryData(musterPublicAgentsQueryKey(installation), {
      agents: mockPublic.agents[installation],
      publicNamespaces: [],
    });
  }
}
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <AgentsDataProvider>{children}</AgentsDataProvider>
  </QueryClientProvider>
);

const renderUseAgents = () => renderHook(() => useAgents(), { wrapper });

describe('AgentsDataProvider', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    queryClient = new QueryClient();
    mockUseResources.mockReset();
    mockNamespacedRead = {};
    mockAgentManagerPresence = {};
    mockPublic = { agents: {}, owners: {} };
    mockOrganizationInstallations = [];
    mockListPublicAgents.mockReset();
    mockListPublicAgents.mockImplementation(listPublicAgents);
    mockConfigInstallations = ['alpha', 'beta', 'gaggle'];
    mockKagent = {
      installations: ['alpha', 'beta', 'gaggle'],
      isProbing: false,
    };
  });

  it('lists Agents only on installations whose inventory has kagent, never elsewhere', () => {
    // gaggle is configured and reachable but runs no kagent: the inventory
    // leaves it out, so no list request ever goes there (it used to 404).
    mockKagent = { installations: ['alpha', 'beta'], isProbing: false };
    mockUseResources.mockReturnValue(result({}));

    renderUseAgents();

    expect(mockUseResources.mock.calls[0][0]).toEqual(['alpha', 'beta']);
  });

  it('shows a blocking skeleton while the inventory has not answered for the home yet', () => {
    mockKagent = { installations: [], isProbing: false, isLoading: true };
    mockUseResources.mockReturnValue(result({}));

    const { result: hook } = renderUseAgents();

    expect(hook.current.isLoading).toBe(true);
    expect(hook.current.rows).toHaveLength(0);
  });

  it('shows a blocking skeleton only until the first installation responds', () => {
    mockUseResources.mockReturnValue(result({ isLoading: true }));

    const { result: hook } = renderUseAgents();

    expect(hook.current.rows).toHaveLength(0);
    expect(hook.current.isLoading).toBe(true);
    expect(hook.current.isLoadingMore).toBe(false);
  });

  it('reports not-loading with no installations configured (so the empty state can show)', () => {
    // No installations configured: useReachableInstallations reports isProbing
    // forever (empty-status fallback). isLoading must not be pinned true, or the
    // "no installations configured" empty state is unreachable.
    mockConfigInstallations = [];
    mockKagent = { installations: [], isProbing: true };
    mockUseResources.mockReturnValue(result({}));

    const { result: hook } = renderUseAgents();

    expect(hook.current.hasInstallations).toBe(false);
    expect(hook.current.isLoading).toBe(false);
    expect(hook.current.isLoadingMore).toBe(false);
  });

  it('renders rows as soon as they arrive, even while other installations load', async () => {
    // alpha returned an agent; the fleet query is still loading (others pending).
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'] }, isLoading: true }),
    );

    const { result: hook } = renderUseAgents();

    await waitFor(() => expect(hook.current.rows).toHaveLength(1));
    // The already-loaded row must not be hidden behind a skeleton...
    expect(hook.current.isLoading).toBe(false);
    // ...but the UI still signals more installations are in flight.
    expect(hook.current.isLoadingMore).toBe(true);
  });

  it('says on each row why no session can start where agent-manager is out of reach as the person', async () => {
    mockAgentManagerPresence = { beta: 'sharedIdentity', gaggle: 'missing' };
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'], beta: ['b1'], gaggle: ['g1'] } }),
    );

    const { result: hook } = renderUseAgents();

    await waitFor(() => expect(hook.current.rows).toHaveLength(3));
    const blockerOf = (name: string) =>
      hook.current.rows.find(row => row.technicalName === name)?.sessionBlocker;
    expect(blockerOf('a1')).toBeUndefined();
    expect(blockerOf('b1')).toMatch(
      /^Muster on beta has no per-user sign-in in this portal/,
    );
    expect(blockerOf('g1')).toBe('Muster on gaggle lists no agent-manager.');
  });

  it('refreshes an agent’s fields on an in-place edit (same name, new resourceVersion)', async () => {
    mockUseResources.mockReturnValue(
      result({
        succeeded: {
          alpha: [{ name: 'a1', resourceVersion: '1', description: 'old' }],
        },
      }),
    );

    const { result: hook, rerender } = renderUseAgents();

    await waitFor(() => expect(hook.current.rows[0]?.description).toBe('old'));

    // Same name, bumped resourceVersion + edited description — must propagate.
    mockUseResources.mockReturnValue(
      result({
        succeeded: {
          alpha: [{ name: 'a1', resourceVersion: '2', description: 'new' }],
        },
      }),
    );
    rerender();

    await waitFor(() => expect(hook.current.rows[0]?.description).toBe('new'));
  });

  it('keeps an installation’s agents through a transient miss while it stays reachable', async () => {
    // First: both alpha and beta responded.
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'], beta: ['b1'] } }),
    );

    const { result: hook, rerender } = renderUseAgents();

    await waitFor(() => expect(hook.current.rows).toHaveLength(2));

    // A refetch returns only alpha this round, but beta is still reachable —
    // its agents must not vanish.
    mockUseResources.mockReturnValue(result({ succeeded: { alpha: ['a1'] } }));
    rerender();

    await waitFor(() =>
      expect(hook.current.rows.map(r => r.name).sort()).toEqual(['a1', 'b1']),
    );
  });

  it('prunes an installation that durably leaves the reachable set', async () => {
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'], beta: ['b1'] } }),
    );

    const { result: hook, rerender } = renderUseAgents();

    await waitFor(() => expect(hook.current.rows).toHaveLength(2));

    // beta drops out of the reachable set (session-expired / degraded / removed)
    // and is no longer queried — its stale agents must be pruned.
    mockKagent = { installations: ['alpha', 'gaggle'], isProbing: false };
    mockUseResources.mockReturnValue(result({ succeeded: { alpha: ['a1'] } }));
    rerender();

    await waitFor(() =>
      expect(hook.current.rows.map(r => r.name)).toEqual(['a1']),
    );
  });

  it('surfaces failing installations without dropping loaded rows', async () => {
    // Every reachable installation reports, so the fleet is genuinely settled and
    // `isLoadingMore` is false. beta is included (with no agents) deliberately:
    // an installation that has reported neither data nor an error still has a
    // query in flight, which *is* "loading more" — see the test above.
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'], beta: [] }, failed: ['gaggle'] }),
    );

    const { result: hook } = renderUseAgents();

    await waitFor(() =>
      expect(hook.current.unreachableInstallations).toEqual(['gaggle']),
    );
    expect(hook.current.rows).toHaveLength(1);
    expect(hook.current.isLoading).toBe(false);
    expect(hook.current.isLoadingMore).toBe(false);
  });

  it('lists the public agents of an installation its own read holds none of, and none of an Agent its answered read does not hold', async () => {
    // Every namespace of grizzly refused the person's read, and its
    // agent-manager lists a public agent there. alpha's read answered
    // without `gone`, which a cached summary still names as an Agent.
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'] }, failed: ['grizzly'] }),
    );
    mockKagent = { installations: ['alpha', 'grizzly'], isProbing: false };
    mockOrganizationInstallations = ['alpha', 'grizzly'];
    mockNamespacedRead = { grizzly: 'refused' };
    mockAgentManagerPresence = { grizzly: 'sharedIdentity' };
    const summary = (name: string): PublicAgentSummary => ({
      name,
      namespace: 'share-3fa',
      organization: 'quince',
      ready: true,
      exists: true,
    });
    mockPublic = {
      agents: { alpha: [summary('gone')], grizzly: [summary('guide')] },
      owners: { 'share-3fa': { organization: 'quince', member: false } },
    };
    readPublicListings();

    const { result: hook } = renderUseAgents();

    await waitFor(() =>
      expect(hook.current.rows.map(row => row.id)).toEqual([
        'alpha/team-a/a1',
        'grizzly/share-3fa/guide',
      ]),
    );
    expect(hook.current.rows[1]).toMatchObject({
      tenant: 'quince',
      publicOwner: { organization: 'quince' },
      // The session gate of its installation, as every row there has it.
      sessionBlocker: expect.stringContaining('no per-user sign-in'),
    });
    expect(hook.current.noAccessInstallations).toEqual([]);
  });

  it('lists the public agents an answered read cannot hold, and brings back none deleted while the list is open', async () => {
    // alpha's read, namespace by namespace, answered in team-a and share-3fa
    // and was refused in share-b07. agent-manager lists `starter` in
    // share-3fa, whose first install failed (no Agent object), `retired`
    // there, from before its release rendered, and `locked` in share-b07.
    mockKagent = { installations: ['alpha'], isProbing: false };
    mockOrganizationInstallations = ['alpha'];
    mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));
    mockNamespacedRead = {
      alpha: alphaReadHolding(['retired'], ['team-a', 'share-3fa']),
    };
    mockPublic = {
      agents: {
        alpha: [
          publicSummary({
            name: 'starter',
            releaseReason: 'InstallFailed',
            releaseMessage:
              'Helm install failed: timed out waiting for the condition',
          }),
          publicSummary({ name: 'retired' }),
          publicSummary({
            name: 'locked',
            namespace: 'share-b07',
            organization: 'lumen',
            ready: true,
            exists: true,
          }),
        ],
      },
      owners: {
        'share-3fa': { organization: 'quince', member: false },
        'share-b07': { organization: 'lumen', member: false },
      },
    };
    readPublicListings();

    const { result: hook, rerender } = renderUseAgents();
    const ids = () => hook.current.rows.map(row => row.id);

    await waitFor(() =>
      expect(ids()).toEqual([
        'alpha/share-b07/locked',
        'alpha/share-3fa/retired',
        'alpha/share-3fa/starter',
      ]),
    );
    // As agent-manager reports it.
    expect(hook.current.rows[2]).toMatchObject({
      readiness: 'notReady',
      readinessMessage:
        'Helm install failed: timed out waiting for the condition',
      publicOwner: { organization: 'quince' },
    });

    // `retired` is deleted: the read no longer holds it. The listing is
    // read again at once, and that read fails, so the cached summary still
    // names it.
    mockListPublicAgents.mockRejectedValue(new Error('muster did not answer'));
    mockNamespacedRead = {
      alpha: alphaReadHolding([], ['team-a', 'share-3fa']),
    };
    rerender();
    await waitFor(() =>
      expect(mockListPublicAgents).toHaveBeenCalledWith('alpha'),
    );
    await waitFor(() =>
      expect(ids()).toEqual([
        'alpha/share-b07/locked',
        'alpha/share-3fa/starter',
      ]),
    );

    // share-3fa now refuses the person's read too: the read cannot speak
    // for it, and still the summary brings `retired` back nowhere.
    mockNamespacedRead = { alpha: alphaReadHolding([], ['team-a']) };
    rerender();
    await waitFor(() =>
      expect(ids()).toEqual([
        'alpha/share-b07/locked',
        'alpha/share-3fa/starter',
      ]),
    );
  });

  it('reads the public listing again every minute, so rows from summaries follow it, and names a lost agent again only from a listing read after the loss', async () => {
    jest.useFakeTimers();
    try {
      // alpha's read answered in share-3fa and holds `guide`; agent-manager
      // lists it, and `starter`, whose first install is still running.
      mockKagent = { installations: ['alpha'], isProbing: false };
      mockOrganizationInstallations = ['alpha'];
      mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));
      mockNamespacedRead = { alpha: alphaReadHolding(['guide']) };
      const failed = {
        releaseReason: 'InstallFailed',
        releaseMessage: 'Helm install failed',
      };
      mockPublic = {
        agents: {
          alpha: [
            publicSummary({ name: 'guide', ready: true, exists: true }),
            publicSummary({ name: 'starter' }),
          ],
        },
        owners: { 'share-3fa': { organization: 'quince', member: false } },
      };
      readPublicListings();
      const { result: hook, rerender } = renderUseAgents();
      const rowsNow = () =>
        hook.current.rows.map(row => [row.technicalName, row.readiness]);
      await waitFor(() =>
        expect(rowsNow()).toEqual([
          ['guide', 'ready'],
          ['starter', 'pending'],
        ]),
      );

      // The first install fails.
      mockPublic.agents.alpha = [
        publicSummary({ name: 'guide', ready: true, exists: true }),
        publicSummary({ name: 'starter', ...failed }),
      ];
      await act(() => jest.advanceTimersByTimeAsync(60_000));
      await waitFor(() =>
        expect(rowsNow()).toEqual([
          ['guide', 'ready'],
          ['starter', 'notReady'],
        ]),
      );

      // `guide` is deleted, and made again under its name, and its first
      // install fails too; `starter` is uninstalled. The read lost `guide`
      // before the listing answered that.
      mockNamespacedRead = { alpha: alphaReadHolding([]) };
      rerender();
      await waitFor(() => expect(rowsNow()).toEqual([['starter', 'notReady']]));
      mockPublic.agents.alpha = [
        publicSummary({ name: 'guide', ...failed }),
        publicSummary({ name: 'starter', ...failed, deleting: true }),
      ];
      await act(() => jest.advanceTimersByTimeAsync(60_000));
      await waitFor(() => expect(rowsNow()).toEqual([['guide', 'notReady']]));
    } finally {
      jest.useRealTimers();
    }
  });

  it('reads the public listing every minute also once it names no public agent, so a failed release made elsewhere shows', async () => {
    jest.useFakeTimers();
    try {
      // alpha's agent-manager serves organizations, and its read answered
      // in share-3fa with `guide`, the only public agent agent-manager lists.
      mockKagent = { installations: ['alpha'], isProbing: false };
      mockOrganizationInstallations = ['alpha'];
      mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));
      mockNamespacedRead = { alpha: alphaReadHolding(['guide']) };
      mockPublic = {
        agents: {
          alpha: [publicSummary({ name: 'guide', ready: true, exists: true })],
        },
        owners: { 'share-3fa': { organization: 'quince', member: false } },
      };
      readPublicListings();
      const { result: hook, rerender } = renderUseAgents();
      await waitFor(() =>
        expect(hook.current.rows.map(row => row.id)).toEqual([
          'alpha/share-3fa/guide',
        ]),
      );

      // `guide` is deleted: the read loses it, and the listing, read again
      // at once, names no public agent.
      mockPublic.agents.alpha = [];
      mockNamespacedRead = { alpha: alphaReadHolding([]) };
      rerender();
      await waitFor(() =>
        expect(
          queryClient.getQueryData(musterPublicAgentsQueryKey('alpha')),
        ).toEqual({ agents: [], publicNamespaces: [] }),
      );
      expect(hook.current.rows).toEqual([]);

      // Someone makes `starter` public on alpha elsewhere, and its first
      // install fails: only agent-manager's answer changes.
      mockPublic.agents.alpha = [
        publicSummary({
          name: 'starter',
          releaseReason: 'InstallFailed',
          releaseMessage: 'Helm install failed: image pull back-off',
        }),
      ];
      await act(() => jest.advanceTimersByTimeAsync(60_000));
      await waitFor(() =>
        expect(hook.current.rows).toMatchObject([
          {
            id: 'alpha/share-3fa/starter',
            readiness: 'notReady',
            readinessMessage: 'Helm install failed: image pull back-off',
            publicOwner: { organization: 'quince' },
          },
        ]),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('reads the public listing every minute only where agent-manager serves organizations and the listing has answered once', async () => {
    jest.useFakeTimers();
    try {
      // alpha, beta and gaggle run kagent. alpha's listing answered with no
      // public agent. beta's agent-manager serves no organizations now; its
      // listing answered while it did. gaggle's serves them, but its listing
      // has never answered: read again, it would be pending each minute,
      // and the directory with it.
      mockKagent = {
        installations: ['alpha', 'beta', 'gaggle'],
        isProbing: false,
      };
      mockOrganizationInstallations = ['alpha', 'gaggle'];
      mockPublic.agents = { alpha: [], beta: [] };
      readPublicListings();
      await queryClient.prefetchQuery({
        queryKey: musterPublicAgentsQueryKey('gaggle'),
        queryFn: () => Promise.reject(new Error('muster did not answer')),
      });
      mockUseResources.mockReturnValue(
        result({ succeeded: { alpha: [], beta: [], gaggle: [] } }),
      );

      renderUseAgents();
      await act(() => jest.advanceTimersByTimeAsync(60_000));

      expect(mockListPublicAgents.mock.calls).toEqual([['alpha']]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('tells an installation where no namespace may be read apart from one that could not be read', async () => {
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'] }, failed: ['gaggle', 'grizzly'] }),
    );
    mockKagent = {
      installations: ['alpha', 'gaggle', 'grizzly'],
      isProbing: false,
    };
    mockNamespacedRead = { grizzly: 'refused' };

    const { result: hook } = renderUseAgents();

    await waitFor(() =>
      expect(hook.current.noAccessInstallations).toEqual(['grizzly']),
    );
    expect(hook.current.unreachableInstallations).toEqual(['gaggle']);
  });

  it('reads the agents again on Retry, with what muster and the controller say about their namespaces', async () => {
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: [], beta: [] }, failed: ['gaggle'] }),
    );
    const { result: hook } = renderUseAgents();
    await waitFor(() =>
      expect(hook.current.unreachableInstallations).toEqual(['gaggle']),
    );
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');

    await hook.current.retry();

    const keys = invalidate.mock.calls.flatMap(([filters]) =>
      filters?.queryKey ? [filters.queryKey] : [],
    );
    expect(keys).toEqual(
      expect.arrayContaining([
        ['muster', 'installations'],
        ['muster', 'servers', 'gaggle'],
        ['muster', 'agent-platform', 'agent-manager-info', 'gaggle'],
        ['agent-platform', 'kagent', 'agent-namespaces', 'gaggle'],
      ]),
    );
    const { group, plural } = jest.requireActual(
      '@giantswarm/backstage-plugin-kubernetes-react',
    ).Agent;
    const agentList = ['cluster', 'gaggle', 'list', group, 'v1alpha3', plural];
    const predicates = invalidate.mock.calls.flatMap(([filters]) =>
      filters?.predicate ? [filters.predicate] : [],
    );
    const matches = (queryKey: unknown[]) =>
      predicates.some(predicate => predicate({ queryKey } as never));
    expect(matches(agentList)).toBe(true);
    expect(matches([...agentList, '/apis/x/namespaces/team-a/agents'])).toBe(
      true,
    );
    expect(
      matches(['cluster', 'gaggle', 'list', group, 'v1alpha3', 'modelconfigs']),
    ).toBe(false);
  });

  // A settled fleet must not claim to be loading just because a poll is in
  // flight: every installation refetches on an interval now, and the bar sits
  // above the table.
  it('does not report loading more while a settled fleet refetches', async () => {
    const settled = {
      succeeded: { alpha: ['a1'], beta: ['b1'], gaggle: ['g1'] },
    };
    mockUseResources.mockReturnValue(result(settled));

    const { result: hook, rerender } = renderUseAgents();

    await waitFor(() => expect(hook.current.rows).toHaveLength(3));
    expect(hook.current.isLoadingMore).toBe(false);

    // A background poll is in flight for every installation.
    mockUseResources.mockReturnValue(result({ ...settled, isLoading: true }));
    rerender();
    expect(hook.current.isLoadingMore).toBe(false);
    expect(hook.current.rows).toHaveLength(3);
  });

  // The converse, and the reason `isProbing` stays in the signal: an
  // installation still `connecting` is absent from the healthy-only reachable
  // set, so it can never show up as a "pending installation" — but it may
  // resolve and contribute rows. Dropping the probe switched the bar off during
  // exactly this fan-in.
  it('reports loading more while installations are still being probed', async () => {
    // Only alpha is healthy so far; beta and gaggle are still connecting.
    mockKagent = { installations: ['alpha'], isProbing: true };
    mockUseResources.mockReturnValue(result({ succeeded: { alpha: ['a1'] } }));

    const { result: hook } = renderUseAgents();

    await waitFor(() => expect(hook.current.rows).toHaveLength(1));
    // alpha has reported, so nothing is "pending" — the probe is the only signal
    // that more rows are coming.
    expect(hook.current.isLoading).toBe(false);
    expect(hook.current.isLoadingMore).toBe(true);
  });

  it('treats a 404 (kagent not installed) as zero agents, not a failure', async () => {
    // grizzly is reachable but kagent isn't deployed there → the list 404s.
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'] }, notFound: ['grizzly'] }),
    );

    const { result: hook } = renderUseAgents();

    await waitFor(() => expect(hook.current.rows).toHaveLength(1));
    // grizzly must not be flagged as "couldn't read".
    expect(hook.current.unreachableInstallations).toEqual([]);
  });

  it('reclassifies a cluster when its error flips 404 → 403 on a refetch', async () => {
    // grizzly must be reachable for the card to consider it at all.
    mockConfigInstallations = ['alpha', 'grizzly'];
    mockKagent = { installations: ['alpha', 'grizzly'], isProbing: false };

    // First render: grizzly 404s (kagent not installed) → treated as empty.
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'] }, notFound: ['grizzly'] }),
    );

    const { result: hook, rerender } = renderUseAgents();

    await waitFor(() =>
      expect(hook.current.unreachableInstallations).toEqual([]),
    );

    // Same cluster now 403 on a background refetch (RBAC changed). The reconcile
    // signature must include the error name, or this same-cluster error→error
    // transition would be invisible and grizzly would stay unflagged.
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'] }, failed: ['grizzly'] }),
    );
    rerender();

    await waitFor(() =>
      expect(hook.current.unreachableInstallations).toEqual(['grizzly']),
    );
  });

  it('drops a failing installation from the card once it leaves the reachable set', async () => {
    // gaggle fails while still reachable → surfaced in the card.
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'] }, failed: ['gaggle'] }),
    );

    const { result: hook, rerender } = renderUseAgents();

    await waitFor(() =>
      expect(hook.current.unreachableInstallations).toEqual(['gaggle']),
    );

    // gaggle degrades mid-session: it leaves the reachable (healthy) set and is
    // no longer queried. The sidebar Cluster-access widget owns that state, so it
    // must drop out of the "couldn't read" card rather than duplicate it.
    mockKagent = { installations: ['alpha', 'beta'], isProbing: false };
    mockUseResources.mockReturnValue(result({ succeeded: { alpha: ['a1'] } }));
    rerender();

    await waitFor(() =>
      expect(hook.current.unreachableInstallations).toEqual([]),
    );
  });

  it('does not report an installation as unreachable while its agents are still shown', async () => {
    // alpha succeeded first...
    mockUseResources.mockReturnValue(result({ succeeded: { alpha: ['a1'] } }));

    const { result: hook, rerender } = renderUseAgents();

    await waitFor(() => expect(hook.current.rows).toHaveLength(1));

    // ...then a background refetch of alpha fails. Its last-known agent is still
    // shown, so it must not also be reported as "couldn't read".
    mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));
    rerender();

    await waitFor(() =>
      expect(hook.current.unreachableInstallations).toEqual([]),
    );
    expect(hook.current.rows).toHaveLength(1);
  });

  it('lists the agents of a person with a namespaced RoleBinding instead of "couldn’t read"', async () => {
    // alpha refuses the cluster-wide lists (403); its agent namespaces are
    // read one by one.
    mockKagent = { installations: ['alpha'], isProbing: false };
    mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));
    mockNamespacedRead = {
      alpha: {
        agents: [fakeAgent('alpha', { name: 'a1' })],
        data: [{ metadata: { name: 'a1', resourceVersion: '1' } }],
      },
    };

    const { result: hook } = renderUseAgents();

    await waitFor(() => expect(hook.current.rows).toHaveLength(1));
    expect(hook.current.rows[0].technicalName).toBe('a1');
    expect(hook.current.unreachableInstallations).toEqual([]);
    expect(hook.current.isLoading).toBe(false);
    expect(hook.current.isLoadingMore).toBe(false);
  });

  it('resolves a namespaced agent’s toolset from the RemoteMCPServers read the same way', async () => {
    mockKagent = { installations: ['alpha'], isProbing: false };
    mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));
    mockNamespacedRead = {
      alpha: {
        agents: [fakeAgent('alpha', { name: 'a1', bindsGateway: true })],
        data: [{ metadata: { name: 'a1', resourceVersion: '1' } }],
        carriers: [
          {
            cluster: 'alpha',
            getName: () => 'a1',
            getNamespace: () => 'team-a',
            getHeaderValue: (header: string) =>
              header === 'X-Muster-Toolset' ? 'preset:none' : undefined,
          },
        ],
      },
    };

    const { result: hook } = renderUseAgents();

    await waitFor(() =>
      expect(hook.current.rows[0]?.toolset).toEqual({
        state: 'declared',
        selectors: ['preset:none'],
        carrier: 'a1',
      }),
    );
  });

  it('keeps a namespaced read loading, never "couldn’t read", until its namespaces answer', async () => {
    mockKagent = { installations: ['alpha'], isProbing: false };
    mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));
    mockNamespacedRead = { alpha: 'pending' };

    const { result: hook, rerender } = renderUseAgents();

    expect(hook.current.isLoading).toBe(true);
    expect(hook.current.unreachableInstallations).toEqual([]);

    mockNamespacedRead = {
      alpha: {
        agents: [fakeAgent('alpha', { name: 'a1' })],
        data: [{ metadata: { name: 'a1', resourceVersion: '1' } }],
      },
    };
    rerender();

    await waitFor(() => expect(hook.current.rows).toHaveLength(1));
    expect(hook.current.unreachableInstallations).toEqual([]);
  });

  it('still says "couldn’t read" when every namespace refuses too', async () => {
    mockKagent = { installations: ['alpha'], isProbing: false };
    mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));

    const { result: hook } = renderUseAgents();

    await waitFor(() =>
      expect(hook.current.unreachableInstallations).toEqual(['alpha']),
    );
    expect(hook.current.rows).toHaveLength(0);
  });
});

describe('AgentsDataProvider installation scope', () => {
  beforeEach(() => {
    mockUseResources.mockReset();
    mockNamespacedRead = {};
    mockConfigInstallations = ['alpha', 'beta', 'gaggle'];
    mockKagent = {
      installations: ['alpha', 'beta', 'gaggle'],
      isProbing: false,
      home: 'alpha',
    };
    mockScope = 'all';
  });

  it('queries the home installation alone until it has answered, then the rest', async () => {
    // Whatever is asked, only alpha answers at first.
    mockUseResources.mockReturnValue(result({ succeeded: { alpha: ['a1'] } }));

    const { result: hook } = renderHook(() => useAgents(), { wrapper });

    // The very first read asks for the home installation only.
    expect(mockUseResources.mock.calls[0][0]).toEqual(['alpha']);
    await waitFor(() =>
      expect(hook.current.rows.map(row => row.name)).toEqual(['a1']),
    );
    // Once it answered, everyone in scope is asked.
    await waitFor(() =>
      expect(mockUseResources.mock.calls.at(-1)?.[0]).toEqual([
        'alpha',
        'beta',
        'gaggle',
      ]),
    );
    // Rows are on screen while the others load: not "loading", but "more".
    expect(hook.current.isLoading).toBe(false);
    expect(hook.current.isLoadingMore).toBe(true);
  });

  it('asks everyone at once when the home answers with a failure too', async () => {
    mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));

    renderHook(() => useAgents(), { wrapper });

    await waitFor(() =>
      expect(mockUseResources.mock.calls.at(-1)?.[0]).toEqual([
        'alpha',
        'beta',
        'gaggle',
      ]),
    );
  });

  it('narrows every read to a pinned installation', async () => {
    mockScope = 'beta';
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: ['a1'], beta: ['b1'] } }),
    );

    const { result: hook } = renderHook(() => useAgents(), { wrapper });

    expect(mockUseResources.mock.calls[0][0]).toEqual(['beta']);
    await waitFor(() =>
      expect(hook.current.rows.map(row => row.name)).toEqual(['b1']),
    );
    expect(hook.current.scope).toBe('beta');
    expect(hook.current.installations).toEqual(['beta']);
    expect(hook.current.isLoadingMore).toBe(false);
  });

  it('says kagent is missing from a pinned installation that answered without it', () => {
    mockScope = 'beta';
    mockKagent = {
      ...mockKagent,
      installations: ['alpha'],
      entries: [
        inventoryEntry('alpha', { home: true }),
        inventoryEntry('beta', { kagent: false }),
      ],
    };
    mockUseResources.mockReturnValue(result({}));

    const { result: hook } = renderHook(() => useAgents(), { wrapper });

    expect(hook.current.kagentMissing).toEqual({
      installations: ['beta'],
      canChooseAnother: true,
    });
  });

  it('does not say kagent is missing while a switched-off installation runs it', () => {
    mockKagent = {
      ...mockKagent,
      installations: [],
      entries: [
        inventoryEntry('alpha', { home: true, kagent: false }),
        inventoryEntry('beta', { muted: true }),
      ],
    };
    mockUseResources.mockReturnValue(result({}));

    const { result: hook } = renderHook(() => useAgents(), { wrapper });

    expect(hook.current.kagentMissing).toBeUndefined();
    expect(hook.current.kagentSwitchedOff).toEqual(['beta']);
  });

  it('holds kagent-missing back while agents are listed', async () => {
    // The inventory's answer for alpha just changed to "no kagent" while its
    // agents are still on screen: they are the answer, not the card.
    mockKagent = {
      ...mockKagent,
      installations: ['alpha'],
      entries: [inventoryEntry('alpha', { home: true, kagent: false })],
    };
    mockConfigInstallations = ['alpha'];
    mockUseResources.mockReturnValue(result({ succeeded: { alpha: ['a1'] } }));

    const { result: hook } = renderHook(() => useAgents(), { wrapper });

    await waitFor(() => expect(hook.current.rows).toHaveLength(1));
    expect(hook.current.kagentMissing).toBeUndefined();
  });

  it('names a pinned installation the portal does not know, and no inventory failure for it', () => {
    mockScope = 'old-lab';
    mockKagent = {
      ...mockKagent,
      entries: [
        inventoryEntry('alpha', {
          home: true,
          probe: 'failed',
          error: Object.assign(new Error('401'), { name: 'UnauthorizedError' }),
        }),
      ],
    };
    mockUseResources.mockReturnValue(result({}));

    const { result: hook } = renderHook(() => useAgents(), { wrapper });

    expect(hook.current.unknownPin).toBe('old-lab');
    expect(hook.current.inventoryFailure).toBeUndefined();
  });

  it('explains an empty list by an installation other than home that could not be asked', async () => {
    mockKagent = {
      ...mockKagent,
      installations: [],
      entries: [
        inventoryEntry('alpha', { home: true, kagent: false }),
        inventoryEntry('beta', {
          probe: 'failed',
          error: Object.assign(new Error('403'), { name: 'ForbiddenError' }),
        }),
      ],
    };
    mockUseResources.mockReturnValue(result({}));

    const { result: hook } = renderHook(() => useAgents(), { wrapper });

    await waitFor(() =>
      expect(hook.current.inventoryFailure).toMatchObject({
        installation: 'beta',
        kind: 'forbidden',
      }),
    );
    expect(hook.current.unknownPin).toBeUndefined();
  });

  it('reports an installation that could not be read next to the rows of the others', async () => {
    mockUseResources.mockReturnValue(
      result({
        succeeded: { alpha: ['a2', 'a1'], beta: [] },
        failed: ['gaggle'],
      }),
    );

    const { result: hook } = renderHook(() => useAgents(), { wrapper });

    await waitFor(() =>
      expect(hook.current.unreachableInstallations).toEqual(['gaggle']),
    );
    // Everyone in scope is listed; the flat rows are sorted by installation
    // and name, the home installation first.
    expect(hook.current.installations).toEqual(['alpha', 'beta', 'gaggle']);
    expect(hook.current.rows.map(row => [row.installation, row.name])).toEqual([
      ['alpha', 'a1'],
      ['alpha', 'a2'],
    ]);
  });

  it('polls the Agents list of an installation every 5 s while it awaits an agent deployed here', () => {
    mockUseResources.mockReturnValue(result({ succeeded: { alpha: [] } }));
    markAgentDeployed('alpha', {
      namespace: 'kagent',
      name: 'pr-reviewer',
    });

    renderUseAgents();

    const { refetchInterval } = mockUseResources.mock.calls[0][3] as {
      refetchInterval: (query: Query<unknown[]>) => number;
    };
    const agentsList = (installation: string, items: unknown[]) =>
      ({
        queryKey: ['cluster', installation, 'list', 'api.kagent.dev'],
        state: { data: items },
      }) as unknown as Query<unknown[]>;
    expect(refetchInterval(agentsList('alpha', []))).toBe(5_000);
    expect(refetchInterval(agentsList('beta', []))).toBe(60_000);
    // Listed (and ready): back on the baseline.
    expect(
      refetchInterval(
        agentsList('alpha', [
          {
            metadata: { namespace: 'kagent', name: 'pr-reviewer' },
            status: {
              conditions: [
                { type: 'Accepted', status: 'True' },
                { type: 'Ready', status: 'True' },
              ],
            },
          },
        ]),
      ),
    ).toBe(60_000);
  });
});
