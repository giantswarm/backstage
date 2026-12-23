import { Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import {
  App,
  HelmRelease,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { PageHeaderActionsProvider } from '@giantswarm/backstage-plugin-ui-react';
import type { MimirWorkload } from '../../hooks/useMimirWorkloads';
import { type SoftwareLinks, SoftwareLinksProvider } from '../SoftwareLinks';
import type { SoftwareAppRead } from './useSoftwareAppRead';
import { SoftwareAppRoute } from './SoftwareAppPage';

let mockInstallations: {
  clusters: string[];
  isLoading: boolean;
  error: Error | null;
};
let mockDisabled: string[];
let mockRead: SoftwareAppRead;
const mockReread = jest.fn();
let mockMimirAvailable: boolean | undefined;

jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  useClustersInfo: () => ({ ...mockInstallations, retry: jest.fn() }),
}));
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useMimirAvailable: () => mockMimirAvailable,
}));
jest.mock('../../hooks/useDisabledInstallations', () => ({
  useDisabledInstallations: () => ({
    disabledInstallations: mockDisabled,
    isLoading: false,
  }),
}));
jest.mock('./useSoftwareAppRead', () => ({
  ...jest.requireActual('./useSoftwareAppRead'),
  useSoftwareAppRead: () => mockRead,
  useRereadSoftwareApp: () => mockReread,
}));
// A workload alone is its own workload; an App's or a HelmRelease's are
// not reported here.
jest.mock('../useSoftwareAppWorkloads', () => ({
  useSoftwareAppWorkloads: (view: { workload?: unknown }) => ({
    workloads: view.workload ? [view.workload] : [],
    pods: undefined,
    byName: false,
    releasesErrors: [],
    isLoading: false,
    error: null,
  }),
}));
// The Overview's panels and the facts have tests and fixtures of their own;
// here they only mark where they render.
jest.mock('../SoftwareAppOverview', () => ({
  SoftwareAppOverview: () => <p>Overview panels</p>,
}));
jest.mock('../SoftwareAppRoutes', () => ({
  SoftwareAppRoutes: () => <p>Routes table</p>,
}));
jest.mock('./SoftwareAppFacts', () => ({
  SoftwareAppFacts: () => <p>App facts</p>,
}));
jest.mock('@giantswarm/backstage-plugin-agent-platform-react', () => ({
  AgentPromptButton: ({
    items,
    troubleshoot,
  }: {
    items: { message: string; title?: string }[];
    troubleshoot?: boolean;
  }) => (
    <button type="button" data-message={items[0].message}>
      {troubleshoot ? 'Troubleshoot with AI' : 'Inspect with AI'}
    </button>
  ),
}));

const LINKS: SoftwareLinks = {
  software: '/software',
  apps: '/software/apps',
  app: address =>
    'cluster' in address
      ? `/software/apps/${address.installationName}/${address.kind}/${address.cluster}/${address.namespace}/${address.name}`
      : `/software/apps/${address.installationName}/${address.kind}/${address.namespace}/${address.name}`,
  cluster: ({ installationName, namespace, name }) =>
    `/platform/clusters/${installationName}/${namespace}/${name}`,
};

const kyverno = new App(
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
    status: { version: '3.2.0', release: { status: 'deployed' } },
  } as any,
  'meadow',
);

const podinfo = new HelmRelease(
  {
    apiVersion: 'helm.toolkit.fluxcd.io/v2',
    kind: 'HelmRelease',
    metadata: {
      name: 'thyme-juniper-podinfo',
      namespace: 'org-bramble-heather',
    },
    spec: {
      targetNamespace: 'podinfo',
      kubeConfig: { secretRef: { name: 'thyme-juniper-kubeconfig' } },
      chartRef: { kind: 'OCIRepository', name: 'podinfo' },
    },
    status: {
      conditions: [{ type: 'Ready', status: 'False', reason: 'UpgradeFailed' }],
    },
  } as any,
  'meadow',
);

const paymentsApi: MimirWorkload = {
  installationName: 'meadow',
  kind: 'deployment',
  name: 'payments-api',
  namespace: 'payments',
  clusterName: 'thyme-juniper',
  desiredReplicas: 2,
  readyReplicas: 2,
  createdTimestamp: undefined,
  kubeLabels: {},
  rawMetrics: [],
};

