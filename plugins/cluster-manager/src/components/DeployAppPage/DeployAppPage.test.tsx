import { renderInTestApp } from '@backstage/frontend-test-utils';
import { analyticsApiRef } from '@backstage/core-plugin-api';
import { mockApis, TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useParams } from 'react-router-dom';
import {
  MusterInputNotAcceptedError,
  musterApiRef,
  type MusterApi,
  type MusterCallOptions,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  ExternalUrlConsentManager,
  externalUrlConsentApiRef,
  PageHeaderActionsProvider,
} from '@giantswarm/backstage-plugin-ui-react';

import type { AppWriteResult, DeployableChart } from '../../lib/appDeployments';
import type { AppDeploymentOffers } from '../../hooks/useAppDeploymentOffer';
import { DeployAppPage, type DeployAppLinks } from './DeployAppPage';

jest.mock('@giantswarm/backstage-plugin-muster-react', () =>
  jest
    .requireActual('@giantswarm/backstage-plugin-muster-react/testUtils')
    .musterWithSignInLands(),
);
jest.mock('@giantswarm/backstage-plugin-ui-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-ui-react'),
  // CodeMirror does not run in jsdom: a textarea in its place.
  YamlEditorFormField: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      aria-label={label}
      value={value}
      onChange={event => onChange(event.target.value)}
    />
  ),
}));

const CHART: DeployableChart = {
  ref: 'gsoci.azurecr.io/charts/giantswarm/loki',
  url: 'oci://gsoci.azurecr.io/charts/giantswarm/loki',
  registry: 'gsoci.azurecr.io',
  name: 'loki',
};

const UNLISTED: DeployableChart = {
  ref: 'charts.example.org/tools/toolbox',
  url: 'oci://charts.example.org/tools/toolbox',
  registry: 'charts.example.org',
  name: 'toolbox',
};

/** The entity's charts and where they are offered, set per test. */
let mockCharts: DeployableChart[] = [CHART];
let mockOffers: AppDeploymentOffers;
const offered = (
  charts: DeployableChart[],
  installations: (chart: DeployableChart) => string[],
  needsSignIn: AppDeploymentOffers['needsSignIn'] = [],
): AppDeploymentOffers => {
  const chartOffers = charts.map(chart => ({
    chart,
    installations: installations(chart),
    versions: undefined,
    failures: [],
  }));
  return {
    charts: chartOffers,
    needsSignIn,
    mayDeploy:
      chartOffers.some(o => o.installations.length > 0) ||
      needsSignIn.length > 0,
    isLoading: false,
    refresh: jest.fn(),
  };
};

// Where the charts are offered and their versions are the hooks' own rules,
// tested with the fixture cluster-manager: here, set per test.
jest.mock('../../hooks/useAppDeploymentOffer', () => ({
  ...jest.requireActual('../../hooks/useAppDeploymentOffer'),
  useDeployableEntity: (ref: string | undefined) => ({
    entity: ref ? { metadata: { name: 'loki', title: 'Loki' } } : undefined,
    notFound: !ref,
    charts: ref ? mockCharts : [],
    isLoading: false,
    error: null,
  }),
  useAppDeploymentOffers: () => mockOffers,
  useChartVersions: () => ({
    versions: {
      chart: CHART.url,
      versions: ['1.1.0', '1.0.0'],
      latestStable: '1.1.0',
      prereleases: false,
    },
    isLoading: false,
    error: null,
    retry: () => {},
  }),
}));

const LINKS: DeployAppLinks = {
  step: step =>
    step === 'version'
      ? '/software/apps/deploy'
      : `/software/apps/deploy/${step}`,
  entity: () => '/software/catalog/component/default/loki',
  catalog: '/software/catalog',
  app: ({ installationName, kind, namespace, name }) =>
    `/software/apps/${installationName}/${kind}/${namespace}/${name}`,
};

const APPROVAL_URL = 'https://muster.inst-1.example.com/approvals/abc123';

function result(args: Record<string, unknown>): AppWriteResult {
  return {
    cluster: 'wc1',
    namespace: 'org-acme',
    pool: '',
    mode: args.mode === 'commit' ? 'commit' : 'apply',
    dryRun: true,
    objects: [
      {
        apiVersion: 'helm.toolkit.fluxcd.io/v2',
        kind: 'HelmRelease',
        name: String(args.name),
        namespace: 'org-acme',
        action: 'would-create',
      },
    ],
    app: {
      release: String(args.name),
      namespace: 'org-acme',
      chart: CHART.url,
      version: '1.1.0',
      upgradePolicy: 'none',
      tag: '1.1.0',
      resolves: '1.1.0',
      targetNamespace: String(args.targetNamespace),
      valuesSecret: 'none',
      pullSecret: 'none',
      schemaChecked: false,
    },
  };
}

