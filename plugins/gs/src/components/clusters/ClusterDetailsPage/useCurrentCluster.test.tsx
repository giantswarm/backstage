import { render, screen } from '@testing-library/react';
import { Cluster } from '@giantswarm/backstage-plugin-kubernetes-react';
import { useClusterPageTarget } from '@giantswarm/backstage-plugin-gs-react';
import type { ClusterReadState } from './useClusterFromUrl';
import { AsyncClusterProvider, ClusterProvider } from './useCurrentCluster';

let mockState: ClusterReadState;

jest.mock('./useClusterFromUrl', () => ({
  ...jest.requireActual('./useClusterFromUrl'),
  useClusterFromUrl: () => mockState,
  useCluster: () => mockState,
}));

const cluster = new Cluster(
  {
    apiVersion: 'cluster.x-k8s.io/v1beta2',
    kind: 'Cluster',
    metadata: {
      name: 'alder-birch',
      namespace: 'org-fern',
      labels: {
        'helm.toolkit.fluxcd.io/name': 'alder-birch',
        'helm.toolkit.fluxcd.io/namespace': 'org-fern',
      },
    },
    spec: {},
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any,
  'meadow',
);

/** An action of another plugin, as cluster-manager's read the cluster. */
function Action() {
  return <output>{JSON.stringify(useClusterPageTarget() ?? null)}</output>;
}

const providers = [
  ['the classic page', AsyncClusterProvider],
  [
    "the Platform section's page",
    ({ children }: { children: React.ReactNode }) => (
      <ClusterProvider
        address={{
          installationName: 'meadow',
          namespace: 'org-fern',
          name: 'alder-birch',
        }}
      >
        {children}
      </ClusterProvider>
    ),
  ],
] as const;

describe.each(providers)('the cluster provider of %s', (_, Provider) => {
  beforeEach(() => {
    mockState = {
      installationName: 'meadow',
      cluster,
      isDeleting: true,
      loading: false,
      notFound: false,
      error: null,
      refreshError: null,
    };
  });

  it('gives the actions of other plugins the cluster it reads', () => {
    render(
      <Provider>
        <Action />
      </Provider>,
    );

    expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual({
      installationName: 'meadow',
      name: 'alder-birch',
      namespace: 'org-fern',
      organization: 'fern',
      isManagementCluster: false,
      isDeleting: true,
      helmRelease: { name: 'alder-birch', namespace: 'org-fern' },
    });
  });

  it('gives them no cluster while it loads', () => {
    mockState = { ...mockState, cluster: undefined, loading: true };
    render(
      <Provider>
        <Action />
      </Provider>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('null');
  });
});

it('throws for an action outside a cluster page', () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(() => render(<Action />)).toThrow(
    /useClusterPageTarget is used outside a cluster page/,
  );
});