function Path() {
  const { pathname } = useLocation();
  return <output aria-label="Path">{pathname}</output>;
}

function renderPage(path: string) {
  return renderInTestApp(
    <QueryClientProvider client={new QueryClient()}>
      <PageHeaderActionsProvider>
        <SoftwareLinksProvider links={LINKS}>
          <Routes>
            <Route
              path="/software/apps/:installationName/:kind/*"
              element={<SoftwareAppRoute />}
            />
            <Route path="/software/apps" element={<p>The apps list</p>} />
          </Routes>
          <Path />
        </SoftwareLinksProvider>
      </PageHeaderActionsProvider>
    </QueryClientProvider>,
    { initialRouteEntries: [path] },
  );
}

describe('SoftwareAppPage', () => {
  beforeEach(() => {
    mockInstallations = { clusters: ['meadow'], isLoading: false, error: null };
    mockDisabled = [];
    mockRead = { state: 'read', resource: kyverno, refreshError: null };
    mockMimirAvailable = true;
    jest.clearAllMocks();
  });

  it('shows an App with its state, what it is, the facts beside Overview and the way back', async () => {
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno');
    expect(
      screen.getByRole('heading', { level: 1, name: 'kyverno' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Successful')).toBeInTheDocument();
    expect(
      screen.getByText(
        'App from giantswarm-catalog, on the management cluster of meadow.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Overview panels')).toBeInTheDocument();
    expect(screen.getByText('App facts')).toBeInTheDocument();
    const breadcrumbs = screen.getByRole('navigation', { name: /breadcrumb/i });
    expect(
      within(breadcrumbs).getByRole('link', { name: 'Apps' }),
    ).toHaveAttribute('href', '/software/apps');
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeInTheDocument();
  });

  it('asks an agent to inspect the app, naming it and where it runs', async () => {
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno');
    const button = screen.getByRole('button', { name: 'Inspect with AI' });
    expect(button.dataset.message).toContain(
      "an App resource named 'kyverno' in namespace 'giantswarm' on the management cluster of installation 'meadow'",
    );
    expect(button.dataset.message).toContain(
      "installs to namespace 'kyverno' on the management cluster 'meadow'",
    );
  });

  it('offers to troubleshoot a failed HelmRelease, and its manifest in the menu', async () => {
    mockRead = { state: 'read', resource: podinfo, refreshError: null };
    await renderPage(
      '/software/apps/meadow/helmrelease/org-bramble-heather/thyme-juniper-podinfo',
    );
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Troubleshoot with AI' }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: /more actions/i }),
    );
    await userEvent.click(
      screen.getByRole('menuitem', { name: 'View manifest' }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'HelmRelease manifest' }),
    ).toBeInTheDocument();
  });

  it('shows a workload alone, with no manifest', async () => {
    mockRead = { state: 'read', workload: paymentsApi, refreshError: null };
    await renderPage(
      '/software/apps/meadow/deployment/thyme-juniper/payments/payments-api',
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'payments-api' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Deployment on workload cluster thyme-juniper in meadow, known from metrics only.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /more actions/i }),
    ).not.toBeInTheDocument();
  });

  it('says a re-read failed and keeps the app as last read', async () => {
    mockRead = {
      state: 'read',
      resource: kyverno,
      refreshError: new Error('timeout'),
    };
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno');
    expect(screen.getByText('Could not re-read kyverno')).toBeInTheDocument();
    expect(screen.getByText('Overview panels')).toBeInTheDocument();
  });

  it('lands an unknown tab on Overview', async () => {
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno/x');
    expect(screen.getByRole('status', { name: 'Path' })).toHaveTextContent(
      /^\/software\/apps\/meadow\/app\/giantswarm\/kyverno$/,
    );
  });

  it('has a Routes tab for a workload alone too', async () => {
    mockRead = {
      state: 'read',
      workload: paymentsApi,
      refreshError: null,
    } as SoftwareAppRead;
    await renderPage(
      '/software/apps/meadow/deployment/thyme-juniper/payments/payments-api/routes',
    );
    expect(screen.getByRole('tab', { name: 'Routes' })).toBeInTheDocument();
    expect(screen.getByText('Routes table')).toBeInTheDocument();
  });

  it('shows the Routes tab of an App', async () => {
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno/routes');
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Routes' })).toBeInTheDocument();
    expect(screen.getByText('Routes table')).toBeInTheDocument();
    expect(screen.queryByText('Overview panels')).not.toBeInTheDocument();
    // The facts column belongs to Overview.
    expect(screen.queryByText('App facts')).not.toBeInTheDocument();
  });

  it('has no Routes tab without Mimir, and its address opens Overview', async () => {
    mockMimirAvailable = false;
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno/routes');
    expect(
      screen.queryByRole('tab', { name: 'Routes' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Overview panels')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Path' })).toHaveTextContent(
      /^\/software\/apps\/meadow\/app\/giantswarm\/kyverno$/,
    );
  });

  it('keeps the Routes address while it is not known whether there is Mimir', async () => {
    mockMimirAvailable = undefined;
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno/routes');
    expect(
      screen.queryByRole('tab', { name: 'Routes' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Routes table')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Path' })).toHaveTextContent(
      '/software/apps/meadow/app/giantswarm/kyverno/routes',
    );
  });

  it.each([
    '/software/apps/meadow/secret/giantswarm/kyverno',
    '/software/apps/meadow/app/giantswarm',
    '/software/apps/meadow/deployment/thyme-juniper/payments',
  ])('sends %s, which names no app, to the list', async path => {
    await renderPage(path);
    expect(screen.getByText('The apps list')).toBeInTheDocument();
  });

  it('shows the page in its final geometry while it reads', async () => {
    mockRead = { state: 'loading' };
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Reading kyverno…' }),
    ).toBeInTheDocument();
  });

  it('says an App that is not there is not found, with the way back', async () => {
    mockRead = { state: 'not-found' };
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno');
    expect(screen.getByText('No App kyverno in meadow')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to apps' })).toHaveAttribute(
      'href',
      '/software/apps',
    );
  });

  it('says a workload that is not there is not found on its cluster', async () => {
    mockRead = { state: 'not-found' };
    await renderPage(
      '/software/apps/meadow/deployment/thyme-juniper/payments/payments-api',
    );
    expect(
      screen.getByText('No Deployment payments-api on thyme-juniper in meadow'),
    ).toBeInTheDocument();
  });

  it('says why a workload cannot be read in an environment without metrics', async () => {
    mockRead = { state: 'no-metrics' };
    await renderPage(
      '/software/apps/meadow/deployment/thyme-juniper/payments/payments-api',
    );
    expect(screen.getByText('No metrics in meadow')).toBeInTheDocument();
  });

  it('says a failed read, and tries again', async () => {
    mockRead = { state: 'failed', error: new Error('the apiserver timed out') };
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'meadow did not answer the request for the app: the apiserver timed out',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReread).toHaveBeenCalled();
  });

  it('says an environment serves an API version the portal does not read, not that the app is gone', async () => {
    mockRead = {
      state: 'unsupported',
      serverVersions: ['application.giantswarm.io/v1alpha2'],
      clientVersions: ['application.giantswarm.io/v1alpha1'],
    };
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This environment serves an unsupported version of the App API (application.giantswarm.io/v1alpha2). The portal reads application.giantswarm.io/v1alpha1, so it cannot tell whether the app is there.',
    );
    expect(screen.queryByText(/No App kyverno/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument();
  });

  it('says an environment the portal does not know', async () => {
    await renderPage('/software/apps/fennel/app/giantswarm/kyverno');
    expect(screen.getByText('No environment fennel')).toBeInTheDocument();
  });

  it('says an environment the portal cannot reach', async () => {
    mockDisabled = ['meadow'];
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not reach meadow',
    );
  });

  it('says the environments could not be listed', async () => {
    mockInstallations = {
      clusters: [],
      isLoading: false,
      error: new Error('500'),
    };
    await renderPage('/software/apps/meadow/app/giantswarm/kyverno');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not read your environments',
    );
  });
});
