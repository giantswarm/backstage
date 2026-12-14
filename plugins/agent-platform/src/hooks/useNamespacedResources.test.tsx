import { PropsWithChildren } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Agent,
  ModelConfig,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { kagentApiRef } from '../apis';
import {
  agentNamespacesOf,
  mergeNamespaced,
  useNamespacedResources,
} from './useNamespacedResources';

const mockFetchResourceList = jest.fn();
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  fetchResourceList: (...args: unknown[]) => mockFetchResourceList(...args),
}));

let mockMusterApi: object | undefined = {};
jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  useMusterPluginApi: () => mockMusterApi,
}));

let mockPresence = 'available';
jest.mock('./useAgentManager', () => ({
  useAgentManagerAvailability: () => ({
    presenceOf: () => mockPresence,
    isLoading: false,
  }),
}));

const mockGetInfo = jest.fn();
const mockListOrganizations = jest.fn();
const mockListPublicAgents = jest.fn();
jest.mock('../apis/AgentManagerClient', () => ({
  AgentManagerClient: jest.fn().mockImplementation(() => ({
    getInfo: () => mockGetInfo(),
    listOrganizations: () => mockListOrganizations(),
    listPublicAgents: () => mockListPublicAgents(),
  })),
}));

function modelConfigJson(name: string, namespace: string) {
  return {
    apiVersion: 'api.kagent.dev/v1alpha3',
    kind: 'ModelConfig',
    metadata: { name, namespace },
    spec: { provider: 'Anthropic', model: 'claude' },
  };
}

function named(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

/**
 * The person's RBAC per namespace: `read` lists one model, `empty` lists
 * none, `forbidden` refuses, `broken` fails otherwise (a timeout, a 500).
 */
function namespaces(
  rbac: Record<string, 'read' | 'empty' | 'forbidden' | 'broken'>,
) {
  mockFetchResourceList.mockImplementation(
    async ({ namespace }: { namespace: string }) => {
      switch (rbac[namespace] ?? 'forbidden') {
        case 'read':
          return [modelConfigJson('anthropic-main', namespace)];
        case 'empty':
          return [];
        case 'broken':
          throw new Error('HTTP 500');
        default:
          throw named('ForbiddenError', 'modelconfigs is forbidden');
      }
    },
  );
}

function listedNamespaces() {
  return mockFetchResourceList.mock.calls.map(([options]) => options.namespace);
}

/**
 * `listAgentNamespaces`: what the controller answers `ListAgents` with for
 * the person; without it, the portal has no kagent API bound.
 */
function renderNamespaced(
  installations: string[],
  listAgentNamespaces?: (installation: string) => Promise<string[]>,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: PropsWithChildren) => (
    <TestApiProvider
      apis={[
        [kubernetesApiRef, {}],
        ...(listAgentNamespaces
          ? [[kagentApiRef, { listAgentNamespaces }] as const]
          : []),
      ]}
    >
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </TestApiProvider>
  );
  return {
    queryClient,
    ...renderHook(() => useNamespacedResources(installations, ModelConfig), {
      wrapper,
    }),
  };
}

describe('agentNamespacesOf', () => {
  // The platform's namespace is the default get_info names: `kagent` before
  // the change-over, `public-agents` after it.
  it.each(['kagent', 'public-agents'])(
    'reads the platform namespace get_info names (%s) beside the managed ones',
    platform => {
      expect(
        agentNamespacesOf({
          namespaces: { default: platform, managed: ['team-a'] },
        } as never),
      ).toEqual([platform, 'team-a']);
    },
  );

  it('reads the kagent components’ namespace on an empty or missing answer', () => {
    expect(
      agentNamespacesOf({ namespaces: { default: '', managed: [] } } as never),
    ).toEqual(['kagent']);
    expect(agentNamespacesOf({} as never)).toEqual(['kagent']);
    expect(agentNamespacesOf(undefined, ['team-a'])).toEqual([
      'kagent',
      'team-a',
    ]);
  });
});

