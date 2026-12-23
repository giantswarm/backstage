import { renderInTestApp } from '@backstage/frontend-test-utils';
import { analyticsApiRef } from '@backstage/core-plugin-api';
import { mockApis, TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useNavigate, useParams } from 'react-router-dom';
import {
  MusterInputNotAcceptedError,
  MusterUnauthorizedError,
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
    describedBy,
  }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    describedBy?: string;
  }) => (
    <textarea
      aria-label={label}
      aria-describedby={describedBy}
      value={value}
      onChange={event => onChange(event.target.value)}
    />
  ),
  FileView: ({ filename, content }: { filename: string; content: string }) => (
    <pre aria-label={filename}>{content}</pre>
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

/** The versions listed of every chart, set per test. */
let mockVersions: string[];
/** The entity's charts and where they are offered, set per test. */
let mockCharts: DeployableChart[] = [CHART];
let mockOffers: AppDeploymentOffers;
const mockListeners = new Set<() => void>();
/** An environment answers later: the page renders with the new offers. */
const answerOffers = (next: AppDeploymentOffers) =>
  act(() => {
    mockOffers = next;
    mockListeners.forEach(listener => listener());
  });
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
    retry: jest.fn(),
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
  useAppDeploymentOffers: () =>
    jest.requireActual('react').useSyncExternalStore(
      (listener: () => void) => {
        mockListeners.add(listener);
        return () => mockListeners.delete(listener);
      },
      () => mockOffers,
    ),
  useChartVersions: () => ({
    versions: {
      chart: CHART.url,
      versions: mockVersions,
      latestStable: mockVersions[0],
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

/**
 * The approval requests muster made, by link: the call's arguments, and how
 * the call's approval page answered.
 */
const mockRequests = new Map<
  string,
  { args: Record<string, unknown>; action?: string }
>();

function pullSecretOf(args: Record<string, unknown>) {
  if (!args.registryPassword) {
    return 'none';
  }
  return args.mode === 'commit' ? 'pull-request' : 'written';
}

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
      valuesSecret: args.secretValues ? 'written' : 'none',
      pullSecret: pullSecretOf(args),
      schemaChecked: false,
    },
  };
}

/** The chart's schema: replicas and a password, nothing else. */
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    replicaCount: { type: 'integer' },
    password: { type: 'string' },
  },
};

