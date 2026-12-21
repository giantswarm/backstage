import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import {
  App,
  HelmRelease,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import type { MimirWorkload } from '../../hooks/useMimirWorkloads';
import { viewOfResource, viewOfWorkload } from '../softwareAppView';
import { CurrentSoftwareAppProvider } from '../useCurrentSoftwareApp';
import { SoftwareAppOverview } from './SoftwareAppOverview';

type Usage = {
  cpuUsage?: number;
  cpuRequests?: number;
  cpuLimits?: number;
  memoryUsage?: number;
  memoryRequests?: number;
  memoryLimits?: number;
  isLoading: boolean;
  error: Error | null;
};

let mockUsage: Usage;
let mockDiagnosticsError: Error | null;
let mockWaitingReasons: { pod: string; container: string; reason: string }[];
let mockWorkloadsError: Error | null;
let mockByName: boolean;
let mockReleasesErrors: Error[];
let mockSource: { resource: unknown; isLoading: boolean; error: Error | null };

jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useMimirAvailable: () => true,
}));
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  useResource: () => mockSource,
}));
jest.mock('@giantswarm/backstage-plugin-flux-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-flux-react'),
  FluxBlockedByCard: () => null,
  isManagedByFlux: () => false,
}));
jest.mock('../../hooks', () => ({
  ...jest.requireActual('../../hooks'),
  useHelmChartNameForDeployment: () => ({
    chartName: undefined,
    isLoading: false,
    errorMessage: mockSource.error ? mockSource.error.message : undefined,
  }),
  useFriendlyItemsConfiguration: () => undefined,
}));
// The routes line has tests of its own: here it marks where it goes, and
// whether the panel asked for it.
let mockRoutesFact: { label: string; value: string } | undefined;
const mockRoutesFactEnabled = jest.fn();
jest.mock('../SoftwareAppRoutes/useRoutesSummaryFact', () => ({
  useRoutesSummaryFact: (enabled: boolean) => {
    mockRoutesFactEnabled(enabled);
    return mockRoutesFact;
  },
}));
jest.mock('../useSoftwareAppWorkloads', () => ({
  useSoftwareAppWorkloads: (view: { workload?: MimirWorkload }) => ({
    workloads: view.workload ? [view.workload] : [],
    pods: { named: 'pods' },
    byName: mockByName,
    releasesErrors: mockReleasesErrors,
    isLoading: false,
    error: mockWorkloadsError,
  }),
}));
jest.mock('../../hooks/useMimirWorkloadDiagnostics', () => ({
  useMimirWorkloadDiagnostics: () => ({
    waitingReasons: mockWaitingReasons,
    terminatedReasons: [],
    restarts: [],
    podPhases: [],
    conditions: [],
    isLoading: false,
    error: mockDiagnosticsError,
  }),
}));
jest.mock('../../hooks/useMimirResourceUsage', () => ({
  useMimirResourceUsage: () => mockUsage,
}));

const MI = 1024 ** 2;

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

const certManager = new HelmRelease(
  {
    apiVersion: 'helm.toolkit.fluxcd.io/v2',
    kind: 'HelmRelease',
    metadata: { name: 'cert-manager', namespace: 'cert-manager' },
    spec: {
      targetNamespace: 'cert-manager',
      releaseName: 'cert-manager',
      chartRef: { kind: 'OCIRepository', name: 'cert-manager' },
    },
    status: {
      conditions: [{ type: 'Ready', status: 'True', reason: 'Succeeded' }],
    },
  } as any,
  'meadow',
);

function renderOverview(view: ReturnType<typeof viewOfWorkload>) {
  return renderInTestApp(
    <QueryClientProvider client={new QueryClient()}>
      <CurrentSoftwareAppProvider
        value={{
          address: {
            installationName: 'meadow',
            kind: 'deployment',
            cluster: 'thyme-juniper',
            namespace: 'shop',
            name: 'checkout',
          },
          view,
        }}
      >
        <SoftwareAppOverview />
      </CurrentSoftwareAppProvider>
    </QueryClientProvider>,
  );
}

