import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { buildResourceErrors } from '../resourceErrorFixtures';
import { ModelConfigsProvider, useModelConfigs } from './ModelConfigsProvider';

// Mock the fleet-query plumbing so the test drives the reachable→with-models
// narrowing directly. The `mock`-prefixed names are the only out-of-scope
// references jest allows inside a mock factory.
const mockUseResources = jest.fn();
let mockConfigInstallations: string[] = ['alpha', 'beta', 'gaggle'];
// What the gs installation inventory reports for kagent (see
// AgentsDataProvider.test.tsx).
let mockKagent: {
  installations: string[];
  isProbing: boolean;
  isLoading?: boolean;
  home?: string;
  /** Inventory entries, for the installations `installationsWith` leaves out. */
  entries?: unknown[];
} = {
  installations: ['alpha', 'beta', 'gaggle'],
  isProbing: false,
};
// The section's installation scope: everything, or one pinned installation.
let mockScope = 'all';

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

jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  // The real module underneath: the namespaced read's module pulls in the
  // muster plugin, whose resource classes extend this library's KubeObject at
  // import time.
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  ModelConfig: class {},
  useResources: (...args: unknown[]) => mockUseResources(...args),
  isNotFoundError: (e: { type?: string; error?: { name?: string } }) =>
    e.type !== 'incompatibility' && e.error?.name === 'NotFoundError',
}));

// The namespace-by-namespace read of the installations a cluster-wide list
// was forbidden on; its own test is useNamespacedResources.test.tsx. The stub
// answers with models, pending and unread installations; every other
// installation asked was read (an empty list when it has no models).
const mockUseNamespacedModelConfigs = jest.fn();
jest.mock('../../hooks/useNamespacedResources', () => {
  const actual = jest.requireActual('../../hooks/useNamespacedResources');
  return {
    useNamespacedFallback: (base: never) => {
      const forbidden: string[] = actual.forbiddenInstallationsOf(
        (base as { errors: unknown[] }).errors,
      );
      const namespaced = mockUseNamespacedModelConfigs(forbidden);
      return actual.mergeNamespaced(base, {
        ...namespaced,
        clustersData: forbidden
          .filter(
            name =>
              !namespaced.pendingInstallations.includes(name) &&
              !namespaced.unreadInstallations.includes(name),
          )
          .map(cluster => ({ cluster, data: [] })),
      });
    },
  };
});
const NOTHING_NAMESPACED = {
  resources: [],
  pendingInstallations: [],
  unreadInstallations: [],
};

// Duck-typed stand-in for a ModelConfig instance — the provider only reads
// `.cluster`.
function fakeModelConfig(cluster: string) {
  return { cluster };
}

/**
 * Build a `useResources` return value. `succeeded` maps each installation to how
 * many ModelConfigs it returned; `failed` lists installations whose read errored
 * (403/unreachable); `notFound` lists installations that 404'd (kagent not
 * installed).
 */
function result({
  succeeded = {},
  failed = [],
  notFound = [],
  isLoading = false,
}: {
  succeeded?: Record<string, number>;
  failed?: string[];
  notFound?: string[];
  isLoading?: boolean;
}) {
  const resources = Object.entries(succeeded).flatMap(([cluster, count]) =>
    Array.from({ length: count }, () => fakeModelConfig(cluster)),
  );
  // The raw per-cluster result, present for every cluster that answered
  // (an empty list included) -- what the provider counts as "settled".
  const clustersData = Object.keys(succeeded).map(cluster => ({
    cluster,
    data: [],
  }));
  const errors = buildResourceErrors({ failed, notFound });
  return { resources, clustersData, isLoading, errors };
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <ModelConfigsProvider>{children}</ModelConfigsProvider>
);

const renderUseModelConfigs = () =>
  renderHook(() => useModelConfigs(), { wrapper });