/** cluster-manager's get_info, set per test: the check tool, commit. */
let mockInfo: { checkTool: boolean; commit: boolean };
/** Holds the check tool's answer until the test lets it go, when set. */
let mockCheckGate: Promise<void> | undefined;
/** Holds the answer of an approved write, when set. */
let mockWriteGate: Promise<void> | undefined;
/** What the chart reads answer: by chart and version, or fail; set per test. */
let mockChartFiles: {
  values: (chart: string, version: string) => Promise<unknown>;
  schema: (chart: string, version: string) => Promise<unknown>;
};
/** The dry run's refusal, when set. */
let mockCheckRefusal: string | undefined;
/** The next dry run needs a sign-in to cluster-manager first, when set. */
let mockNotConnected = false;
/** The first Deploy stops partway, when set. */
let mockPartial = false;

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
        case 'x_cluster-manager_get_chart_default_values':
          return mockChartFiles.values(
            String(args.chart),
            String(args.version),
          );
        case 'x_cluster-manager_get_chart_values_schema':
          return mockChartFiles.schema(
            String(args.chart),
            String(args.version),
          );
        case 'x_cluster-manager_check_app_deployment':
          await mockCheckGate;
          if (mockCheckRefusal) {
            throw new Error(mockCheckRefusal);
          }
          return result({ ...args, dryRun: true });
        case 'x_cluster-manager_deploy_app': {
          if (mockNotConnected) {
            mockNotConnected = false;
            throw new MusterUnauthorizedError(
              'Sign in to cluster-manager.',
              'server_sign_in_required',
              'cluster-manager',
            );
          }
          // muster asks for every call, a dry run too; the client ends a
          // call whose approval was withheld so.
          const url = `${APPROVAL_URL}-${String(args.mode)}-${mockRequests.size + 1}`;
          mockRequests.set(url, { args });
          const action = await options?.approvalPage?.({ url });
          mockRequests.get(url)!.action = action;
          if (action !== 'accept') {
            throw new MusterInputNotAcceptedError(action ?? 'cancel', {
              cause: new Error(
                'declined: the person declined x_cluster-manager_deploy_app. It did not run.',
              ),
            });
          }
          if (args.dryRun !== true) {
            await mockWriteGate;
          }
          if (mockPartial && args.dryRun !== true) {
            mockPartial = false;
            const partial = result(args);
            return {
              ...partial,
              dryRun: false,
              partial: true,
              objects: partial.objects.map(o => ({ ...o, action: 'pending' })),
            };
          }
          return { ...result(args), dryRun: args.dryRun === true };
        }
        default:
          throw new Error(`unexpected tool ${name}`);
      }
    },
  );
  const getApproval = jest.fn(async (url: string) => ({
    view: {
      id: 'abc123',
      status: 'pending',
      heading: 'Approve this action?',
      message: 'You asked to run Deploy app in cluster-manager.',
      tool: { title: 'Deploy app', name: 'deploy_app', kind: 'tool' },
      connector: { displayName: 'cluster-manager', server: 'cluster-manager' },
      changesData: true,
      arguments: Object.entries(mockRequests.get(url)?.args ?? {}).map(
        // muster hides an argument the tool marks writeOnly.
        ([key, value]) => ({
          key,
          label: key,
          value: ['secretValues', 'registryPassword'].includes(key)
            ? 'hidden'
            : JSON.stringify(value),
        }),
      ),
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

/** The ways out the wizard cannot stop: the browser's Back, the shell's nav. */
function OutsideNavigation() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate(-1)}>
        Browser back
      </button>
      <button type="button" onClick={() => navigate('/elsewhere')}>
        Shell link
      </button>
    </>
  );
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
          <OutsideNavigation />
          <Routes>
            <Route
              path="/software/apps/deploy/*"
              element={<DeployAppPage links={LINKS} />}
            />
            <Route
              path="/software/apps/:installationName/:kind/:namespace/:name"
              element={<AppPageStub />}
            />
            <Route path="/elsewhere" element={<p>Another page</p>} />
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
  mockWriteGate = undefined;
  mockChartFiles = {
    values: async () => ({ hasValues: true, values: 'replicaCount: 1\n' }),
    schema: async () => ({ hasSchema: true, schema: SCHEMA, compiles: true }),
  };
  mockCheckRefusal = undefined;
  mockVersions = ['1.1.0', '1.0.0'];
  mockNotConnected = false;
  mockPartial = false;
  mockRequests.clear();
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
      values: 'replicaCount: 2',
      mode: 'apply',
    });
    expect(screen.getByTestId('app-notes')).toHaveTextContent(
      'checked the values as YAML only',
    );
    expect(screen.getByTestId('app-summary')).toHaveTextContent(
      'to cluster wc1 on inst-1, namespace loki.',
    );

    await user.click(screen.getByRole('button', { name: 'Deploy' }));
    expect(await screen.findByText('Approve this action')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(decideApproval).toHaveBeenCalledWith(
      expect.stringMatching(/-apply-\d+$/),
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
        expect.stringMatching(/-commit-1$/),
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
      expect.stringMatching(/-apply-2$/),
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
    expect(write[1].values).toBe('replicaCount: 3');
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

  /** Version and Cluster filled in: on Configuration, its Values box. */
  async function toConfiguration(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole('heading', { name: 'Choose the version' });
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(
      await screen.findByRole('button', {
        name: /Choose a workload cluster\s*Workload cluster/,
      }),
    );
    await user.click(await screen.findByRole('option', { name: /wc1/ }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    return screen.findByRole('textbox', { name: 'Values' });
  }

  /** On Cluster: the folded section opened and filled in. */
  async function typeCredentials(user: ReturnType<typeof userEvent.setup>) {
    await user.click(
      await screen.findByRole('button', { name: 'Registry credentials' }),
    );
    await user.type(screen.getByRole('textbox', { name: 'Username' }), 'bot');
    await user.type(screen.getByLabelText('Password or token'), 'x');
  }

  it('cancels the approval of a dry run left behind, so only the current ones are asked', async () => {
    mockInfo = { checkTool: false, commit: true };
    const user = userEvent.setup();
    const { decideApproval } = await renderPage();
    await toConfiguration(user);
    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(
      await screen.findByText(/^Check, without writing anything/),
    ).toBeInTheDocument();

    // Back to Cluster while Commit's dry run waits, and the name changed.
    await user.click(screen.getByRole('button', { name: 'Back' }));
    const name = await screen.findByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'wc1-logs');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('textbox', { name: 'Values' });
    await user.click(screen.getByRole('button', { name: 'Review' }));

    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(
      await screen.findByRole('heading', { name: 'Review and deploy' }),
    ).toBeInTheDocument();

    const requests = [...mockRequests.values()];
    expect(requests[0]).toMatchObject({
      args: { name: 'wc1-loki', mode: 'commit' },
      action: 'cancel',
    });
    // Two decisions, both about the form as it stands.
    expect(decideApproval).toHaveBeenCalledTimes(2);
    expect(requests.slice(1).map(r => [r.args.mode, r.args.name])).toEqual([
      ['commit', 'wc1-logs'],
      ['apply', 'wc1-logs'],
    ]);
  });

  it('stops the review when a dry run’s approval is declined, saying nothing was checked', async () => {
    mockInfo = { checkTool: false, commit: true };
    const user = userEvent.setup();
    await renderPage();
    await toConfiguration(user);
    await user.click(screen.getByRole('button', { name: 'Review' }));
    await user.click(await screen.findByRole('button', { name: 'Decline' }));

    expect(
      await screen.findByText('Not checked: the check was not approved'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/cluster-manager refused/)).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Configure the app' }),
    ).toBeInTheDocument();
    // Deploy's dry run was not asked after the declined one.
    expect([...mockRequests.values()].map(r => r.args.mode)).toEqual([
      'commit',
    ]);

    await user.click(screen.getByRole('button', { name: 'Check again' }));
    expect(
      await screen.findByRole('button', { name: 'Approve' }),
    ).toBeInTheDocument();
    expect(mockRequests.size).toBe(2);
  });

  it('stays on Review while a write waits for its approval, and Back withdraws it', async () => {
    const user = userEvent.setup();
    const { callTool, analyticsApi } = await renderPage();
    await toReview(user);
    await user.click(screen.getByRole('button', { name: 'Deploy' }));
    expect(
      await screen.findByText('Deploy wc1-loki to cluster wc1 on inst-1 now.'),
    ).toBeInTheDocument();

    // No other way out: not Close, Cancel or the steps, nor the browser's Back.
    for (const name of ['Close', 'Cancel']) {
      expect(screen.getByRole('link', { name })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    }
    expect(screen.queryByRole('link', { name: 'Configuration' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(
      await screen.findByRole('heading', { name: 'Review and deploy' }),
    ).toBeInTheDocument();
    expect([...mockRequests.values()][0].action).toBeUndefined();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      await screen.findByText('Not deployed: the approval was not given'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Review and deploy' }),
    ).toBeInTheDocument();
    expect([...mockRequests.values()][0].action).toBe('cancel');
    // Nothing written: the only deploy_app call never got past its approval.
    expect(
      callTool.mock.calls.filter(([n]) => n === 'x_cluster-manager_deploy_app'),
    ).toHaveLength(1);
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();

    // Unlocked again.
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      await screen.findByRole('heading', { name: 'Configure the app' }),
    ).toBeInTheDocument();
  });

  it('shows the outcome of a running write on Review, whatever the person tried', async () => {
    let finish!: () => void;
    mockWriteGate = new Promise(resolve => {
      finish = resolve;
    });
    mockPartial = true;
    const user = userEvent.setup();
    await renderPage();
    await toReview(user);
    await user.click(screen.getByRole('button', { name: 'Deploy' }));
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(screen.queryByText('Approve this action')).toBeNull(),
    );
    // Approved: it runs, and nothing takes it back.
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(
      await screen.findByRole('heading', { name: 'Review and deploy' }),
    ).toBeInTheDocument();

    await act(async () => finish());
    expect(await screen.findByTestId('partial-write')).toBeInTheDocument();
  });

  it('does not pull a person who left the flow to the page of the finished Deploy', async () => {
    let finish!: () => void;
    mockWriteGate = new Promise(resolve => {
      finish = resolve;
    });
    const user = userEvent.setup();
    const { analyticsApi } = await renderPage();
    await toReview(user);
    await user.click(screen.getByRole('button', { name: 'Deploy' }));
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(screen.queryByText('Approve this action')).toBeNull(),
    );
    await user.click(screen.getByRole('button', { name: 'Shell link' }));
    await screen.findByText('Another page');

    await act(async () => finish());
    await waitFor(() =>
      expect(analyticsApi.captureEvent).toHaveBeenCalledTimes(1),
    );
    expect(screen.getByText('Another page')).toBeInTheDocument();
  });

  it('never sends the registry credentials to the registry of another chart', async () => {
    mockCharts = [CHART, UNLISTED];
    mockOffers = offered(mockCharts, () => ['inst-1']);
    const user = userEvent.setup();
    const { callTool } = await renderPage();
    await toConfiguration(user);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await typeCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(await screen.findByRole('button', { name: /Chart/ }));
    await user.click(
      await screen.findByRole('option', { name: /charts\.example\.org/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(
      await screen.findByRole('button', { name: 'Registry credentials' }),
    );
    expect(screen.getByRole('textbox', { name: 'Username' })).toHaveValue('');
    expect(screen.getByLabelText('Password or token')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('textbox', { name: 'Values' });
    await user.click(screen.getByRole('button', { name: 'Review' }));
    await screen.findByRole('heading', { name: 'Review and deploy' });

    const check = callTool.mock.calls.find(
      ([name]) => name === 'x_cluster-manager_check_app_deployment',
    )!;
    expect(check[1]).toMatchObject({ chart: UNLISTED.url });
    expect(check[1]).not.toHaveProperty('registryUsername');
    expect(check[1]).not.toHaveProperty('registryPassword');
  });

  it('drops credentials typed for the chart shown before another one is preselected', async () => {
    mockCharts = [UNLISTED, CHART];
    // No environment deploys either yet; one could not be read.
    mockOffers = { ...offered(mockCharts, () => []), mayDeploy: true };
    const user = userEvent.setup();
    await renderPage();
    await screen.findByRole('heading', { name: 'Choose the version' });
    await user.click(screen.getByRole('button', { name: /^Advanced/ }));
    await user.type(
      screen.getByRole('textbox', { name: /Version range/ }),
      '>=1.0.0',
    );
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await typeCredentials(user);

    answerOffers(
      offered(mockCharts, chart => (chart === CHART ? ['inst-1'] : [])),
    );
    expect(screen.getByRole('textbox', { name: 'Username' })).toHaveValue('');
    expect(screen.getByLabelText('Password or token')).toHaveValue('');
  });

  it('clears the cluster when another environment is preselected', async () => {
    const user = userEvent.setup();
    await renderPage();
    await toConfiguration(user);
    // inst-1 answers no longer; inst-2, the only one left, is preselected.
    answerOffers(offered([CHART], () => ['inst-2']));
    expect(
      await screen.findByRole('button', {
        name: /Choose a workload cluster\s*Workload cluster/,
      }),
    ).toBeInTheDocument();
  });

  it('reports on Review a dry run whose approval was withheld there', async () => {
    mockInfo = { checkTool: false, commit: false };
    mockNotConnected = true;
    const user = userEvent.setup();
    await renderPage();
    await toReview(user);
    await user.click(screen.getByRole('button', { name: 'Sign-in lands' }));
    await user.click(await screen.findByRole('button', { name: 'Decline' }));

    expect(
      await screen.findByText('Not checked: the check was not approved'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Review and deploy' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check again' }));
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Deploy' })).toBeEnabled(),
    );
    expect(
      screen.queryByText('Not checked: the check was not approved'),
    ).toBeNull();
  });

  it('says that nothing more was written when Continue is not approved', async () => {
    mockPartial = true;
    const user = userEvent.setup();
    await renderPage();
    await toReview(user);
    await user.click(screen.getByRole('button', { name: 'Deploy' }));
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await screen.findByTestId('partial-write');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: 'Decline' }));

    expect(
      await screen.findByText('Not continued: the approval was not given'),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Nothing more was written/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing was written/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

  it('keeps the chart preselected when an environment that deploys an earlier one answers', async () => {
    mockCharts = [UNLISTED, CHART];
    mockOffers = {
      ...offered(mockCharts, chart => (chart === CHART ? ['inst-1'] : [])),
      isLoading: true,
    };
    await renderPage();
    await screen.findByRole('heading', { name: 'Choose the version' });
    expect(screen.getByRole('button', { name: /Chart/ })).toHaveTextContent(
      CHART.ref,
    );
    answerOffers(offered(mockCharts, () => ['inst-1', 'inst-2']));
    expect(screen.getByRole('button', { name: /Chart/ })).toHaveTextContent(
      CHART.ref,
    );
  });

  it('keeps the environment and the cluster when another environment answers later', async () => {
    const user = userEvent.setup();
    await renderPage();
    await toConfiguration(user);
    answerOffers(offered([CHART], () => ['inst-0', 'inst-1']));
    expect(
      screen.getByRole('heading', { name: 'Configure the app' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      await screen.findByRole('button', { name: /inst-1.*Environment/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /wc1.*Workload cluster/ }),
    ).toBeInTheDocument();
  });

  it('names the environments that could not be read on Cluster, with Try again', async () => {
    mockOffers = offered([CHART], () => ['inst-1']);
    mockOffers.charts[0].failures = [
      { installation: 'inst-2', message: 'timed out' },
    ];
    const user = userEvent.setup();
    await renderPage();
    await screen.findByRole('heading', { name: 'Choose the version' });
    expect(screen.queryByTestId('unreadable-environments')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(
      await screen.findByTestId('unreadable-environments'),
    ).toHaveTextContent(/inst-2 could not be read.*timed out/);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockOffers.retry).toHaveBeenCalledTimes(1);
  });

  it('names them on Version where no environment deploys the chart yet', async () => {
    mockOffers = offered([CHART], () => []);
    mockOffers.charts[0].failures = [
      { installation: 'inst-2', message: 'timed out' },
    ];
    mockOffers.mayDeploy = true;
    await renderPage();
    expect(
      await screen.findByTestId('unreadable-environments'),
    ).toHaveTextContent(/inst-2 could not be read.*timed out/);
    expect(screen.queryByText('This app cannot be deployed here')).toBeNull();
  });

  it('says the versions are read while the environments are, not that there is none', async () => {
    mockOffers = {
      ...offered([CHART], () => []),
      mayDeploy: true,
      isLoading: true,
    };
    await renderPage();
    await screen.findByRole('heading', { name: 'Choose the version' });
    expect(
      await screen.findByText("Reading the chart's versions…"),
    ).toBeInTheDocument();
    expect(screen.queryByText('The chart has no version')).toBeNull();
  });

  it('opens the closed section whose field blocks Next, and focuses the field', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByRole('heading', { name: 'Choose the version' });
    const advanced = () => screen.getByRole('button', { name: /^Advanced/ });
    await user.click(screen.getByRole('radio', { name: 'Patch upgrades' }));
    await user.click(advanced());
    await user.type(screen.getByRole('textbox', { name: 'Tag filter' }), '^1');
    await user.click(advanced());
    expect(advanced()).toHaveAttribute('aria-expanded', 'false');
    await user.click(
      screen.getByRole('radio', { name: 'No automatic upgrades' }),
    );
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(advanced()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('textbox', { name: 'Tag filter' })).toHaveFocus();
    expect(
      screen.getByRole('textbox', { name: 'Tag filter' }),
    ).toHaveAccessibleDescription(/A tag filter narrows automatic upgrades/);

    // The same for Registry credentials, on Cluster.
    await user.clear(screen.getByRole('textbox', { name: 'Tag filter' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const registry = () =>
      screen.getByRole('button', { name: 'Registry credentials' });
    await screen.findByRole('textbox', { name: 'Name' });
    await user.click(registry());
    await user.type(screen.getByRole('textbox', { name: 'Username' }), 'bot');
    await user.click(registry());
    await user.click(
      await screen.findByRole('button', {
        name: /Choose a workload cluster\s*Workload cluster/,
      }),
    );
    await user.click(await screen.findByRole('option', { name: /wc1/ }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(registry()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Password or token')).toHaveFocus();
  });

  it('says of the mode chosen what becomes of the registry credentials', async () => {
    mockInfo = { checkTool: true, commit: true };
    const user = userEvent.setup();
    await renderPage();
    await toConfiguration(user);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await typeCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('textbox', { name: 'Values' });
    await user.click(screen.getByRole('button', { name: 'Review' }));

    // Both passed: Commit is preselected.
    expect(await screen.findByTestId('app-notes')).toHaveTextContent(
      'The pull request carries the registry credentials as a Secret, encrypted',
    );
    await user.click(screen.getByRole('radio', { name: /^Deploy/ }));
    expect(screen.getByTestId('app-notes')).toHaveTextContent(
      'The registry credentials go into a Secret next to the deployment.',
    );
  });

  it('finishes a Deploy that stopped partway with Continue, the mode fixed until then', async () => {
    mockInfo = { checkTool: true, commit: true };
    mockPartial = true;
    const user = userEvent.setup();
    const { callTool } = await renderPage();
    await toReview(user);
    await user.click(screen.getByRole('radio', { name: /^Deploy/ }));
    await user.click(screen.getByRole('button', { name: 'Deploy' }));
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await screen.findByTestId('partial-write');
    expect(screen.getByRole('radio', { name: /^Commit/ })).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: /^Commit/ }));

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await screen.findByRole('heading', {
      name: 'App inst-1/helmrelease/org-acme/wc1-loki',
    });
    expect(
      callTool.mock.calls
        .filter(([name]) => name === 'x_cluster-manager_deploy_app')
        .map(([, args]) => args.mode),
    ).toEqual(['apply', 'apply']);
  });

  describe('Configuration', () => {
    const valuesEditor = () => screen.findByRole('textbox', { name: 'Values' });
    const openSecretValues = (user: ReturnType<typeof userEvent.setup>) =>
      user.click(screen.getByRole('button', { name: /^Secret values/ }));
    /** From Configuration to Version, another choice there, and back. */
    const chooseOnVersion = async (
      user: ReturnType<typeof userEvent.setup>,
      field: RegExp,
      option: RegExp,
    ) => {
      await user.click(screen.getByRole('button', { name: 'Back' }));
      await user.click(await screen.findByRole('button', { name: 'Back' }));
      await user.click(await screen.findByRole('button', { name: field }));
      await user.click(await screen.findByRole('option', { name: option }));
      await user.click(screen.getByRole('button', { name: 'Next' }));
      await user.click(await screen.findByRole('button', { name: 'Next' }));
      await valuesEditor();
    };

    it('checks the values against the schema as the person types, and lets them go on', async () => {
      const user = userEvent.setup();
      const { callTool } = await renderPage();
      await toConfiguration(user);
      expect(
        await screen.findByText('Valid against the schema of 1.1.0.'),
      ).toBeInTheDocument();

      await user.type(await valuesEditor(), 'replicaCount: 0644');
      await user.clear(await valuesEditor());
      await user.type(await valuesEditor(), 'replicaCount: two');
      expect(
        await screen.findByText('The values do not match the schema of 1.1.0'),
      ).toBeInTheDocument();
      expect(
        within(screen.getByRole('status')).getByRole('listitem'),
      ).toHaveTextContent('/replicaCount: must be integer');

      // It informs: the dry run judges.
      mockCheckRefusal = "the values do not match loki 1.1.0's schema";
      await user.click(screen.getByRole('button', { name: 'Review' }));
      expect(
        await screen.findByText(/the values do not match loki/),
      ).toBeInTheDocument();
      const check = callTool.mock.calls.find(
        ([name]) => name === 'x_cluster-manager_check_app_deployment',
      )!;
      expect(check[1].values).toBe('replicaCount: two');
    });

    it('shows the defaults and the schema with its files, and goes to Values for a problem there', async () => {
      mockChartFiles.schema = async () => ({
        hasSchema: true,
        compiles: true,
        schema: SCHEMA,
        refs: { 'schemas/x.json': { title: 'referenced' } },
      });
      const user = userEvent.setup();
      await renderPage();
      await toConfiguration(user);
      const editor = await valuesEditor();
      await user.type(editor, 'a: b: c');
      await user.click(screen.getByRole('tab', { name: 'Defaults' }));
      expect(editor).not.toBeVisible();
      expect(await screen.findByLabelText('values.yaml')).toHaveTextContent(
        'replicaCount: 1',
      );
      await user.click(screen.getByRole('tab', { name: 'Schema' }));
      await user.click(await screen.findByRole('radio', { name: 'JSON' }));
      expect(await screen.findByText('values.schema.json')).toBeVisible();
      expect(screen.getByText('schemas/x.json')).toBeVisible();

      await user.click(screen.getByRole('button', { name: 'Review' }));
      // The same editor, with its undo history and cursor.
      expect(await valuesEditor()).toBe(editor);
      expect(editor).toHaveValue('a: b: c');
      expect(
        screen.getByText(/The values are no valid YAML/, { selector: 'p' }),
      ).toBeVisible();
      await waitFor(() => expect(editor).toHaveFocus());
    });

    it('shows what the schema takes, with the defaults Helm uses', async () => {
      mockChartFiles.schema = async () => ({
        hasSchema: true,
        compiles: true,
        schema: {
          properties: {
            replicaCount: { type: 'integer', default: 7 },
            image: { properties: { tag: { type: 'string', default: 'x' } } },
          },
        },
      });
      const user = userEvent.setup();
      await renderPage();
      await toConfiguration(user);
      await user.click(screen.getByRole('tab', { name: 'Schema' }));
      const values = () => screen.getByRole('list', { name: 'Values' });
      expect(await screen.findByText('replicaCount')).toBeInTheDocument();
      // From `values.yaml`, not the schema's 7.
      await waitFor(() => expect(values()).toHaveTextContent(/ault 1/));
      await user.click(screen.getByRole('button', { name: 'image' }));
      expect(values()).toHaveTextContent('schema default "x"');

      // Another tab keeps what is open.
      await user.click(screen.getByRole('tab', { name: 'Values' }));
      expect(screen.getByText('replicaCount')).not.toBeVisible();
      await user.click(screen.getByRole('tab', { name: 'Schema' }));
      expect(screen.getByRole('button', { name: 'image' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );

      // Another version starts afresh.
      await user.click(screen.getByRole('tab', { name: 'Values' }));
      await chooseOnVersion(user, /Version/, /1\.0\.0/);
      await user.click(screen.getByRole('tab', { name: 'Schema' }));
      expect(
        await screen.findByRole('button', { name: 'image' }),
      ).toHaveAttribute('aria-expanded', 'false');
    });

    it('shows a schema too large to check, without defaults it cannot read', async () => {
      const $defs = Object.fromEntries(
        Array.from({ length: 30 }, (_, i) => [
          `d${i}`,
          {
            properties: {
              a: { $ref: `#/$defs/d${i + 1}` },
              b: { $ref: `#/$defs/d${i + 1}` },
            },
          },
        ]),
      );
      mockChartFiles.schema = async () => ({
        hasSchema: true,
        compiles: true,
        schema: {
          properties: {
            deep: { $ref: '#/$defs/d0' },
            replicaCount: { default: 7 },
          },
          $defs: { ...$defs, d30: {} },
        },
      });
      mockChartFiles.values = async () => ({
        hasValues: true,
        values: 'a: b: c',
      });
      const user = userEvent.setup();
      await renderPage();
      await toConfiguration(user);
      await user.click(screen.getByRole('tab', { name: 'Schema' }));
      await user.click(await screen.findByRole('button', { name: 'deep' }));
      expect(screen.getByRole('button', { name: 'a' })).toBeInTheDocument();
      expect(screen.getByText('schema default')).toHaveTextContent(
        'schema default 7',
      );
    });

    it.each<[string, Record<string, unknown>, RegExp]>([
      [
        'without a schema',
        { hasSchema: false, compiles: false },
        /ships no values schema/,
      ],
      [
        'whose schema refers out of the chart',
        {
          hasSchema: true,
          schema: { $ref: 'https://x.example/a.json' },
          compiles: false,
          note: 'refused to load https://x.example/a.json',
        },
        /refused to load https:\/\/x\.example/,
      ],
      [
        'whose schema the portal cannot run',
        { hasSchema: true, schema: { $ref: 'gone.json' }, compiles: true },
        /The portal cannot check the values/,
      ],
    ])('says so for a chart %s, and goes on', async (_, schema, said) => {
      mockChartFiles.schema = async () => schema;
      const user = userEvent.setup();
      await renderPage();
      await toConfiguration(user);
      expect(await screen.findByText(said)).toBeInTheDocument();
      await user.type(await valuesEditor(), 'anything: 1');
      await user.click(screen.getByRole('button', { name: 'Review' }));
      expect(
        await screen.findByRole('heading', { name: 'Review and deploy' }),
      ).toBeInTheDocument();
    });

    it('says that values refer to themselves, and keeps them', async () => {
      const user = userEvent.setup();
      const { callTool } = await renderPage();
      await toConfiguration(user);
      expect(await screen.findByText(/^Valid against/)).toBeInTheDocument();
      await user.click(await valuesEditor());
      await user.paste('image: &x\n  again: *x');
      await user.click(screen.getByRole('button', { name: 'Review' }));
      expect(
        await screen.findByText(/^The values refer to themselves/),
      ).toBeInTheDocument();
      expect(await valuesEditor()).toHaveValue('image: &x\n  again: *x');
      expect(callTool).not.toHaveBeenCalledWith(
        'x_cluster-manager_check_app_deployment',
        expect.anything(),
        expect.anything(),
      );
    });

    it.each<[string, string, object, RegExp]>([
      [
        'compares objects of the defaults',
        'hosts: [{ name: a }, { name: b }]',
        { uniqueItems: true },
        /^Valid against the schema/,
      ],
      [
        'fails',
        'hosts: [{ valueOf: 1 }, { valueOf: 1 }]',
        { uniqueItems: true },
        /^The portal cannot check the values/,
      ],
      [
        'leaves a rule out',
        'hosts: a',
        { format: 'email' },
        /^No mismatch with the schema of 1\.1\.0 found\. Some/,
      ],
      [
        'cannot read the defaults',
        'hosts: &x [*x]',
        {},
        /^The portal cannot check the values/,
      ],
    ])('keeps the step when the check %s', async (_, defaults, hosts, said) => {
      mockChartFiles = {
        values: async () => ({ hasValues: true, values: defaults }),
        schema: async () => ({
          hasSchema: true,
          schema: {
            $schema: 'http://json-schema.org/draft-07/schema#',
            properties: { hosts },
          },
          compiles: true,
        }),
      };
      const user = userEvent.setup();
      await renderPage();
      await toConfiguration(user);
      expect(await screen.findByText(said)).toBeInTheDocument();
      await user.type(await valuesEditor(), 'other: 1');
      await user.click(screen.getByRole('button', { name: 'Review' }));
      expect(
        await screen.findByRole('heading', { name: 'Review and deploy' }),
      ).toBeInTheDocument();
    });

    it('says a chart ships no values.yaml, and checks against the schema all the same', async () => {
      mockChartFiles.values = async () => ({ hasValues: false, values: '' });
      const user = userEvent.setup();
      await renderPage();
      await toConfiguration(user);
      expect(await screen.findByText(/^Valid against/)).toBeInTheDocument();
      await user.click(screen.getByRole('tab', { name: 'Defaults' }));
      expect(
        await screen.findByText(/ships no values\.yaml/),
      ).toBeInTheDocument();
    });

    it('reads a file that failed again, and goes on without it', async () => {
      const schema = jest
        .fn()
        .mockRejectedValueOnce(new Error('registry answered 503'))
        .mockResolvedValue({ hasSchema: true, schema: SCHEMA, compiles: true });
      mockChartFiles.schema = schema;
      const user = userEvent.setup();
      await renderPage();
      await toConfiguration(user);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent("Could not read the chart's schema");
      expect(alert).toHaveTextContent('registry answered 503');
      await user.type(await valuesEditor(), 'replicaCount: 2');
      await user.click(
        within(alert).getByRole('button', { name: 'Try again' }),
      );
      expect(await screen.findByText(/^Valid against/)).toBeInTheDocument();
      expect(await valuesEditor()).toHaveValue('replicaCount: 2');
    });

    it('keeps the values with a change of version, and drops the late schema of the one before', async () => {
      let answerLate = () => {};
      mockChartFiles.schema = (_, version) =>
        version === '1.1.0'
          ? new Promise(resolve => {
              answerLate = () =>
                resolve({
                  version,
                  hasSchema: true,
                  schema: { required: ['late'] },
                  compiles: true,
                });
            })
          : Promise.resolve({
              version,
              hasSchema: true,
              schema: SCHEMA,
              compiles: true,
            });
      const user = userEvent.setup();
      await renderPage();
      await toConfiguration(user);
      expect(
        await screen.findByText("Reading the chart's schema…"),
      ).toBeInTheDocument();
      await user.type(await valuesEditor(), 'replicaCount: 2');
      await openSecretValues(user);
      await user.type(
        screen.getByRole('textbox', { name: 'Secret values' }),
        'password: hunter2',
      );

      await chooseOnVersion(user, /Version/, /1\.0\.0/);
      expect(await valuesEditor()).toHaveValue('replicaCount: 2');
      expect(
        screen.getByRole('textbox', { name: 'Secret values' }),
      ).toHaveValue('password: hunter2');
      expect(
        await screen.findByText('Valid against the schema of 1.0.0.'),
      ).toBeInTheDocument();
      await act(async () => answerLate());
      expect(
        screen.getByText('Valid against the schema of 1.0.0.'),
      ).toBeInTheDocument();
      expect(screen.queryByText(/late/)).not.toBeInTheDocument();
    });

    it('keeps the values and the secret values with a change of environment and cluster', async () => {
      mockOffers = offered([CHART], () => ['inst-1']);
      const user = userEvent.setup();
      const { callTool } = await renderPage();
      await toConfiguration(user);
      await user.type(await valuesEditor(), 'replicaCount: 2');
      await openSecretValues(user);
      await user.type(
        screen.getByRole('textbox', { name: 'Secret values' }),
        'password: hunter2',
      );

      // Another environment is preselected: the cluster is chosen again.
      answerOffers(offered([CHART], () => ['inst-2']));
      await user.click(
        await screen.findByRole('button', {
          name: /Choose a workload cluster\s*Workload cluster/,
        }),
      );
      await user.click(await screen.findByRole('option', { name: /wc1/ }));
      await user.click(screen.getByRole('button', { name: 'Next' }));
      expect(await valuesEditor()).toHaveValue('replicaCount: 2');
      await user.click(screen.getByRole('button', { name: 'Review' }));
      await screen.findByRole('heading', { name: 'Review and deploy' });
      const check = callTool.mock.calls.find(
        ([name]) => name === 'x_cluster-manager_check_app_deployment',
      )!;
      expect(check[1]).toMatchObject({
        values: 'replicaCount: 2',
        secretValues: 'password: hunter2',
      });
    });

    it('starts another chart without the values of the one before, and never sends it the secret values', async () => {
      mockCharts = [CHART, UNLISTED];
      mockOffers = offered(mockCharts, () => ['inst-1']);
      const user = userEvent.setup();
      const { callTool } = await renderPage();
      await toConfiguration(user);
      await user.type(await valuesEditor(), 'replicaCount: 2');
      await openSecretValues(user);
      await user.type(
        screen.getByRole('textbox', { name: 'Secret values' }),
        'password: hunter2',
      );

      await chooseOnVersion(user, /Chart/, /charts\.example\.org/);
      expect(await valuesEditor()).toHaveValue('');
      await user.click(screen.getByRole('button', { name: 'Review' }));
      await screen.findByRole('heading', { name: 'Review and deploy' });
      const check = callTool.mock.calls.find(
        ([name]) => name === 'x_cluster-manager_check_app_deployment',
      )!;
      expect(check[1]).not.toHaveProperty('values');
      expect(check[1]).not.toHaveProperty('secretValues');

      // Back on the first chart its values are there; the secret ones are gone.
      await user.click(screen.getByRole('button', { name: 'Back' }));
      await valuesEditor();
      await chooseOnVersion(user, /Chart/, /giantswarm\/loki/);
      expect(await valuesEditor()).toHaveValue('replicaCount: 2');
      await openSecretValues(user);
      expect(
        screen.getByRole('textbox', { name: 'Secret values' }),
      ).toHaveValue('');
    });

    it('goes on without a check where the defaults are aliases of aliases', async () => {
      mockChartFiles.values = async () => ({
        hasValues: true,
        values: `a0: &a0 [x]\n${Array.from({ length: 40 }, (_, n) => `a${n + 1}: &a${n + 1} [*a${n}, *a${n}]`).join('\n')}`,
      });
      const user = userEvent.setup();
      await renderPage();
      await toConfiguration(user);
      expect(
        await screen.findByText(/^The portal cannot check the values/),
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Review' }));
      expect(
        await screen.findByRole('heading', { name: 'Review and deploy' }),
      ).toBeInTheDocument();
    });

    it('asks for nothing while no version is known, and goes on', async () => {
      mockVersions = [];
      const user = userEvent.setup();
      const { callTool } = await renderPage();
      await screen.findByRole('heading', { name: 'Choose the version' });
      await user.click(screen.getByRole('button', { name: /^Advanced/ }));
      await user.type(
        screen.getByRole('textbox', { name: /Version range/ }),
        '>=1.0.0-0',
      );
      await toConfiguration(user);
      for (const tab of ['Values', 'Defaults', 'Schema']) {
        await user.click(screen.getByRole('tab', { name: tab }));
        expect(
          await within(screen.getByRole('tabpanel')).findByText(
            /^No version of this chart is known yet/,
          ),
        ).toBeVisible();
        expect(
          screen.queryByRole('button', { name: 'Try again' }),
        ).not.toBeInTheDocument();
      }
      expect(
        callTool.mock.calls.filter(([name]) => /get_chart/.test(name)),
      ).toEqual([]);

      await user.click(screen.getByRole('tab', { name: 'Values' }));
      await user.type(await valuesEditor(), 'replicaCount: 2');
      await user.click(screen.getByRole('button', { name: 'Review' }));
      expect(
        await screen.findByRole('heading', { name: 'Review and deploy' }),
      ).toBeInTheDocument();
    });

    it('asks before Cancel discards the values of another chart', async () => {
      mockCharts = [CHART, UNLISTED];
      // Another environment deploys the second: the cluster goes too.
      mockOffers = offered(mockCharts, chart =>
        chart === CHART ? ['inst-1'] : ['inst-2'],
      );
      const user = userEvent.setup();
      await renderPage();
      await toConfiguration(user);
      await user.type(await valuesEditor(), 'replicaCount: 2');
      await user.click(screen.getByRole('button', { name: 'Back' }));
      await user.click(await screen.findByRole('button', { name: 'Back' }));
      await user.click(await screen.findByRole('button', { name: /Chart/ }));
      await user.click(
        await screen.findByRole('option', { name: /charts\.example\.org/ }),
      );
      await user.click(screen.getByRole('link', { name: 'Cancel' }));
      expect(
        await screen.findByRole('button', { name: 'Discard changes' }),
      ).toBeInTheDocument();
    });

    it('sends the secret values as written and never shows them again', async () => {
      const user = userEvent.setup();
      const { callTool, analyticsApi } = await renderPage();
      await toConfiguration(user);
      await openSecretValues(user);
      // A value the schema refuses is named by its path alone.
      await user.type(
        screen.getByRole('textbox', { name: 'Secret values' }),
        'password: 90210',
      );
      const mismatch = await screen.findByText(/a secret value does not match/);
      expect(mismatch).toHaveTextContent(
        '/password: a secret value does not match the schema (not shown)',
      );
      const editor = screen.getByRole('textbox', { name: 'Secret values' });
      await user.clear(editor);
      await user.type(editor, 'password: hunter2 # why');
      await user.click(screen.getByRole('button', { name: 'Review' }));
      await screen.findByRole('heading', { name: 'Review and deploy' });
      expect(
        screen.getByText(/^The secret values go into a Secret/),
      ).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent('hunter2');

      await user.click(screen.getByRole('button', { name: 'Back' }));
      expect(
        await screen.findByText(
          'Secret values are set. They are not shown again.',
        ),
      ).toBeInTheDocument();
      expect(document.body.innerHTML).not.toContain('hunter2');

      // They still go with the write; the approval shows them hidden.
      await user.click(screen.getByRole('button', { name: 'Review' }));
      await user.click(await screen.findByRole('button', { name: 'Deploy' }));
      const approve = await screen.findByRole('button', { name: 'Approve' });
      expect(document.body.innerHTML).not.toContain('hunter2');
      await user.click(approve);
      await screen.findByRole('heading', { name: /^App inst-1/ });
      const write = callTool.mock.calls.find(
        ([name]) => name === 'x_cluster-manager_deploy_app',
      )!;
      expect(write[1].secretValues).toBe('password: hunter2 # why');
      expect(
        JSON.stringify(analyticsApi.captureEvent.mock.calls),
      ).not.toContain('hunter2');
      expect(JSON.stringify({ ...localStorage })).not.toContain('hunter2');
      expect(JSON.stringify({ ...sessionStorage })).not.toContain('hunter2');
    });

    it('clears secret values that are not shown any more', async () => {
      const user = userEvent.setup();
      const { callTool } = await renderPage();
      await toConfiguration(user);
      await openSecretValues(user);
      await user.type(
        screen.getByRole('textbox', { name: 'Secret values' }),
        'password: hunter2',
      );
      await user.click(screen.getByRole('button', { name: 'Review' }));
      await screen.findByRole('heading', { name: 'Review and deploy' });
      await user.click(screen.getByRole('button', { name: 'Back' }));
      await user.click(
        await screen.findByRole('button', { name: 'Clear secret values' }),
      );
      expect(
        screen.getByRole('textbox', { name: 'Secret values' }),
      ).toHaveValue('');
      await user.click(screen.getByRole('button', { name: 'Review' }));
      await screen.findByRole('heading', { name: 'Review and deploy' });
      const checks = callTool.mock.calls.filter(
        ([name]) => name === 'x_cluster-manager_check_app_deployment',
      );
      expect(checks).toHaveLength(2);
      expect(checks[1][1]).not.toHaveProperty('secretValues');
    });

    it('opens Secret values that are no YAML on Review, without quoting them', async () => {
      const user = userEvent.setup();
      const { callTool } = await renderPage();
      await toConfiguration(user);
      await openSecretValues(user);
      await user.type(
        screen.getByRole('textbox', { name: 'Secret values' }),
        'password: *hunter2',
      );
      await openSecretValues(user);
      expect(
        screen.queryByRole('textbox', { name: 'Secret values' }),
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Review' }));
      expect(
        await screen.findByText(
          'The secret values are no valid YAML at line 1, column 12.',
        ),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(
          screen.getByRole('textbox', { name: 'Secret values' }),
        ).toHaveFocus(),
      );
      expect(
        screen.getByRole('textbox', { name: 'Secret values' }),
      ).toHaveAccessibleDescription(/^The secret values are no valid YAML/);
      expect(callTool).not.toHaveBeenCalledWith(
        'x_cluster-manager_check_app_deployment',
        expect.anything(),
        expect.anything(),
      );
    });
  });
});
