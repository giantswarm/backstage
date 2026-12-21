import { renderHook } from '@testing-library/react';
import { HelmRelease } from '@giantswarm/backstage-plugin-kubernetes-react';
import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import { viewOfResource } from './softwareAppView';
import { useSoftwareAppWorkloads } from './useSoftwareAppWorkloads';

let mockHelmReleaseErrors: unknown[];
let mockHelmReleases: HelmRelease[];
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => {
  const actual = jest.requireActual(
    '@giantswarm/backstage-plugin-kubernetes-react',
  );
  return {
    ...actual,
    useResources: (
      installations: string[],
      ResourceClass: { kind: string },
    ) => ({
      resources:
        installations.length > 0 && ResourceClass.kind === 'HelmRelease'
          ? mockHelmReleases
          : [],
      errors:
        installations.length > 0 && ResourceClass.kind === 'HelmRelease'
          ? mockHelmReleaseErrors
          : [],
      isLoading: false,
      retry: () => {},
    }),
  };
});
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  useMimirQuery: () => ({ data: undefined, isLoading: false, error: null }),
}));
let mockWorkloads: MimirWorkload[];
jest.mock('../hooks/useMimirWorkloads', () => ({
  useMimirWorkloads: () => ({
    workloads: mockWorkloads,
    isLoading: false,
    errors: [],
  }),
}));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({}),
}));

const helmRelease = (name: string) =>
  new HelmRelease(
    {
      apiVersion: 'helm.toolkit.fluxcd.io/v2',
      kind: 'HelmRelease',
      metadata: { name, namespace: 'shop' },
      spec: { targetNamespace: 'shop', releaseName: name },
    } as any,
    'meadow',
  );

const checkout = helmRelease('checkout');
const view = viewOfResource(checkout);

const workload = (name: string): MimirWorkload => ({
  installationName: 'meadow',
  kind: 'deployment',
  name,
  namespace: 'shop',
  clusterName: view.data.clusterName!,
  desiredReplicas: 1,
  readyReplicas: 1,
  createdTimestamp: undefined,
  kubeLabels: {},
  rawMetrics: [],
});

const names = () =>
  renderHook(() => useSoftwareAppWorkloads(view)).result.current;

describe('useSoftwareAppWorkloads', () => {
  beforeEach(() => {
    mockWorkloads = [workload('checkout'), workload('checkout-worker')];
    mockHelmReleases = [checkout];
    mockHelmReleaseErrors = [];
  });

  it('leaves a sibling’s workload to its release, as the Apps list does', () => {
    mockHelmReleases = [checkout, helmRelease('checkout-worker')];
    const result = names();
    expect(result.workloads.map(w => w.name)).toEqual(['checkout']);
    expect(result.releasesErrors).toEqual([]);
  });

  it('takes workloads named `<release>-…` where it knows every release', () => {
    expect(names().workloads.map(w => w.name)).toEqual([
      'checkout',
      'checkout-worker',
    ]);
  });

  it('takes only workloads named exactly after it, and says why, where the HelmReleases cannot be listed (403)', () => {
    const forbidden = new Error(
      'helmreleases.helm.toolkit.fluxcd.io is forbidden: User "jane" cannot list resource "helmreleases"',
    );
    forbidden.name = 'ForbiddenError';
    mockHelmReleases = [];
    mockHelmReleaseErrors = [
      { cluster: 'meadow', error: forbidden, retry: () => {} },
    ];
    const result = names();
    expect(result.workloads.map(w => w.name)).toEqual(['checkout']);
    expect(result.releasesErrors.map(e => e.message)).toEqual([
      `HelmReleases: ${forbidden.message}`,
    ]);
  });

  it('takes the environment not serving the HelmRelease API (404) as having none', () => {
    const notFound = new Error(
      'the server could not find the requested resource',
    );
    notFound.name = 'NotFoundError';
    mockHelmReleaseErrors = [
      { cluster: 'meadow', error: notFound, retry: () => {} },
    ];
    expect(names().releasesErrors).toEqual([]);
  });
});
