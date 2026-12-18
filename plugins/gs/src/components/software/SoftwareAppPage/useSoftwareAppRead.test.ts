import { renderHook } from '@testing-library/react';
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
const mockUseMimirWorkloads = jest.fn((_options: unknown) => ({
  workloads: [],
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
});