/** cluster-manager's get_info, set per test: the check tool, commit. */
let mockInfo: { checkTool: boolean; commit: boolean };
/** Holds the check tool's answer until the test lets it go, when set. */
let mockCheckGate: Promise<void> | undefined;

function makeMusterApi() {
  const callTool = jest.fn(
    async (
      name: string,
      args: Record<string, unknown>,
      _installation?: string,
      options?: MusterCallOptions,
    ): Promise<unknown> => {
      switch (name) {
        case 'x_cluster-manager_get_info':
          return {
            version: '0.41.0',
            modes: {
              apply: true,
              commit: mockInfo.commit,
              commitTools: mockInfo.commit ? ['deploy_app'] : [],
            },
            tools: [
              'list_clusters',
              'list_chart_versions',
              ...(mockInfo.checkTool ? ['check_app_deployment'] : []),
              'deploy_app',
            ],
          };
        case 'x_cluster-manager_list_clusters':
          return {
            clusters: [
              { name: 'wc1', namespace: 'org-acme', organization: 'acme' },
            ],
          };
        case 'x_cluster-manager_check_app_deployment':
          await mockCheckGate;
          return result({ ...args, dryRun: true });
        case 'x_cluster-manager_deploy_app': {
          // muster asks for every call, a dry run too; the client ends a
          // call whose approval was withheld so.
          const action = await options?.approvalPage?.({
            url: `${APPROVAL_URL}-${String(args.mode)}`,
          });
          if (action !== 'accept') {
            throw new MusterInputNotAcceptedError(action ?? 'cancel', {
              cause: new Error(
                'declined: the person declined x_cluster-manager_deploy_app. It did not run.',
              ),
            });
          }
          return { ...result(args), dryRun: args.dryRun === true };
        }
        default:
          throw new Error(`unexpected tool ${name}`);
      }
    },
  );
  const getApproval = jest.fn(async () => ({
    view: {
      id: 'abc123',
      status: 'pending',
      heading: 'Approve this action?',
      message: 'You asked to run Deploy app in cluster-manager.',
      tool: { title: 'Deploy app', name: 'deploy_app', kind: 'tool' },
      connector: { displayName: 'cluster-manager', server: 'cluster-manager' },
      changesData: true,
      arguments: [{ key: 'cluster', label: 'cluster', value: 'wc1' }],
      why: { setting: 'ask', source: 'connector' },
      actsFor: { subject: 'guest', issuer: 'dex' },
      callerKind: 'person',
      canonicalArguments: '{}',
      argumentsHash: 'h',
      expiresAt: '2026-12-21T12:00:00Z',
      digest: 'd',
    },
  }));
  const decideApproval = jest.fn(
    async (_url: string, decision: 'approve' | 'decline') => ({
      status: decision === 'approve' ? 'approved' : 'declined',
    }),
  );
  return {
    api: { callTool, getApproval, decideApproval } as unknown as MusterApi,
    callTool,
    decideApproval,
  };
}

function AppPageStub() {
  const { installationName, kind, namespace, name } = useParams();
  return (
    <h1>
      App {installationName}/{kind}/{namespace}/{name}
    </h1>
  );
}

async function renderPage() {
  const muster = makeMusterApi();
  const analyticsApi = mockApis.analytics.mock();
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, muster.api],
        [externalUrlConsentApiRef, new ExternalUrlConsentManager(jest.fn())],
        [analyticsApiRef, analyticsApi],
      ]}
    >
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <PageHeaderActionsProvider>
          <Routes>
            <Route
              path="/software/apps/deploy/*"
              element={<DeployAppPage links={LINKS} />}
            />
            <Route
              path="/software/apps/:installationName/:kind/:namespace/:name"
              element={<AppPageStub />}
            />
          </Routes>
        </PageHeaderActionsProvider>
      </QueryClientProvider>
    </TestApiProvider>,
    {
      initialRouteEntries: [
        '/software/apps/deploy?entity=component:default/loki',
      ],
      mountPath: '/*',
    },
  );
  return { ...muster, analyticsApi };
}

