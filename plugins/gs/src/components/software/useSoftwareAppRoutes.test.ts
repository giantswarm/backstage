import { renderHook } from '@testing-library/react';
import type { HttpRouteHostname } from '../hooks/useMimirHttpRouteHostnames';
import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import { viewOfWorkload } from './softwareAppView';
import { useSoftwareAppRoutes } from './useSoftwareAppRoutes';

const hostname = (name: string, route: string): HttpRouteHostname => ({
  hostname: `${name}.example.com`,
  labels: { namespace: 'shop', name: route },
});

const mockHostnames = {
  hostnames: [hostname('pay', 'checkout-web'), hostname('hooks', 'worker')],
  isLoading: false,
  error: null,
  hasRead: true,
  certificatesLoading: false,
  certificatesError: null,
  certificatesRead: true,
};
jest.mock('../hooks/useMimirHttpRouteHostnames', () => ({
  useMimirHttpRouteHostnames: () => mockHostnames,
}));

let mockBackends: { data: unknown; isLoading: boolean; error: Error | null };
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useMimirQuery: () => mockBackends,
}));

function workload(name: string): MimirWorkload {
  return {
    installationName: 'meadow',
    kind: 'deployment',
    name,
    namespace: 'shop',
    clusterName: 'thyme-juniper',
    desiredReplicas: 1,
    readyReplicas: 1,
    createdTimestamp: undefined,
    kubeLabels: {},
    rawMetrics: [],
  };
}

let mockWorkloads: {
  workloads: MimirWorkload[];
  isLoading: boolean;
  errors: Error[];
};
jest.mock('../hooks/useMimirWorkloads', () => ({
  ...jest.requireActual('../hooks/useMimirWorkloads'),
  useMimirWorkloads: () => mockWorkloads,
}));

let mockReleases: { releases: []; isLoading: boolean; errors: Error[] };
jest.mock('./useInstallationReleases', () => ({
  useInstallationReleases: () => mockReleases,
}));

const backendSeries = {
  status: 'success',
  data: {
    resultType: 'vector',
    result: [
      {
        metric: {
          namespace: 'shop',
          name: 'checkout-web',
          backend0_kind: 'Service',
          backend0_name: 'checkout',
        },
        value: [0, '1'],
      },
      {
        metric: {
          namespace: 'shop',
          name: 'worker',
          backend0_kind: 'Service',
          backend0_name: 'checkout-worker',
        },
        value: [0, '1'],
      },
    ],
  },
};

const checkout = viewOfWorkload(workload('checkout'));

describe('useSoftwareAppRoutes', () => {
  beforeEach(() => {
    mockBackends = { data: backendSeries, isLoading: false, error: null };
    mockWorkloads = {
      workloads: [workload('checkout'), workload('checkout-worker')],
      isLoading: false,
      errors: [],
    };
    mockReleases = { releases: [], isLoading: false, errors: [] };
  });

  it('keeps the routes to the app’s Services', () => {
    const { result } = renderHook(() => useSoftwareAppRoutes(checkout));
    expect(result.current.matching).toBe('backends');
    expect(result.current.hostnames.map(h => h.hostname)).toEqual([
      'pay.example.com',
    ]);
  });

  it('is pending, not the namespace rule, while the backends are read', () => {
    mockBackends = { data: undefined, isLoading: true, error: null };
    const { result } = renderHook(() => useSoftwareAppRoutes(checkout));
    expect(result.current.matching).toBe('pending');
    expect(result.current.isLoading).toBe(true);
  });

  it('is pending while the workloads that tell the Services apart are read', () => {
    mockWorkloads = { workloads: [], isLoading: true, errors: [] };
    const { result } = renderHook(() => useSoftwareAppRoutes(checkout));
    expect(result.current.matching).toBe('pending');
  });

  it('falls back to every route of the namespace where the workloads could not be read', () => {
    mockWorkloads = {
      workloads: [],
      isLoading: false,
      errors: [new Error('query timed out')],
    };
    const { result } = renderHook(() => useSoftwareAppRoutes(checkout));
    expect(result.current.matching).toBe('namespace');
    expect(result.current.workloadsErrors).toHaveLength(1);
    expect(result.current.hostnames).toHaveLength(2);
  });

  it('falls back to every route of the namespace where the other apps could not be listed (403)', () => {
    mockReleases = {
      releases: [],
      isLoading: false,
      errors: [new Error('HelmReleases: 403 Forbidden')],
    };
    const { result } = renderHook(() => useSoftwareAppRoutes(checkout));
    expect(result.current.matching).toBe('namespace');
    expect(result.current.releasesErrors[0].message).toBe(
      'HelmReleases: 403 Forbidden',
    );
    expect(result.current.hostnames).toHaveLength(2);
  });

  it('names no workloads or releases errors where the cluster exports no backends', () => {
    mockBackends = {
      data: { status: 'success', data: { resultType: 'vector', result: [] } },
      isLoading: false,
      error: null,
    };
    mockReleases = {
      releases: [],
      isLoading: false,
      errors: [new Error('HelmReleases: 403 Forbidden')],
    };
    const { result } = renderHook(() => useSoftwareAppRoutes(checkout));
    expect(result.current.matching).toBe('namespace');
    expect(result.current.releasesErrors).toEqual([]);
  });
});