describe('ModelConfigsProvider', () => {
  beforeEach(() => {
    mockUseResources.mockReset();
    mockUseNamespacedModelConfigs.mockReset();
    mockUseNamespacedModelConfigs.mockReturnValue(NOTHING_NAMESPACED);
    mockConfigInstallations = ['alpha', 'beta', 'gaggle'];
    mockKagent = {
      installations: ['alpha', 'beta', 'gaggle'],
      isProbing: false,
    };
  });

  it('only queries the installations whose inventory has kagent', () => {
    // gaggle is configured and healthy but has no kagent.dev API group: it is
    // never asked for ModelConfigs.
    mockKagent = { installations: ['alpha', 'beta'], isProbing: false };
    mockUseResources.mockReturnValue(result({}));

    renderUseModelConfigs();

    // First positional arg to useResources is the installation list.
    expect(mockUseResources.mock.calls[0][0]).toEqual(['alpha', 'beta']);
  });

  it('offers only reachable installations that returned a model', () => {
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: 2, beta: 0 } }),
    );

    const { result: hook } = renderUseModelConfigs();

    // beta is reachable but returned no ModelConfig; gaggle returned nothing.
    expect(hook.current.availableInstallations).toEqual(['alpha']);
    expect(hook.current.modelConfigsFor('alpha')).toHaveLength(2);
    expect(hook.current.modelConfigsFor('beta')).toHaveLength(0);
  });

  it('lists the installations left out because whether they run kagent is unknown', () => {
    const entry = (
      installation: string,
      accessState: string,
      probe: string,
      kagent = false,
      muted = false,
    ) => ({
      installation,
      accessState,
      probe,
      muted,
      components: { kagent },
    });
    mockKagent = {
      installations: ['alpha'],
      isProbing: false,
      entries: [
        entry('alpha', 'healthy', 'answered', true),
        entry('expired', 'session-expired', 'pending'),
        entry('down', 'degraded', 'answered', true),
        entry('broken', 'healthy', 'failed'),
        // Known not to run kagent, still connecting, or switched off: nothing
        // to explain.
        entry('nokagent', 'degraded', 'answered', false),
        entry('slow', 'connecting', 'pending'),
        entry('off', 'degraded', 'pending', false, true),
      ],
    };
    mockUseResources.mockReturnValue(result({ succeeded: { alpha: 1 } }));

    const { result: hook } = renderUseModelConfigs();

    expect(hook.current.inaccessibleInstallations).toEqual([
      'expired',
      'down',
      'broken',
    ]);
  });

  it('does not flag a 404 (kagent not installed) as unreachable', () => {
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: 1 }, notFound: ['grizzly'] }),
    );

    const { result: hook } = renderUseModelConfigs();

    expect(hook.current.unreachableInstallations).toEqual([]);
    expect(hook.current.availableInstallations).toEqual(['alpha']);
  });

  it('surfaces installations that errored and produced no models', () => {
    // gaggle refuses the cluster-wide list and every namespace too.
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: 1 }, failed: ['gaggle'] }),
    );
    mockUseNamespacedModelConfigs.mockReturnValue({
      ...NOTHING_NAMESPACED,
      unreadInstallations: ['gaggle'],
    });

    const { result: hook } = renderUseModelConfigs();

    expect(hook.current.unreachableInstallations).toEqual(['gaggle']);
    expect(hook.current.availableInstallations).toEqual(['alpha']);
  });

  it('offers the models of the namespaces a person with a namespaced RoleBinding reads', () => {
    // alpha refuses the cluster-wide list (403); its namespaces are read one
    // by one and answer two models.
    mockUseResources.mockReturnValue(
      result({ succeeded: { beta: 1 }, failed: ['alpha'] }),
    );
    mockUseNamespacedModelConfigs.mockReturnValue({
      ...NOTHING_NAMESPACED,
      resources: [fakeModelConfig('alpha'), fakeModelConfig('alpha')],
    });

    const { result: hook } = renderUseModelConfigs();

    expect(mockUseNamespacedModelConfigs).toHaveBeenLastCalledWith(['alpha']);
    expect(hook.current.availableInstallations).toEqual(['alpha', 'beta']);
    expect(hook.current.modelConfigsFor('alpha')).toHaveLength(2);
    expect(hook.current.unreachableInstallations).toEqual([]);
  });

  it('does not flag an installation whose namespaces were read empty', () => {
    mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));

    const { result: hook } = renderUseModelConfigs();

    expect(hook.current.unreachableInstallations).toEqual([]);
    expect(hook.current.availableInstallations).toEqual([]);
  });

  it('flags an installation a namespace of which could not be read, models or not', () => {
    // A failed namespace leaves the installation unread, as a failed
    // cluster-wide list would: its other namespaces' models are not offered.
    mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));
    mockUseNamespacedModelConfigs.mockReturnValue({
      ...NOTHING_NAMESPACED,
      resources: [fakeModelConfig('alpha')],
      unreadInstallations: ['alpha'],
    });

    const { result: hook } = renderUseModelConfigs();

    expect(hook.current.unreachableInstallations).toEqual(['alpha']);
    expect(hook.current.availableInstallations).toEqual([]);
  });

  it('keeps an installation pending while its namespaces are read', () => {
    mockUseResources.mockReturnValue(
      result({ succeeded: { beta: 1, gaggle: 1 }, failed: ['alpha'] }),
    );
    mockUseNamespacedModelConfigs.mockReturnValue({
      ...NOTHING_NAMESPACED,
      pendingInstallations: ['alpha'],
    });

    const { result: hook } = renderUseModelConfigs();

    expect(hook.current.isLoading).toBe(true);
    expect(hook.current.pendingInstallations).toEqual(['alpha']);
    expect(hook.current.unreachableInstallations).toEqual([]);
  });

  it('asks no namespace when the cluster-wide read failed for another reason', () => {
    mockUseResources.mockReturnValue(
      result({ succeeded: { alpha: 1 }, notFound: ['beta'] }),
    );

    renderUseModelConfigs();

    expect(mockUseNamespacedModelConfigs).toHaveBeenLastCalledWith([]);
  });

  it('reports loading while probes are still settling', () => {
    mockKagent = { installations: [], isProbing: true };
    mockUseResources.mockReturnValue(result({ isLoading: false }));

    const { result: hook } = renderUseModelConfigs();

    expect(hook.current.isLoading).toBe(true);
  });

  it('reports loading while the inventory has not answered for the home yet', () => {
    mockKagent = { installations: [], isProbing: false, isLoading: true };
    mockUseResources.mockReturnValue(result({ isLoading: false }));

    const { result: hook } = renderUseModelConfigs();

    expect(hook.current.isLoading).toBe(true);
  });

  it('reports hasInstallations from the configured set', () => {
    mockConfigInstallations = [];
    mockKagent = { installations: [], isProbing: false };
    mockUseResources.mockReturnValue(result({}));

    const { result: hook } = renderUseModelConfigs();

    expect(hook.current.hasInstallations).toBe(false);
  });
});