describe('useNamespacedResources', () => {
  beforeEach(() => {
    mockFetchResourceList.mockReset();
    mockGetInfo.mockReset();
    mockListOrganizations.mockReset();
    mockListPublicAgents.mockReset();
    mockListPublicAgents.mockResolvedValue({
      agents: [],
      publicNamespaces: [],
    });
    mockMusterApi = {};
    mockPresence = 'available';
  });

  it('reads the public namespaces agent-manager names, whose agents every person may list', async () => {
    mockGetInfo.mockResolvedValue({
      namespaces: { default: 'kagent', managed: [] },
      capabilities: { organizations: true },
    });
    mockListOrganizations.mockResolvedValue({ organizations: [] });
    mockListPublicAgents.mockResolvedValue({
      agents: [],
      publicNamespaces: [{ namespace: 'share-3fa', organization: 'quince' }],
    });
    namespaces({ kagent: 'read', 'share-3fa': 'read' });

    // The controller does not name it.
    const { result } = renderNamespaced(['gazelle'], async () => []);

    await waitFor(() =>
      expect(result.current.pendingInstallations).toEqual([]),
    );
    expect(listedNamespaces()).toEqual(['kagent', 'share-3fa']);
    expect(result.current.resources.map(mc => mc.getNamespace())).toEqual([
      'kagent',
      'share-3fa',
    ]);
  });

  it('waits for the person’s organizations, then reads their namespaces, which agent-manager’s managed list and the Agents do not name yet', async () => {
    // An organization made a moment ago: agent-manager's `managed` does not
    // name its namespace yet, and it holds no Agent the controller lists.
    mockGetInfo.mockResolvedValue({
      namespaces: { default: 'kagent', managed: [] },
      capabilities: { organizations: true },
    });
    let answerListing: (listing: unknown) => void = () => {};
    mockListOrganizations.mockReturnValue(
      new Promise(resolve => {
        answerListing = resolve;
      }),
    );
    namespaces({ kagent: 'read', 'agents-acme': 'read' });

    const { result } = renderNamespaced(['gazelle'], async () => []);

    await waitFor(() => expect(mockListOrganizations).toHaveBeenCalled());
    expect(result.current.pendingInstallations).toEqual(['gazelle']);
    expect(listedNamespaces()).toEqual([]);

    answerListing({
      organizations: [
        {
          name: 'acme',
          namespace: 'agents-acme',
          permissions: { member: true, createAgents: true },
        },
        // Not ready: the operator has not reported its namespace yet.
        {
          name: 'fresh',
          permissions: { updateOrganization: true, listAgents: false },
        },
      ],
    });
    await waitFor(() =>
      expect(result.current.pendingInstallations).toEqual([]),
    );
    expect(listedNamespaces()).toEqual(['kagent', 'agents-acme']);
    expect(result.current.resources.map(mc => mc.getNamespace())).toEqual([
      'kagent',
      'agents-acme',
    ]);
  });

  it('reads agent-manager’s other namespaces when the person’s organizations cannot be read', async () => {
    mockGetInfo.mockResolvedValue({
      namespaces: { default: 'kagent', managed: ['team-a'] },
      capabilities: { organizations: true },
    });
    mockListOrganizations.mockRejectedValue(
      new Error('backend_error: the API server did not answer in time'),
    );
    namespaces({ kagent: 'read', 'team-a': 'read' });

    const { result } = renderNamespaced(['gazelle']);

    await waitFor(() =>
      expect(result.current.pendingInstallations).toEqual([]),
    );
    expect(mockListOrganizations).toHaveBeenCalled();
    expect(result.current.unreadInstallations).toEqual([]);
    expect(listedNamespaces()).toEqual(['kagent', 'team-a']);
  });

  it('reads the models of the namespaces a person with a namespaced RoleBinding may read, skipping the refused ones', async () => {
    mockGetInfo.mockResolvedValue({
      namespaces: { default: 'kagent', managed: ['team-a'] },
    });
    namespaces({ kagent: 'read', 'team-a': 'forbidden' });

    const { result } = renderNamespaced(['gazelle']);

    await waitFor(() =>
      expect(result.current.pendingInstallations).toEqual([]),
    );
    expect(result.current.unreadInstallations).toEqual([]);
    expect(
      result.current.resources.map(mc => [mc.cluster, mc.getNamespace()]),
    ).toEqual([['gazelle', 'kagent']]);
    // It names the namespaces it answered in, so the refused one is known
    // to be unread.
    expect(result.current.clustersData).toEqual([
      {
        cluster: 'gazelle',
        data: [modelConfigJson('anthropic-main', 'kagent')],
        namespaces: ['kagent'],
      },
    ]);
    expect(listedNamespaces()).toEqual(['kagent', 'team-a']);
  });

  it('reads the tenants the controller lists for the person, which agent-manager leaves out where they may not create', async () => {
    // A user of org-a: agent-manager names only the namespaces they may
    // create in, so org-a comes from the controller's ListAgents alone.
    mockGetInfo.mockResolvedValue({
      namespaces: { default: 'kagent', managed: [] },
    });
    namespaces({ kagent: 'read', 'org-a': 'read', 'org-b': 'forbidden' });

    const { result } = renderNamespaced(['gazelle'], async () => ['org-a']);

    await waitFor(() =>
      expect(result.current.pendingInstallations).toEqual([]),
    );
    expect(result.current.resources.map(mc => mc.getNamespace())).toEqual([
      'kagent',
      'org-a',
    ]);
    expect(listedNamespaces()).toEqual(['kagent', 'org-a']);
  });

  it('reads agent-manager’s namespaces when the controller does not answer the list', async () => {
    mockGetInfo.mockResolvedValue({
      namespaces: { default: 'kagent', managed: ['team-a'] },
    });
    namespaces({ kagent: 'read', 'team-a': 'read' });

    const { result } = renderNamespaced(['gazelle'], async () => {
      throw named('NotFoundError', 'no agent list endpoint');
    });

    await waitFor(() =>
      expect(result.current.pendingInstallations).toEqual([]),
    );
    expect(result.current.unreadInstallations).toEqual([]);
    expect(listedNamespaces()).toEqual(['kagent', 'team-a']);
  });

  it('stays pending until every namespace has answered', async () => {
    mockGetInfo.mockResolvedValue({
      namespaces: { default: 'kagent', managed: ['team-a'] },
    });
    let answerTeamA: (items: unknown[]) => void = () => {};
    mockFetchResourceList.mockImplementation(
      ({ namespace }: { namespace: string }) =>
        namespace === 'kagent'
          ? Promise.resolve([modelConfigJson('anthropic-main', 'kagent')])
          : new Promise(resolve => {
              answerTeamA = resolve;
            }),
    );

    const { result } = renderNamespaced(['gazelle']);

    await waitFor(() =>
      expect(listedNamespaces()).toEqual(['kagent', 'team-a']),
    );
    expect(result.current.pendingInstallations).toEqual(['gazelle']);
    expect(result.current.resources).toEqual([]);

    answerTeamA([modelConfigJson('team-model', 'team-a')]);
    await waitFor(() =>
      expect(result.current.pendingInstallations).toEqual([]),
    );
    expect(result.current.resources).toHaveLength(2);
  });

  it('leaves an installation unread when a namespace fails for another reason', async () => {
    mockGetInfo.mockResolvedValue({
      namespaces: { default: 'kagent', managed: ['team-a'] },
    });
    namespaces({ kagent: 'read', 'team-a': 'broken' });

    const { result } = renderNamespaced(['gazelle']);

    await waitFor(() =>
      expect(result.current.pendingInstallations).toEqual([]),
    );
    expect(result.current.unreadInstallations).toEqual(['gazelle']);
    expect(result.current.refusedInstallations).toEqual([]);
    expect(result.current.resources).toEqual([]);
    expect(result.current.clustersData).toEqual([]);
  });

  it('leaves an installation unread, and refused, when every namespace refuses', async () => {
    mockGetInfo.mockResolvedValue({
      namespaces: { default: 'kagent', managed: [] },
    });
    namespaces({});

    const { result } = renderNamespaced(['gazelle']);

    await waitFor(() =>
      expect(result.current.pendingInstallations).toEqual([]),
    );
    expect(result.current.unreadInstallations).toEqual(['gazelle']);
    expect(result.current.refusedInstallations).toEqual(['gazelle']);
    expect(result.current.resources).toEqual([]);
  });

  it('reads the kagent components’ namespace when agent-manager fails to answer', async () => {
    mockGetInfo.mockRejectedValue(new Error('agent-manager is not reachable'));
    namespaces({ kagent: 'read' });

    const { result } = renderNamespaced(['gazelle']);

    await waitFor(() => expect(result.current.resources).toHaveLength(1));
    expect(result.current.unreadInstallations).toEqual([]);
  });

  it('leaves an installation unread when agent-manager fails to answer and the kagent components’ namespace is empty', async () => {
    mockGetInfo.mockRejectedValue(new Error('agent-manager is not reachable'));
    namespaces({ kagent: 'empty' });

    const { result } = renderNamespaced(['gazelle']);

    await waitFor(() =>
      expect(result.current.unreadInstallations).toEqual(['gazelle']),
    );
    expect(result.current.pendingInstallations).toEqual([]);
    expect(result.current.clustersData).toEqual([]);
  });

  it('leaves an installation unread when muster could not say whether agent-manager runs and the kagent components’ namespace is empty', async () => {
    mockPresence = 'unknown';
    namespaces({ kagent: 'empty' });

    const { result } = renderNamespaced(['gazelle']);

    await waitFor(() =>
      expect(result.current.unreadInstallations).toEqual(['gazelle']),
    );
    expect(mockGetInfo).not.toHaveBeenCalled();
    expect(result.current.clustersData).toEqual([]);
  });

  it('reads an empty kagent components’ namespace as none where muster lists no agent-manager', async () => {
    mockPresence = 'missing';
    namespaces({ kagent: 'empty' });

    const { result } = renderNamespaced(['gazelle']);

    await waitFor(() =>
      expect(result.current.clustersData).toEqual([
        { cluster: 'gazelle', data: [], namespaces: ['kagent'] },
      ]),
    );
    expect(result.current.unreadInstallations).toEqual([]);
  });

  it('asks no agent-manager its muster does not list, and reads the kagent components’ namespace', async () => {
    mockPresence = 'missing';
    namespaces({ kagent: 'read' });

    const { result } = renderNamespaced(['gazelle']);

    await waitFor(() => expect(result.current.resources).toHaveLength(1));
    expect(mockGetInfo).not.toHaveBeenCalled();
    expect(listedNamespaces()).toEqual(['kagent']);
  });

  it('never persists the per-person lists', async () => {
    mockPresence = 'missing';
    namespaces({ kagent: 'read' });

    const { result, queryClient } = renderNamespaced(['gazelle']);

    await waitFor(() => expect(result.current.resources).toHaveLength(1));
    const [list] = queryClient
      .getQueryCache()
      .findAll({ queryKey: ['cluster', 'gazelle', 'list'] });
    expect(list.meta).toEqual({ persist: false });
    expect(list.queryKey.at(-1)).toBe(
      '/apis/api.kagent.dev/v1alpha3/namespaces/kagent/modelconfigs/',
    );
  });
});

