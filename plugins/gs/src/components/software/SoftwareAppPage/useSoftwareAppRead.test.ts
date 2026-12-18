import { renderHook } from '@testing-library/react';
import type { MimirWorkload } from '../../hooks/useMimirWorkloads';
import type { ReleaseRef } from '../workloadAttribution';
import { APP_REFRESH_MS, useSoftwareAppRead } from './useSoftwareAppRead';

let mockApp: Record<string, unknown>;
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => {
  const actual = jest.requireActual(
    '@giantswarm/backstage-plugin-kubernetes-react',
  );
  return {
    ...actual,
    useResource: (_installation: string, ResourceClass: { kind: string }) =>
      ResourceClass.kind === 'App'
        ? mockApp
        : {
            resource: undefined,
            error: null,
            isLoading: false,
            incompatibilities: [],
            discoveryErrors: [],
          },
  };
});
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  useMimirAvailable: () => true,
}));
let mockReleases: { releases: ReleaseRef[]; isLoading: boolean };
jest.mock('../useInstallationReleases', () => ({
  useInstallationReleases: () => ({ ...mockReleases, failed: false }),
}));
let mockWorkloads: MimirWorkload[] = [];
const mockUseMimirWorkloads = jest.fn((_options: unknown) => ({
  workloads: mockWorkloads,
  isLoading: false,
  errors: [],
}));
jest.mock('../../hooks/useMimirWorkloads', () => ({
  useMimirWorkloads: (options: unknown) => mockUseMimirWorkloads(options),
}));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({}),
}));

const address = {
  installationName: 'meadow',
  kind: 'app' as const,
  namespace: 'giantswarm',
  name: 'kyverno',
};

const settled = {
  resource: undefined,
  error: null,
  isLoading: false,
  incompatibilities: [],
  discoveryErrors: [],
};

describe('useSoftwareAppRead', () => {
  beforeEach(() => {
    mockReleases = { releases: [], isLoading: false };
    mockWorkloads = [];
  });

  it('says an App the environment does not have is not found', () => {
    mockApp = settled;
    const { result } = renderHook(() => useSoftwareAppRead(address));
    expect(result.current).toEqual({ state: 'not-found' });
  });

  it('says the API versions, not "not found", where none of them is read', () => {
    mockApp = {
      ...settled,
      incompatibilities: [
        {
          resourceClass: 'App',
          cluster: 'meadow',
          clientVersions: ['application.giantswarm.io/v1alpha1'],
          serverVersions: ['application.giantswarm.io/v1alpha2'],
        },
      ],
    };
    const { result } = renderHook(() => useSoftwareAppRead(address));
    expect(result.current).toEqual({
      state: 'unsupported',
      clientVersions: ['application.giantswarm.io/v1alpha1'],
      serverVersions: ['application.giantswarm.io/v1alpha2'],
    });
  });

  it('fails where the API versions could not be discovered', () => {
    const error = new Error('discovery timed out');
    mockApp = {
      ...settled,
      discoveryErrors: [{ cluster: 'meadow', error, retry: () => {} }],
    };
    const { result } = renderHook(() => useSoftwareAppRead(address));
    expect(result.current).toEqual({ state: 'failed', error });
  });

  it('is not found where the environment does not serve the API group', () => {
    const error = Object.assign(new Error('not found'), {
      name: 'NotFoundError',
    });
    mockApp = {
      ...settled,
      discoveryErrors: [{ cluster: 'meadow', error, retry: () => {} }],
    };
    const { result } = renderHook(() => useSoftwareAppRead(address));
    expect(result.current).toEqual({ state: 'not-found' });
  });

  it('reads a workload alone again as often as an App, from its cluster', () => {
    mockApp = settled;
    renderHook(() =>
      useSoftwareAppRead({
        installationName: 'meadow',
        kind: 'deployment',
        cluster: 'thyme-juniper',
        namespace: 'shop',
        name: 'checkout',
      }),
    );
    expect(mockUseMimirWorkloads).toHaveBeenCalledWith({
      clustersByInstallation: { meadow: ['thyme-juniper'] },
      refetchInterval: APP_REFRESH_MS,
    });
  });

  describe('a workload alone', () => {
    const workloadAddress = {
      installationName: 'meadow',
      kind: 'deployment' as const,
      cluster: 'thyme-juniper',
      namespace: 'shop',
      name: 'checkout',
    };
    const checkout: MimirWorkload = {
      installationName: 'meadow',
      kind: 'deployment',
      name: 'checkout',
      namespace: 'shop',
      clusterName: 'thyme-juniper',
      desiredReplicas: 2,
      readyReplicas: 2,
      createdTimestamp: undefined,
      kubeLabels: {},
      rawMetrics: [],
    };
    const checkoutRelease: ReleaseRef = {
      key: 'meadow/helmrelease/org-shop/checkout',
      installationName: 'meadow',
      kind: 'HelmRelease',
      name: 'checkout',
      namespace: 'org-shop',
      clusterName: 'thyme-juniper',
      workloadNamespace: 'shop',
      releaseName: 'checkout',
    };

    beforeEach(() => {
      mockApp = settled;
      mockWorkloads = [checkout];
    });

    it('is read where no App or HelmRelease installs it', () => {
      const { result } = renderHook(() => useSoftwareAppRead(workloadAddress));
      expect(result.current).toEqual({
        state: 'read',
        workload: checkout,
        refreshError: null,
      });
    });

    it('is not found where an App or a HelmRelease now installs it, by the Apps list’s rule', () => {
      mockReleases = { releases: [checkoutRelease], isLoading: false };
      const { result } = renderHook(() => useSoftwareAppRead(workloadAddress));
      expect(result.current).toEqual({ state: 'not-found' });
    });

    it('waits for the Apps and HelmReleases before it shows the workload', () => {
      mockReleases = { releases: [], isLoading: true };
      const { result } = renderHook(() => useSoftwareAppRead(workloadAddress));
      expect(result.current).toEqual({ state: 'loading' });
    });
  });
});
