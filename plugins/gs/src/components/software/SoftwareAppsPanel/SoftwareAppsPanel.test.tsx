import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import {
  type MockedLayout,
  mockDesktopLayout,
  mockPhoneLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';
import type { DeploymentData } from '../../deployments/DeploymentsDataProvider';
import type { UnlistedInstallation } from '../../clusters/ClustersDataProvider';
import type { SoftwareAppsStatus } from '../SoftwareAppsProvider';
import { type SoftwareLinks, SoftwareLinksProvider } from '../SoftwareLinks';
import { SoftwareAppsPanel } from './SoftwareAppsPanel';
import {
  DEFAULT_SOFTWARE_APP_COLUMNS,
  type SoftwareAppColumn,
} from './softwareAppColumns';

function app(name: string, data: Partial<DeploymentData> = {}): DeploymentData {
  return {
    installationName: 'meadow',
    kind: 'app',
    clusterName: 'alder-birch',
    clusterType: 'workload',
    name,
    namespace: 'org-fern',
    version: '1.2.0',
    attemptedVersion: '1.2.0',
    status: 'successful',
    updated: '2026-01-02T00:00:00Z',
    apiVersion: 'application.giantswarm.io/v1alpha1',
    chartName: name,
    sourceKind: 'Catalog',
    sourceName: 'giantswarm',
    ...data,
  };
}

let mockData: DeploymentData[];
let mockUnlisted: UnlistedInstallation[];
let mockIncomplete: UnlistedInstallation[];
let mockStatus: SoftwareAppsStatus;
let mockVisible: SoftwareAppColumn[];
const mockSetVisible = jest.fn();
const mockRetry = jest.fn();
const mockRetryInstallations = jest.fn();

jest.mock('../../deployments/DeploymentsDataProvider', () => ({
  useDeploymentsData: () => ({
    data: mockData,
    unlistedInstallations: mockUnlisted,
    incompleteInstallations: mockIncomplete,
    isLoading: false,
    retry: mockRetry,
  }),
}));
jest.mock('../SoftwareAppsProvider', () => ({
  useSoftwareAppsState: () => ({
    status: mockStatus,
    installationsError: new Error('the backend answered 500'),
    installations: ['meadow', 'fennel'],
    retryInstallations: mockRetryInstallations,
    visibleColumns: mockVisible,
    setVisibleColumns: mockSetVisible,
  }),
}));
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useClusterAccessStatus: () => [],
  useSignInAgain: () => jest.fn(),
}));

const apps = [
  app('grafana-agent', {
    kind: 'helmrelease',
    sourceKind: 'HelmRepository',
    sourceName: 'grafana',
    status: 'pending',
    version: '0.4.1',
    attemptedVersion: '0.5.0',
  }),
  app('cert-manager', { clusterName: 'meadow', clusterType: 'management' }),
  app('ingress-nginx', { installationName: 'fennel', status: 'failed' }),
  app('payments-api', {
    kind: 'deployment',
    status: 'suspended',
    version: '',
    attemptedVersion: '',
    sourceKind: undefined,
    sourceName: undefined,
    chartName: undefined,
    replicaStatus: { desired: 0, ready: 0 },
  }),
  app('loki', { kind: 'helmrelease', labels: ['team: atlas'] }),
  app('kyverno', {
    version: '3.1.0',
    attemptedVersion: '3.1.0',
    labels: ['team: shield'],
  }),
  app('external-dns', { namespace: 'kube-system' }),
  app('zot', {
    kind: 'statefulset',
    replicaStatus: { desired: 3, ready: 2 },
    status: 'pending',
  }),
];

function headers(): string[] {
  return screen
    .getAllByRole('columnheader')
    .map(header => header.textContent ?? '');
}

function names(): string[] {
  return screen.getAllByRole('rowheader').map(cell => cell.textContent ?? '');
}

