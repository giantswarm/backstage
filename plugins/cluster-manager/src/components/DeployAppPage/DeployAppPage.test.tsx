import { renderInTestApp } from '@backstage/frontend-test-utils';
import { analyticsApiRef } from '@backstage/core-plugin-api';
import { mockApis, TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useParams } from 'react-router-dom';
import {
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

// Where the chart is offered and its versions are the hooks' own rules,
// tested with the fixture cluster-manager: here, one environment.
jest.mock('../../hooks/useAppDeploymentOffer', () => ({
  useDeployableEntity: (ref: string | undefined) => ({
    entity: ref ? { metadata: { name: 'loki', title: 'Loki' } } : undefined,
    notFound: !ref,
    charts: ref ? [CHART] : [],
    isLoading: false,
    error: null,
  }),
  useAppDeploymentOffer: () => ({
    installations: ['inst-1'],
    versions: undefined,
    failures: [],
    isLoading: false,
  }),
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
            modes: { apply: true, commit: false, commitTools: [] },
            tools: [
              'list_clusters',
              'list_chart_versions',
              'check_app_deployment',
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
          return result({ ...args, dryRun: true });
        case 'x_cluster-manager_deploy_app': {
          const action = await options?.approvalPage?.({ url: APPROVAL_URL });
          if (action !== 'accept') {
            throw new Error(
              'approval_declined: you declined x_cluster-manager_deploy_app; it did not run',
            );
          }
          return { ...result(args), dryRun: false };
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
      APPROVAL_URL,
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
});