describe('useNamespacedResources for Agents', () => {
  beforeEach(() => {
    mockFetchResourceList.mockReset();
    mockGetInfo.mockReset();
    mockMusterApi = {};
    mockPresence = 'available';
  });

  it('lists the Agents of the namespaces the person may read, with their refetch interval', async () => {
    mockGetInfo.mockResolvedValue({
      namespaces: { default: 'kagent', managed: ['team-a'] },
    });
    mockFetchResourceList.mockImplementation(
      async ({ namespace }: { namespace: string }) => {
        if (namespace !== 'kagent') {
          throw named('ForbiddenError', 'agents is forbidden');
        }
        return [
          {
            apiVersion: 'api.kagent.dev/v1alpha2',
            kind: 'Agent',
            metadata: { name: 'helper', namespace: 'kagent' },
            spec: {},
          },
        ];
      },
    );
    const refetchInterval = jest.fn(() => 30_000);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: PropsWithChildren) => (
      <TestApiProvider apis={[[kubernetesApiRef, {}]]}>
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      </TestApiProvider>
    );

    const { result } = renderHook(
      () =>
        useNamespacedResources(['gazelle'], Agent, {
          enableDiscovery: false,
          refetchInterval,
        }),
      { wrapper },
    );

    await waitFor(() =>
      expect(result.current.pendingInstallations).toEqual([]),
    );
    expect(
      result.current.resources.map(agent => [
        agent.cluster,
        agent.getNamespace(),
        agent.getName(),
      ]),
    ).toEqual([['gazelle', 'kagent', 'helper']]);
    expect(refetchInterval).toHaveBeenCalled();
  });
});