describe('SoftwareAppOverview', () => {
  beforeEach(() => {
    mockRoutesFact = undefined;
    mockUsage = {
      cpuUsage: 0.15,
      cpuRequests: 0.1,
      cpuLimits: 0.2,
      memoryUsage: 60 * MI,
      memoryRequests: 128 * MI,
      memoryLimits: undefined,
      isLoading: false,
      error: null,
    };
    mockDiagnosticsError = null;
    mockWaitingReasons = [];
    mockWorkloadsError = null;
    mockByName = false;
    mockReleasesErrors = [];
    mockSource = { resource: undefined, isLoading: false, error: null };
  });

  it('shows CPU and memory as meters against their requests', async () => {
    await renderOverview(viewOfWorkload(checkout));
    expect(screen.getByRole('meter', { name: 'CPU' })).toHaveAttribute(
      'aria-valuetext',
      '150m of 100m requested (150%) · limit 200m',
    );
    expect(screen.getByRole('meter', { name: 'Memory' })).toHaveAttribute(
      'aria-valuetext',
      '60.0 MiB of 128.0 MiB requested (47%)',
    );
  });

  it('has no note that a workload alone is known from metrics only', async () => {
    await renderOverview(viewOfWorkload(checkout));
    expect(
      screen.queryByText(/Known from metrics only/),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says metrics that could not be read in their panels, with the reason to copy, and a dash for their values', async () => {
    const error = new Error('Mimir answered 503');
    mockUsage = { isLoading: false, error };
    mockDiagnosticsError = error;
    await renderOverview(viewOfWorkload(checkout));
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(2);
    for (const alert of alerts) {
      expect(alert).toHaveTextContent('Could not read the metrics of meadow');
      expect(alert).toHaveTextContent('Mimir answered 503');
      expect(
        within(alert).getByRole('button', { name: 'Copy error' }),
      ).toBeInTheDocument();
    }
    expect(screen.queryByRole('meter')).not.toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('says a chart source that could not be read, with a dash for the chart and its auto-upgrade', async () => {
    mockSource = {
      resource: undefined,
      isLoading: false,
      error: new Error('ocirepositories "cert-manager" not found'),
    };
    await renderOverview(viewOfResource(certManager));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'Could not read OCIRepository cert-manager in meadow',
    );
    expect(alert).toHaveTextContent('ocirepositories "cert-manager" not found');
    expect(screen.queryByText('n/a')).not.toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('gives a failed condition its message to copy', async () => {
    const failed = new HelmRelease(
      {
        apiVersion: 'helm.toolkit.fluxcd.io/v2',
        kind: 'HelmRelease',
        metadata: { name: 'podinfo', namespace: 'podinfo' },
        spec: { chart: { spec: { chart: 'podinfo' } } },
        status: {
          conditions: [
            {
              type: 'Ready',
              status: 'False',
              reason: 'UpgradeFailed',
              message:
                'Helm upgrade failed for release podinfo/podinfo with chart podinfo@6.7.1: context deadline exceeded',
            },
          ],
        },
      } as any,
      'meadow',
    );
    await renderOverview(viewOfResource(failed));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('context deadline exceeded');
    expect(
      within(alert).getByRole('button', { name: 'Copy error' }),
    ).toBeInTheDocument();
  });

  it('gives a failed App release its reason to copy', async () => {
    const failed = new App(
      {
        apiVersion: 'application.giantswarm.io/v1alpha1',
        kind: 'App',
        metadata: { name: 'kyverno', namespace: 'giantswarm' },
        spec: {
          name: 'kyverno',
          namespace: 'kyverno',
          version: '3.2.0',
          catalog: 'giantswarm',
          kubeConfig: { inCluster: true },
        },
        status: {
          release: {
            status: 'failed',
            reason: 'Helm install failed: timed out waiting for the condition',
          },
        },
      } as any,
      'meadow',
    );
    await renderOverview(viewOfResource(failed));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('timed out waiting for the condition');
    expect(
      within(alert).getByRole('button', { name: 'Copy error' }),
    ).toBeInTheDocument();
  });

  it('gives failing containers, with their pods, to copy', async () => {
    mockWaitingReasons = [
      {
        pod: 'checkout-7d9f8b6c4-x7k2p',
        container: 'checkout',
        reason: 'CrashLoopBackOff',
      },
    ];
    await renderOverview(viewOfWorkload(checkout));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'checkout-7d9f8b6c4-x7k2p checkout: CrashLoopBackOff',
    );
    expect(
      within(alert).getByRole('button', { name: 'Copy error' }),
    ).toBeInTheDocument();
  });

  const helmRelease = (conditions: object[]) =>
    new HelmRelease(
      {
        apiVersion: 'helm.toolkit.fluxcd.io/v2',
        kind: 'HelmRelease',
        metadata: { name: 'loki', namespace: 'logging' },
        spec: { releaseName: 'loki', targetNamespace: 'logging' },
        status: { conditions },
      } as any,
      'meadow',
    );

  it('shows a stalled HelmRelease as failing, its message once, to copy', async () => {
    const message = "HelmChart 'logging/logging-loki' is not ready";
    await renderOverview(
      viewOfResource(
        helmRelease([
          {
            type: 'Stalled',
            status: 'True',
            reason: 'ArtifactFailed',
            message,
          },
          { type: 'Ready', status: 'False', reason: 'ArtifactFailed', message },
        ]),
      ),
    );
    expect(screen.getByText('Failed')).toBeInTheDocument();
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent(message);
    expect(
      within(alerts[0]).getByRole('button', { name: 'Copy error' }),
    ).toBeInTheDocument();
  });

  it('shows a remediated HelmRelease as failing, with the rollback and the upgrade error to copy', async () => {
    await renderOverview(
      viewOfResource(
        helmRelease([
          {
            type: 'Released',
            status: 'False',
            reason: 'UpgradeFailed',
            message: 'Helm upgrade failed: timed out',
          },
          {
            type: 'Remediated',
            status: 'True',
            reason: 'RollbackSucceeded',
            message: 'Helm rollback succeeded',
          },
        ]),
      ),
    );
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(
      screen.getAllByRole('alert').map(alert => alert.textContent),
    ).toEqual([
      expect.stringContaining('Helm upgrade failed: timed out'),
      expect.stringContaining('Helm rollback succeeded'),
    ]);
  });

  it('says in Technical details where a release’s workloads were told by name', async () => {
    mockByName = true;
    await renderOverview(
      viewOfResource(
        helmRelease([{ type: 'Ready', status: 'True', reason: 'Succeeded' }]),
      ),
    );
    await userEvent.click(
      screen.getByRole('button', { name: /Technical details/ }),
    );
    expect(screen.getByText(/Told by name/)).toBeInTheDocument();
  });

  it('warns that its workloads may be incomplete where the other apps could not be listed', async () => {
    mockReleasesErrors = [
      new Error(
        'HelmReleases: helmreleases.helm.toolkit.fluxcd.io is forbidden: User "jane" cannot list resource "helmreleases" in API group "helm.toolkit.fluxcd.io" at the cluster scope',
      ),
    ];
    await renderOverview(
      viewOfResource(
        helmRelease([{ type: 'Ready', status: 'True', reason: 'Succeeded' }]),
      ),
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/Could not read the other apps of meadow/);
    expect(alert).toHaveTextContent(/may be incomplete/);
    expect(alert).toHaveTextContent(/cannot list resource "helmreleases"/);
    expect(
      screen.getByRole('button', { name: 'Copy error' }),
    ).toBeInTheDocument();
  });
});

describe('SoftwareAppOverview routes line', () => {
  it('asks for the routes line where the environment has Mimir, and shows it in Status', async () => {
    mockRoutesFact = { label: 'Routes', value: '4 hostnames' };
    await renderOverview(viewOfWorkload(checkout));
    expect(mockRoutesFactEnabled).toHaveBeenCalledWith(true);
    const status = screen.getByRole('region', { name: 'Status' });
    expect(within(status).getByText('Routes')).toBeInTheDocument();
    expect(within(status).getByText('4 hostnames')).toBeInTheDocument();
  });
});
