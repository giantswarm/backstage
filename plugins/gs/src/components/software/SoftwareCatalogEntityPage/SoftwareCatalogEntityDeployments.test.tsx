import { renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Entity } from '@backstage/catalog-model';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import {
  type MockedLayout,
  mockDesktopLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';
import type { DeploymentData } from '../../deployments/DeploymentsDataProvider';
import type { UnlistedInstallation } from '../../clusters/ClustersDataProvider';
import type { SoftwareAppsStatus } from '../SoftwareAppsProvider';
import { type SoftwareLinks, SoftwareLinksProvider } from '../SoftwareLinks';
import {
  SoftwareCatalogEntityDeployments,
  useEntityDeploymentsCount,
} from './SoftwareCatalogEntityDeployments';

function app(
  name: string,
  chartName: string | undefined,
  data: Partial<DeploymentData> = {},
): DeploymentData {
  return {
    installationName: 'meadow',
    kind: 'helmrelease',
    clusterName: 'thyme-juniper',
    name,
    namespace: 'org-fern',
    version: '1.0.0',
    attemptedVersion: '1.0.0',
    status: 'successful',
    apiVersion: 'helm.toolkit.fluxcd.io/v2',
    chartName,
    ...data,
  };
}

function chartEntity(charts?: string[]): Entity {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'Component',
    metadata: {
      name: 'observability-charts',
      tags: ['helmchart'],
      annotations: charts
        ? {
            'giantswarm.io/helmcharts': charts
              .map(chart => `gsoci.azurecr.io/charts/giantswarm/${chart}`)
              .join(','),
          }
        : {},
    },
  };
}

let mockEntity: Entity;
let mockData: DeploymentData[];
let mockUnlisted: UnlistedInstallation[];
let mockIncomplete: UnlistedInstallation[];
let mockStatus: SoftwareAppsStatus;

jest.mock('./CurrentCatalogEntity', () => ({
  useCurrentCatalogEntity: () => ({ entity: mockEntity }),
}));
jest.mock('../../deployments/DeploymentsDataProvider', () => ({
  useDeploymentsData: () => ({
    data: mockData,
    unlistedInstallations: mockUnlisted,
    incompleteInstallations: mockIncomplete,
    isLoading: false,
    retry: jest.fn(),
  }),
}));
jest.mock('../SoftwareAppsProvider', () => ({
  useSoftwareAppsState: () => ({
    status: mockStatus,
    installations: ['meadow', 'tarragon'],
    retryInstallations: jest.fn(),
    visibleColumns: [],
    setVisibleColumns: jest.fn(),
  }),
}));
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useClusterAccessStatus: () => [],
  useSignInAgain: () => jest.fn(),
}));

const LINKS: SoftwareLinks = {
  software: '/software',
  apps: '/software/apps',
  app: address => `/software/apps/${address.installationName}/${address.name}`,
  catalog: '/software/catalog',
  entity: () => '/software/catalog/x',
};

const ROWS = [
  app('loki', 'loki', { status: 'failed' }),
  app('grafana-agent', 'grafana-agent'),
  app('blackbox-exporter', 'prometheus-blackbox-exporter', {
    installationName: 'tarragon',
  }),
  app('kyverno', 'kyverno', { kind: 'app' }),
  app('payments-api', undefined, { kind: 'deployment' }),
];

function render() {
  return renderInTestApp(
    <SoftwareLinksProvider links={LINKS}>
      <SoftwareCatalogEntityDeployments />
    </SoftwareLinksProvider>,
  );
}

const headers = () =>
  screen.getAllByRole('columnheader').map(header => header.textContent ?? '');
const names = () =>
  screen.getAllByRole('rowheader').map(cell => cell.textContent ?? '');