describe('mergeNamespaced', () => {
  const forbidden = (cluster: string) => ({
    cluster,
    error: named('ForbiddenError', 'forbidden'),
    retry: () => {},
  });
  const base = {
    resources: [{ cluster: 'beta' }],
    clustersData: [{ cluster: 'beta', data: [] }],
    errors: [
      forbidden('alpha'),
      forbidden('gamma'),
      forbidden('delta'),
      { cluster: 'epsilon', error: new Error('timeout'), retry: () => {} },
    ],
    isLoading: false,
  };

  it('answers a read installation with its namespaces, keeps a pending one quiet and an unread one failed', () => {
    const merged = mergeNamespaced(base, {
      resources: [{ cluster: 'alpha' }, { cluster: 'delta' }],
      clustersData: [{ cluster: 'alpha', data: [] }],
      pendingInstallations: ['gamma'],
      unreadInstallations: ['delta'],
      refusedInstallations: ['delta'],
    });

    expect(merged.clustersData.map(({ cluster }) => cluster)).toEqual([
      'beta',
      'alpha',
    ]);
    expect(merged.resources).toEqual([
      { cluster: 'beta' },
      { cluster: 'alpha' },
    ]);
    expect(merged.errors.map(({ cluster }) => cluster)).toEqual([
      'delta',
      'epsilon',
    ]);
    expect(merged.isLoading).toBe(true);
    expect(merged.refusedInstallations).toEqual(['delta']);
  });

  it('passes a result without refusals through', () => {
    const plain = { ...base, errors: [base.errors[3]] };

    expect(
      mergeNamespaced(plain, {
        resources: [],
        clustersData: [],
        pendingInstallations: [],
        unreadInstallations: [],
        refusedInstallations: [],
      }),
    ).toEqual({ ...plain, refusedInstallations: [] });
  });
});