/** Version, Cluster and Configuration filled in, Review pressed. */
async function toReview(user: ReturnType<typeof userEvent.setup>) {
  expect(
    await screen.findByRole('heading', { name: 'Choose the version' }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(
    await screen.findByRole('button', {
      name: /Choose a workload cluster\s*Workload cluster/,
    }),
  );
  await user.click(await screen.findByRole('option', { name: /wc1/ }));
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('wc1-loki');
  expect(
    screen.getByRole('textbox', { name: 'Namespace in the cluster' }),
  ).toHaveValue('loki');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.type(
    await screen.findByRole('textbox', { name: 'Values' }),
    'replicaCount: 2',
  );
  await user.click(screen.getByRole('button', { name: 'Review' }));
  expect(
    await screen.findByRole('heading', { name: 'Review and deploy' }),
  ).toBeInTheDocument();
}

beforeEach(() => {
  mockCharts = [CHART];
  mockOffers = offered([CHART], () => ['inst-1']);
  mockInfo = { checkTool: true, commit: false };
  mockCheckGate = undefined;
});

describe('DeployAppPage', () => {
  it('checks the deployment with the check tool and deploys it once approved, landing on its page', async () => {
    const user = userEvent.setup();
    const { callTool, decideApproval, analyticsApi } = await renderPage();
    await toReview(user);

    const check = callTool.mock.calls.find(
      ([name]) => name === 'x_cluster-manager_check_app_deployment',
    )!;
    expect(check[1]).toEqual({
      cluster: 'wc1',
      namespace: 'org-acme',
      name: 'wc1-loki',
      chart: CHART.url,
      version: '1.1.0',
      upgradePolicy: 'none',
      targetNamespace: 'loki',
      values: { replicaCount: 2 },
      mode: 'apply',
    });
    expect(screen.getByTestId('app-notes')).toHaveTextContent(
      'checked the values as YAML only',
    );

    await user.click(screen.getByRole('button', { name: 'Deploy' }));
    expect(await screen.findByText('Approve this action')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(decideApproval).toHaveBeenCalledWith(
      `${APPROVAL_URL}-apply`,
      'approve',
      'd',
      'inst-1',
    );
    expect(
      await screen.findByRole('heading', {
        name: 'App inst-1/helmrelease/org-acme/wc1-loki',
      }),
    ).toBeInTheDocument();
    // The check reports nothing; the deployment once.
    expect(analyticsApi.captureEvent).toHaveBeenCalledTimes(1);
    expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'Software.appDeployed',
        attributes: { mode: 'apply' },
      }),
    );
  });

  it('says nothing was written when the approval is declined', async () => {
    const user = userEvent.setup();
    const { analyticsApi } = await renderPage();
    await toReview(user);
    await user.click(screen.getByRole('button', { name: 'Deploy' }));
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    await waitFor(() =>
      expect(
        screen.getByText('Not deployed: the approval was not given'),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByRole('heading', { name: 'Review and deploy' }),
    ).toBeInTheDocument();
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  });

  it('keeps Review until the values are YAML', async () => {
    const user = userEvent.setup();
    const { callTool } = await renderPage();
    await screen.findByRole('heading', { name: 'Choose the version' });
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(
      await screen.findByRole('button', {
        name: /Choose a workload cluster\s*Workload cluster/,
      }),
    );
    await user.click(await screen.findByRole('option', { name: /wc1/ }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(
      await screen.findByRole('textbox', { name: 'Values' }),
      'a: [[1',
    );
    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(
      await screen.findByText(/The values are no valid YAML/),
    ).toBeInTheDocument();
    expect(
      callTool.mock.calls.some(
        ([name]) => name === 'x_cluster-manager_check_app_deployment',
      ),
    ).toBe(false);
  });

  it('asks for the approval of each dry run in turn where cluster-manager has no check tool, Commit first', async () => {
    mockInfo = { checkTool: false, commit: true };
    const user = userEvent.setup();
    const { callTool, decideApproval } = await renderPage();
    await screen.findByRole('heading', { name: 'Choose the version' });
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(
      await screen.findByRole('button', {
        name: /Choose a workload cluster\s*Workload cluster/,
      }),
    );
    await user.click(await screen.findByRole('option', { name: /wc1/ }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('textbox', { name: 'Values' });
    await user.click(screen.getByRole('button', { name: 'Review' }));

    // One request on screen: Commit's; Deploy's waits until it is decided.
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(decideApproval).toHaveBeenCalledWith(
        `${APPROVAL_URL}-commit`,
        'approve',
        'd',
        'inst-1',
      ),
    );
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(
      await screen.findByRole('heading', { name: 'Review and deploy' }),
    ).toBeInTheDocument();
    expect(decideApproval).toHaveBeenLastCalledWith(
      `${APPROVAL_URL}-apply`,
      'approve',
      'd',
      'inst-1',
    );
    const dryRuns = callTool.mock.calls
      .filter(([name]) => name === 'x_cluster-manager_deploy_app')
      .map(([, args]) => args.mode);
    expect(dryRuns).toEqual(['commit', 'apply']);
    // Both modes passed: neither was cancelled by the other's request.
    expect(screen.getByRole('radio', { name: /Commit/ })).toBeEnabled();
    expect(screen.getByRole('radio', { name: /Deploy/ })).toBeEnabled();
  });

  it('drops a dry run answered for values changed while it ran, and deploys the values as they are', async () => {
    let release!: () => void;
    mockCheckGate = new Promise(resolve => {
      release = resolve;
    });
    const user = userEvent.setup();
    const { callTool } = await renderPage();
    await screen.findByRole('heading', { name: 'Choose the version' });
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(
      await screen.findByRole('button', {
        name: /Choose a workload cluster\s*Workload cluster/,
      }),
    );
    await user.click(await screen.findByRole('option', { name: /wc1/ }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const values = await screen.findByRole('textbox', { name: 'Values' });
    await user.type(values, 'replicaCount: 2');
    await user.click(screen.getByRole('button', { name: 'Review' }));
    await waitFor(() =>
      expect(
        callTool.mock.calls.filter(
          ([name]) => name === 'x_cluster-manager_check_app_deployment',
        ),
      ).toHaveLength(1),
    );

    // Edited while it says Checking…, then the earlier answer comes in.
    await user.clear(values);
    await user.type(values, 'replicaCount: 3');
    mockCheckGate = undefined;
    release();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(
      screen.queryByRole('heading', { name: 'Review and deploy' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(
      await screen.findByRole('heading', { name: 'Review and deploy' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Deploy' }));
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await screen.findByRole('heading', {
      name: 'App inst-1/helmrelease/org-acme/wc1-loki',
    });
    const write = callTool.mock.calls.find(
      ([name, args]) =>
        name === 'x_cluster-manager_deploy_app' && args.dryRun !== true,
    )!;
    expect(write[1].values).toEqual({ replicaCount: 3 });
  });

  it('preselects the first chart an environment deploys, the others off with the reason', async () => {
    mockCharts = [UNLISTED, CHART];
    mockOffers = offered(mockCharts, chart =>
      chart === CHART ? ['inst-1'] : [],
    );
    const user = userEvent.setup();
    await renderPage();
    await screen.findByRole('heading', { name: 'Choose the version' });
    expect(screen.queryByText('This app cannot be deployed here')).toBeNull();
    const picker = screen.getByRole('button', { name: /Chart/ });
    expect(picker).toHaveTextContent(CHART.ref);
    await user.click(picker);
    const off = await screen.findByRole('option', {
      name: new RegExp(UNLISTED.ref.replace(/\./g, '\\.')),
    });
    expect(off).toHaveAttribute('aria-disabled', 'true');
    expect(off).toHaveTextContent('No environment allows charts.example.org');
  });

  it('says the app cannot be deployed only when no chart is', async () => {
    mockCharts = [UNLISTED];
    mockOffers = offered(mockCharts, () => []);
    await renderPage();
    expect(
      await screen.findByText('This app cannot be deployed here'),
    ).toBeInTheDocument();
  });

  it('offers the sign-in to cluster-manager on the Version step, and asks again once signed in', async () => {
    mockOffers = offered([CHART], () => [], [
      {
        installation: 'inst-1',
        message: 'Sign in to cluster-manager to use its tools.',
        signInRequired: true,
      },
    ]);
    const user = userEvent.setup();
    await renderPage();
    await screen.findByRole('heading', { name: 'Choose the version' });
    expect(
      screen.getByText(/You have not signed in to it on inst-1/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/The versions are listed once you are signed in/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign-in lands' }));
    expect(mockOffers.refresh).toHaveBeenCalledWith('inst-1');
  });
});