describe('ModelConfigsProvider installation scope', () => {
  beforeEach(() => {
    mockUseResources.mockReset();
    mockUseNamespacedModelConfigs.mockReset();
    mockUseNamespacedModelConfigs.mockReturnValue(NOTHING_NAMESPACED);
    mockConfigInstallations = ['alpha', 'beta', 'gaggle'];
    mockKagent = {
      installations: ['alpha', 'beta', 'gaggle'],
      isProbing: false,
      home: 'alpha',
    };
    mockScope = 'all';
  });

  it('queries the home installation alone until it has answered, then the rest', async () => {
    mockUseResources.mockReturnValue(result({ succeeded: { alpha: 1 } }));

    const { result: hook } = renderUseModelConfigs();

    expect(mockUseResources.mock.calls[0][0]).toEqual(['alpha']);
    await waitFor(() =>
      expect(mockUseResources.mock.calls.at(-1)?.[0]).toEqual([
        'alpha',
        'beta',
        'gaggle',
      ]),
    );
    expect(hook.current.installations).toEqual(['alpha', 'beta', 'gaggle']);
    expect(hook.current.pendingInstallations).toEqual(['beta', 'gaggle']);
    expect(hook.current.home).toBe('alpha');
  });

  it('asks the rest only once the home’s namespaces have answered', async () => {
    mockUseResources.mockReturnValue(result({ failed: ['alpha'] }));
    mockUseNamespacedModelConfigs.mockReturnValue({
      ...NOTHING_NAMESPACED,
      pendingInstallations: ['alpha'],
    });

    const { rerender } = renderUseModelConfigs();
    rerender();

    expect(mockUseResources.mock.calls.at(-1)?.[0]).toEqual(['alpha']);

    mockUseNamespacedModelConfigs.mockReturnValue({
      ...NOTHING_NAMESPACED,
      resources: [fakeModelConfig('alpha')],
    });
    rerender();

    await waitFor(() =>
      expect(mockUseResources.mock.calls.at(-1)?.[0]).toEqual([
        'alpha',
        'beta',
        'gaggle',
      ]),
    );
  });

  it('narrows the read to a pinned installation', () => {
    mockScope = 'gaggle';
    mockUseResources.mockReturnValue(result({ succeeded: { gaggle: 2 } }));

    const { result: hook } = renderUseModelConfigs();

    expect(mockUseResources.mock.calls[0][0]).toEqual(['gaggle']);
    expect(hook.current.scope).toBe('gaggle');
    expect(hook.current.installations).toEqual(['gaggle']);
    expect(hook.current.availableInstallations).toEqual(['gaggle']);
    expect(hook.current.pendingInstallations).toEqual([]);
  });
});