describe('SoftwareAppsPanel', () => {
  let layout: MockedLayout;

  beforeEach(() => {
    layout = mockDesktopLayout();
    mockData = apps;
    mockUnlisted = [];
    mockIncomplete = [];
    mockStatus = 'ready';
    mockVisible = [...DEFAULT_SOFTWARE_APP_COLUMNS];
    jest.clearAllMocks();
  });

  afterEach(() => layout.restore());

  it('lists every app by name with the legacy list’s default columns but Component', async () => {
    await renderInTestApp(<SoftwareAppsPanel />);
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
    expect(names()).toEqual([
      'cert-manager',
      'external-dns',
      'grafana-agent',
      'ingress-nginx',
      'kyverno',
      'loki',
      'payments-api',
      'zot',
    ]);
  });

  it('draws no link without the section’s links', async () => {
    await renderInTestApp(<SoftwareAppsPanel />);
    expect(
      within(screen.getByRole('grid')).queryAllByRole('link'),
    ).toHaveLength(0);
  });

  describe('with the section’s links', () => {
    const links: SoftwareLinks = {
      software: '/software',
      apps: '/software/apps',
      app: address =>
        'cluster' in address
          ? `/software/apps/${address.installationName}/${address.kind}/${address.cluster}/${address.namespace}/${address.name}`
          : `/software/apps/${address.installationName}/${address.kind}/${address.namespace}/${address.name}`,
    };
    const render = () =>
      renderInTestApp(
        <SoftwareLinksProvider links={links}>
          <SoftwareAppsPanel />
        </SoftwareLinksProvider>,
      );

    it('links each name to its app’s page, by its resource or its workload’s cluster', async () => {
      await render();
      expect(
        screen.getByRole('link', { name: 'grafana-agent' }),
      ).toHaveAttribute(
        'href',
        '/software/apps/meadow/helmrelease/org-fern/grafana-agent',
      );
      expect(
        screen.getByRole('link', { name: 'payments-api' }),
      ).toHaveAttribute(
        'href',
        '/software/apps/meadow/deployment/alder-birch/org-fern/payments-api',
      );
      // The name is each row's one link.
      expect(
        within(screen.getByRole('grid')).getAllByRole('link'),
      ).toHaveLength(apps.length);
    });

    it('opens a row’s app on a click elsewhere in the row', async () => {
      await renderInTestApp(
        <Routes>
          <Route
            path="/"
            element={
              <SoftwareLinksProvider links={links}>
                <SoftwareAppsPanel />
              </SoftwareLinksProvider>
            }
          />
          <Route
            path="/software/apps/meadow/app/kube-system/external-dns"
            element={<p>The page of external-dns</p>}
          />
        </Routes>,
      );
      const row = screen
        .getByRole('rowheader', { name: 'external-dns' })
        .closest('[role=row]') as HTMLElement;
      await userEvent.click(within(row).getByText('kube-system'));
      expect(
        await screen.findByText('The page of external-dns'),
      ).toBeInTheDocument();
    });

    it('links each stacked row at phone width', async () => {
      layout.restore();
      layout = mockPhoneLayout();
      await render();
      expect(screen.getByRole('link', { name: /zot/ })).toHaveAttribute(
        'href',
        '/software/apps/meadow/statefulset/alder-birch/org-fern/zot',
      );
    });
  });

  it('says each state and kind in words', async () => {
    await renderInTestApp(<SoftwareAppsPanel />);
    const row = (name: string) =>
      screen.getByRole('rowheader', { name }).closest('[role=row]')!;
    expect(row('ingress-nginx')).toHaveTextContent('Failed');
    expect(row('payments-api')).toHaveTextContent('Suspended');
    expect(row('payments-api')).toHaveTextContent('Deployment');
    expect(row('grafana-agent')).toHaveTextContent('HelmRelease');
    expect(row('grafana-agent')).toHaveTextContent('Attempted 0.5.0');
    expect(row('grafana-agent')).not.toHaveTextContent('Last attempted');
    expect(
      within(row('grafana-agent') as HTMLElement).getByTitle(
        'Attempted version: 0.5.0',
      ),
    ).toBeInTheDocument();
  });

  it('sorts by a header and reverses on a second press', async () => {
    await renderInTestApp(<SoftwareAppsPanel />);
    await userEvent.click(screen.getByRole('columnheader', { name: /Status/ }));
    // Failed, Pending, Suspended, Successful; ties by name.
    expect(names().slice(0, 5)).toEqual([
      'ingress-nginx',
      'grafana-agent',
      'zot',
      'payments-api',
      'cert-manager',
    ]);
    await userEvent.click(screen.getByRole('columnheader', { name: /Status/ }));
    expect(names().slice(0, 5)).toEqual([
      'cert-manager',
      'external-dns',
      'kyverno',
      'loki',
      'payments-api',
    ]);
    expect(names()[names().length - 1]).toBe('ingress-nginx');
  });

  it('sorts versions as versions, rows without one last', async () => {
    await renderInTestApp(<SoftwareAppsPanel />);
    await userEvent.click(
      screen.getByRole('columnheader', { name: /Version/ }),
    );
    expect(names()[0]).toBe('grafana-agent');
    expect(names()[names().length - 1]).toBe('payments-api');
  });

  it('offers the legacy list’s filters as dropdowns, and the search', async () => {
    await renderInTestApp(<SoftwareAppsPanel />);
    expect(
      screen.getByRole('searchbox', { name: 'Search apps' }),
    ).toBeInTheDocument();
    for (const field of [
      'environment',
      'cluster',
      'cluster type',
      'namespace',
      'kind',
      'status',
      'version',
      'label',
    ]) {
      expect(
        screen.getByRole('button', {
          // "cluster" and not "cluster type"
          name: new RegExp(`Filter by ${field}(?! type)`, 'i'),
        }),
      ).toBeInTheDocument();
    }
  });

  it('narrows the list by a dropdown and clears it again', async () => {
    await renderInTestApp(<SoftwareAppsPanel />);
    await userEvent.click(
      screen.getByRole('button', { name: /Filter by environment/i }),
    );
    await userEvent.click(
      await screen.findByRole('option', { name: /fennel/ }),
    );
    await userEvent.keyboard('{Escape}');
    expect(names()).toEqual(['ingress-nginx']);
  });

  it('searches by the start of words, and says when nothing matches', async () => {
    await renderInTestApp(<SoftwareAppsPanel />);
    const search = screen.getByRole('searchbox', { name: 'Search apps' });
    await userEvent.type(search, 'graf');
    expect(names()).toEqual(['grafana-agent']);
    await userEvent.clear(search);
    await userEvent.type(search, 'xyz');
    expect(screen.getByText('No apps match “xyz”.')).toBeInTheDocument();
  });

  it('shows the columns a person chose and saves a change from the picker', async () => {
    mockVisible = ['status', 'replicas'];
    await renderInTestApp(<SoftwareAppsPanel />);
    expect(headers()).toEqual(['Name', 'Status', 'Replicas']);
    expect(
      screen.getByRole('rowheader', { name: 'zot' }).closest('[role=row]'),
    ).toHaveTextContent('2 of 3');

    await userEvent.click(screen.getByRole('button', { name: 'Columns' }));
    const picker = await screen.findByRole('group', { name: 'Columns' });
    expect(
      within(picker).getByRole('checkbox', { name: 'Name' }),
    ).toBeDisabled();
    await userEvent.click(
      within(picker).getByRole('checkbox', { name: 'Source' }),
    );
    expect(mockSetVisible).toHaveBeenLastCalledWith(
      expect.arrayContaining(['status', 'replicas', 'source']),
    );
  });

  it('offers every column in the picker, Component and Chart among them', async () => {
    await renderInTestApp(<SoftwareAppsPanel />);
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }));
    const picker = await screen.findByRole('group', { name: 'Columns' });
    expect(
      within(picker)
        .getAllByRole('checkbox')
        .map(
          box =>
            box.getAttribute('aria-label') ?? box.closest('label')?.textContent,
        ),
    ).toEqual([
      'Name',
      'Status',
      'Environment',
      'Cluster',
      'Cluster type',
      'Namespace',
      'Kind',
      'Component',
      'Chart',
      'Source',
      'Version',
      'Replicas',
      'Updated',
    ]);
  });

  it('names the environments it could not read above the list', async () => {
    mockUnlisted = [{ installation: 'tarragon', reason: 'timeout' }];
    await renderInTestApp(<SoftwareAppsPanel />);
    expect(screen.getByText(/tarragon/)).toBeInTheDocument();
    expect(names()).toHaveLength(apps.length);
  });

  it('names the environments whose OCI repositories it could not read, and what that leaves out', async () => {
    mockIncomplete = [{ installation: 'fennel', reason: 'Access forbidden' }];
    await renderInTestApp(<SoftwareAppsPanel />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'The OCI repositories could not be read on fennel',
    );
    expect(alert).toHaveTextContent('Access forbidden');
    expect(alert).toHaveTextContent(
      'listed without their chart, replicas and component',
    );
    expect(names()).toHaveLength(apps.length);
  });

  it('answers with the failure when nothing could be read', async () => {
    mockStatus = 'failed';
    mockData = [];
    mockUnlisted = [{ installation: 'tarragon', reason: 'timeout' }];
    await renderInTestApp(<SoftwareAppsPanel />);
    expect(screen.getByText('Could not read your apps')).toBeInTheDocument();
  });

  it('says when there are no apps', async () => {
    mockStatus = 'empty';
    mockData = [];
    await renderInTestApp(<SoftwareAppsPanel />);
    expect(screen.getByText('No apps yet')).toBeInTheDocument();
  });

  it('says it is reading while it reads', async () => {
    mockStatus = 'loading';
    await renderInTestApp(<SoftwareAppsPanel />);
    expect(await screen.findByText('Reading apps…')).toBeInTheDocument();
  });

  it('offers to read the environments again when they could not be listed', async () => {
    mockStatus = 'installations-failed';
    await renderInTestApp(<SoftwareAppsPanel />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRetryInstallations).toHaveBeenCalled();
  });

  it('stacks the apps at phone width, without a column picker', async () => {
    layout.restore();
    layout = mockPhoneLayout();
    await renderInTestApp(<SoftwareAppsPanel />);
    expect(screen.getByRole('list', { name: 'Apps' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Columns' }),
    ).not.toBeInTheDocument();
  });

  describe('with more apps than one page', () => {
    const many = Array.from({ length: 120 }, (_, i) =>
      app(`app-${String(i + 1).padStart(3, '0')}`, {
        status: i < 5 ? 'failed' : 'successful',
      }),
    );

    it('shows 50 a page, with the range and first, previous, next and last', async () => {
      mockData = many;
      await renderInTestApp(<SoftwareAppsPanel />);
      expect(names()).toHaveLength(50);
      expect(names()[0]).toBe('app-001');
      expect(screen.getByText('1–50 of 120')).toBeInTheDocument();
      expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
      expect(names()[0]).toBe('app-051');
      expect(screen.getByText('51–100 of 120')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Last page' }));
      expect(names()).toHaveLength(20);
      expect(screen.getByText('101–120 of 120')).toBeInTheDocument();
    });

    it('opens the page the address names, and goes back to the first on a sort or search', async () => {
      mockData = many;
      await renderInTestApp(<SoftwareAppsPanel />, {
        initialRouteEntries: ['/?page=2'],
      });
      expect(names()[0]).toBe('app-051');

      await userEvent.click(
        screen.getByRole('columnheader', { name: /Status/ }),
      );
      expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
      expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
      await userEvent.type(
        screen.getByRole('searchbox', { name: 'Search apps' }),
        'app-0',
      );
      expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
      // 120 apps, re-rendered on every keystroke: past 5s on a busy CI runner.
    }, 20_000);

    it('shows no pager while the apps fit one page', async () => {
      await renderInTestApp(<SoftwareAppsPanel />);
      expect(
        screen.queryByRole('navigation', { name: 'Pages' }),
      ).not.toBeInTheDocument();
    });
  });
});