describe('SoftwareCatalogEntityDeployments', () => {
  let layout: MockedLayout;

  beforeEach(() => {
    layout = mockDesktopLayout();
    window.localStorage.clear();
    mockData = ROWS;
    mockUnlisted = [];
    mockIncomplete = [];
    mockStatus = 'ready';
  });

  afterEach(() => layout.restore());

  it('lists the rows of one chart with the Apps list’s columns but Component', async () => {
    mockEntity = chartEntity(['loki']);
    await render();
    expect(names()).toEqual(['loki']);
    expect(headers()).toEqual([
      'Name',
      'Status',
      'Environment',
      'Cluster',
      'Namespace',
      'Kind',
      'Version',
      'Updated',
    ]);
    expect(screen.getByRole('link', { name: 'loki' })).toHaveAttribute(
      'href',
      '/software/apps/meadow/loki',
    );
  });

  it('lists the rows of several charts with a Chart column and a Chart filter', async () => {
    mockEntity = chartEntity([
      'loki',
      'grafana-agent',
      'prometheus-blackbox-exporter',
    ]);
    await render();
    expect(names()).toEqual(['blackbox-exporter', 'grafana-agent', 'loki']);
    expect(headers()).toContain('Chart');
    expect(headers()).not.toContain('Component');

    await userEvent.click(
      screen.getByRole('button', { name: /Filter by chart/i }),
    );
    await userEvent.click(await screen.findByRole('option', { name: /^loki/ }));
    await userEvent.keyboard('{Escape}');
    expect(names()).toEqual(['loki']);
  });

  it('offers no Component in the picker, and Chart only for several charts', async () => {
    mockEntity = chartEntity(['loki']);
    await render();
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }));
    const picker = await screen.findByRole('group', { name: 'Columns' });
    expect(
      within(picker).queryByRole('checkbox', { name: 'Component' }),
    ).toBeNull();
    expect(
      within(picker).queryByRole('checkbox', { name: 'Chart' }),
    ).toBeNull();
    expect(
      within(picker).getByRole('checkbox', { name: 'Source' }),
    ).toBeInTheDocument();
  });

  it('matches a workload only Mimir reports by its name', async () => {
    mockEntity = chartEntity(['payments-api']);
    await render();
    expect(names()).toEqual(['payments-api']);
  });

  it('says where the charts run nowhere', async () => {
    mockEntity = chartEntity(['metrics-exporter']);
    await render();
    expect(screen.getByText('Not deployed')).toBeInTheDocument();
    expect(
      screen.getByText(
        'None of your environments runs the chart metrics-exporter.',
      ),
    ).toBeInTheDocument();
  });

  it('says so where no environment has an app', async () => {
    mockStatus = 'empty';
    mockData = [];
    mockEntity = chartEntity(['loki', 'redis']);
    await render();
    expect(
      screen.getByText(
        'None of your environments runs one of the charts loki or redis.',
      ),
    ).toBeInTheDocument();
  });

  it('names an environment that did not answer above the rows of the others', async () => {
    mockUnlisted = [{ installation: 'tarragon', reason: 'timeout' }];
    mockEntity = chartEntity(['loki']);
    await render();
    expect(screen.getByText(/tarragon/)).toBeInTheDocument();
    expect(names()).toEqual(['loki']);
  });

  it('says nothing was found in what could be read, below the environment that did not answer', async () => {
    mockUnlisted = [{ installation: 'tarragon', reason: 'timeout' }];
    mockEntity = chartEntity(['metrics-exporter']);
    await render();
    expect(screen.getByText(/tarragon/)).toBeInTheDocument();
    expect(
      screen.getByText('Not found in what could be read'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Not deployed')).not.toBeInTheDocument();
  });

  it('does not say Not deployed where an environment’s OCI charts could not be read', async () => {
    mockIncomplete = [{ installation: 'tarragon', reason: 'timeout' }];
    mockEntity = chartEntity(['metrics-exporter']);
    await render();
    expect(screen.getByText(/OCI chart/)).toBeInTheDocument();
    expect(
      screen.getByText('Not found in what could be read'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Not deployed')).not.toBeInTheDocument();
  });

  it('names the chart a workload only Mimir reports was matched to, in the Chart column and filter', async () => {
    mockData = [
      ...ROWS,
      app('payments', undefined, {
        kind: 'deployment',
        kubeLabels: { 'app.kubernetes.io/name': 'payments-api' },
      }),
    ];
    mockEntity = chartEntity(['loki', 'payments-api']);
    await render();
    expect(names()).toEqual(['loki', 'payments', 'payments-api']);
    const chartColumn = headers().indexOf('Chart');
    const chartOf = (name: string) =>
      within(
        screen
          .getByRole('rowheader', { name })
          .closest('[role=row]') as HTMLElement,
      ).getAllByRole('gridcell')[chartColumn - 1].textContent;
    expect(chartOf('payments')).toBe('payments-api');
    expect(chartOf('payments-api')).toBe('payments-api');

    await userEvent.click(
      screen.getByRole('button', { name: /Filter by chart/i }),
    );
    await userEvent.click(
      await screen.findByRole('option', { name: /^payments-api/ }),
    );
    await userEvent.keyboard('{Escape}');
    expect(names()).toEqual(['payments', 'payments-api']);
  });

  it('says the apps could not be read where no environment answered', async () => {
    mockUnlisted = [
      { installation: 'meadow', reason: 'timeout' },
      { installation: 'tarragon', reason: 'timeout' },
    ];
    mockData = [app('payments-api', undefined, { kind: 'deployment' })];
    mockEntity = chartEntity(['loki']);
    await render();
    expect(screen.getByText('Could not read your apps')).toBeInTheDocument();
    expect(screen.queryByText('Not deployed')).not.toBeInTheDocument();
  });

  it('says so where the entity names no chart', async () => {
    mockEntity = chartEntity();
    await render();
    expect(screen.getByText('No chart named')).toBeInTheDocument();
  });
});

describe('useEntityDeploymentsCount', () => {
  const count = () =>
    renderHook(() => useEntityDeploymentsCount(mockEntity)).result.current;

  beforeEach(() => {
    mockData = ROWS;
    mockUnlisted = [];
    mockIncomplete = [];
    mockStatus = 'ready';
    mockEntity = chartEntity(['loki', 'grafana-agent']);
  });

  it('counts the rows once read, and loads until then', () => {
    expect(count()).toBe(2);
    mockStatus = 'loading';
    expect(count()).toBe('loading');
  });

  it('is left out where the apps could not be read', () => {
    mockStatus = 'failed';
    expect(count()).toBeUndefined();
    mockStatus = 'session-ended';
    expect(count()).toBeUndefined();
  });

  it('is left out where none was found but an environment did not answer', () => {
    mockUnlisted = [{ installation: 'tarragon', reason: 'timeout' }];
    expect(count()).toBe(2);
    mockEntity = chartEntity(['metrics-exporter']);
    expect(count()).toBeUndefined();
  });

  it('is left out where none was found but an environment’s OCI charts could not be read', () => {
    mockIncomplete = [{ installation: 'tarragon', reason: 'timeout' }];
    mockEntity = chartEntity(['metrics-exporter']);
    expect(count()).toBeUndefined();
  });

  it('is left out for an entity that names no chart', () => {
    mockEntity = chartEntity();
    expect(count()).toBeUndefined();
  });
});
