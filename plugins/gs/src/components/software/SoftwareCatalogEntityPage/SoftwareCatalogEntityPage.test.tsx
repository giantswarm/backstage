import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  renderInTestApp,
  TestApiProvider,
} from '@backstage/frontend-test-utils';
import { catalogApiRef } from '@backstage/plugin-catalog-react';
import type { CatalogApi } from '@backstage/catalog-client';
import { buildCatalogEntities } from '@giantswarm/backstage-plugin-gs-common/fixtures';
import { PageHeaderActionsProvider } from '@giantswarm/backstage-plugin-ui-react';
import {
  FixtureCatalogClient,
  fixtureEntitiesOf,
} from '../../../apis/catalog/fixtures/CatalogFixtureApi';
import { appDeploymentTemplateRouteRef } from '../../../routes';
import type { DeploymentData } from '../../deployments/DeploymentsDataProvider';
import { type SoftwareLinks, SoftwareLinksProvider } from '../SoftwareLinks';
import {
  SoftwareCatalogEntityRoute,
  type SoftwareCatalogEntityContent,
} from './SoftwareCatalogEntityPage';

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

// The legacy hook suspends in the new system's test app, which mounts no
// legacy routes; the classic catalog's link is all it gives the page.
jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useRouteRef:
    () =>
    ({
      kind,
      namespace,
      name,
    }: {
      kind: string;
      namespace: string;
      name: string;
    }) =>
      `/catalog/${namespace}/${kind}/${name}`,
}));

// The Software page's Apps provider, above every Software route, holds the
// apps the Deployments tab shows and counts: one workload of payments-api's
// chart, and an App of another chart.
const mockApps: DeploymentData[] = [
  {
    installationName: 'meadow',
    kind: 'deployment',
    clusterName: 'thyme-juniper',
    name: 'payments-api',
    namespace: 'payments',
    version: '1.18.0',
    attemptedVersion: '',
    status: 'successful',
    apiVersion: 'apps/v1',
  },
  {
    installationName: 'meadow',
    kind: 'app',
    clusterName: 'thyme-juniper',
    name: 'thyme-juniper-kyverno',
    namespace: 'org-bramble-heather',
    version: '3.1.0',
    attemptedVersion: '3.1.0',
    status: 'successful',
    apiVersion: 'application.giantswarm.io/v1alpha1',
    chartName: 'kyverno',
  },
];
jest.mock('../../deployments/DeploymentsDataProvider', () => ({
  useDeploymentsData: () => ({
    data: mockApps,
    unlistedInstallations: [],
    incompleteInstallations: [],
    isLoading: false,
    retry: jest.fn(),
  }),
}));
jest.mock('../SoftwareAppsProvider', () => ({
  useSoftwareAppsState: () => ({
    status: 'ready',
    installations: ['meadow'],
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

/** A script URL, built so the lint rule against writing one passes. */
const SCRIPT_URL = ['javascript', 'alert(1)'].join(':');

const LINKS: SoftwareLinks = {
  software: '/software',
  apps: '/software/apps',
  app: () => '/software/apps/x',
  catalog: '/software/catalog',
  entity: ref =>
    `/software/catalog/${ref.kind.toLowerCase()}/${ref.namespace}/${ref.name}`,
};

const ENTITIES = fixtureEntitiesOf(buildCatalogEntities());

function Path() {
  const { pathname, search } = useLocation();
  return <output aria-label="Path">{`${pathname}${search}`}</output>;
}

const CONTENT: SoftwareCatalogEntityContent = {
  renderApiDefinition: entity => (
    <p>{`Definition of ${entity.metadata.name}`}</p>
  ),
  renderGraph: (entity, onOpen) => (
    <button
      type="button"
      onClick={() =>
        onOpen({ kind: 'component', namespace: 'default', name: 'orders' })
      }
    >
      {`Graph of ${entity.metadata.name}`}
    </button>
  ),
};

async function renderPage(
  path: string,
  catalogApi: Partial<CatalogApi> = new FixtureCatalogClient({
    entities: ENTITIES,
  }),
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderInTestApp(
    <TestApiProvider apis={[[catalogApiRef, catalogApi as CatalogApi]]}>
      <QueryClientProvider client={client}>
        <PageHeaderActionsProvider>
          <SoftwareLinksProvider links={LINKS}>
            <Routes>
              <Route
                path="/software/catalog/:kind/*"
                element={<SoftwareCatalogEntityRoute {...CONTENT} />}
              />
              <Route path="/software/catalog" element={<p>The list</p>} />
            </Routes>
            <Path />
          </SoftwareLinksProvider>
        </PageHeaderActionsProvider>
      </QueryClientProvider>
    </TestApiProvider>,
    {
      initialRouteEntries: [path],
      mountedRoutes: {
        '/deployments/create/:namespace/:templateName':
          appDeploymentTemplateRouteRef,
      },
    },
  );
}

const tabNames = () =>
  screen.getAllByRole('tab').map(tab => tab.textContent?.trim());

describe('SoftwareCatalogEntityPage', () => {
  it('shows a component: title, kind, description, facts and its tabs', async () => {
    await renderPage('/software/catalog/component/default/payments-api');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Payments API' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Takes card payments and refunds them.'),
    ).toBeInTheDocument();
    expect(tabNames()).toEqual(['Overview', 'Deployments (1)', 'Dependencies']);
    const facts = screen.getByRole('complementary', { name: 'Details' });
    expect(
      await within(facts).findByRole('link', { name: 'Team Alder' }),
    ).toHaveAttribute('href', '/software/catalog/group/default/team-alder');
    expect(
      within(facts).getByRole('link', { name: 'Checkout' }),
    ).toHaveAttribute('href', '/software/catalog/system/default/checkout');
    expect(within(facts).getByRole('link', { name: 'go' })).toHaveAttribute(
      'href',
      '/software/catalog?kind=all&tags=go',
    );
    expect(screen.getByRole('group', { name: 'Links' })).toHaveTextContent(
      'Runbook',
    );
    const apis = screen.getByRole('region', { name: 'Provided APIs' });
    expect(
      within(apis).getByRole('link', { name: 'Payments REST API' }),
    ).toHaveAttribute('href', '/software/catalog/api/default/payments-openapi');
    expect(
      screen.getByRole('button', { name: 'Inspect with AI' }),
    ).toHaveAttribute(
      'data-message',
      expect.stringContaining(
        "There is a Component 'component:default/payments-api' in the software catalog.",
      ),
    );
  });

  it('lists the deployments of a chart the entity names, each a link to its app', async () => {
    await renderPage(
      '/software/catalog/component/default/payments-api/deployments',
    );

    const link = await screen.findByRole('link', { name: 'payments-api' });
    expect(link).toHaveAttribute('href', '/software/apps/x');
    expect(screen.getAllByRole('rowheader')).toHaveLength(1);
    // The entity is every row's Component: the column is not offered.
    expect(
      screen.queryByRole('columnheader', { name: /Component/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('complementary', { name: 'Details' }),
    ).not.toBeInTheDocument();
  });

  it('has no Deployments tab for an entity not tagged helmchart', async () => {
    await renderPage('/software/catalog/component/default/orders/deployments');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'orders' }),
    ).toBeInTheDocument();
    expect(tabNames()).toEqual(['Overview', 'Dependencies']);
    // The tab it does not have lands on Overview.
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Path' })).toHaveTextContent(
        /^\/software\/catalog\/component\/default\/orders$/,
      ),
    );
  });

  it('lists the dependencies, a reference the catalog does not hold without a link', async () => {
    await renderPage(
      '/software/catalog/component/default/payments-api/dependencies',
    );

    const resources = await screen.findByRole('region', {
      name: 'Resources Payments API depends on',
    });
    expect(
      await within(resources).findByRole('link', { name: 'orders-db' }),
    ).toBeInTheDocument();
    expect(resources).toHaveTextContent('payments-cache (not in the catalog)');
    expect(
      within(resources).queryByRole('link', { name: /payments-cache/ }),
    ).not.toBeInTheDocument();
    const dependents = screen.getByRole('region', {
      name: 'What depends on Payments API',
    });
    expect(
      within(dependents).getByRole('link', { name: 'Checkout' }),
    ).toBeInTheDocument();
    // The facts column is Overview's.
    expect(
      screen.queryByRole('complementary', { name: 'Details' }),
    ).not.toBeInTheDocument();
  });

  it('says so where the related entities cannot be read, and links none of them', async () => {
    await renderPage('/software/catalog/component/default/orders');

    // The read tries once more before it gives up.
    expect(
      await screen.findAllByText(
        'Could not read the related entities',
        {},
        { timeout: 5000 },
      ),
    ).not.toHaveLength(0);
    const apis = screen.getByRole('region', { name: 'Provided APIs' });
    expect(within(apis).queryByRole('link')).not.toBeInTheDocument();
    expect(apis).toHaveTextContent('orders-events');
  });

  it('offers Troubleshoot with AI and shows the errors the catalog reports', async () => {
    await renderPage('/software/catalog/component/default/legacy-billing');

    expect(
      await screen.findByText('The catalog reports an error for this entity'),
    ).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Troubleshoot with AI' });
    expect(button).toHaveAttribute(
      'data-message',
      expect.stringContaining('"spec.owner" is required'),
    );
    // The header's badge, and the Lifecycle fact.
    expect(screen.getAllByText('deprecated')).toHaveLength(2);
  });

  it('gives an API its Definition tab, which the app draws', async () => {
    await renderPage(
      '/software/catalog/api/default/payments-openapi/definition',
    );

    expect(
      await screen.findByText('Definition of payments-openapi'),
    ).toBeInTheDocument();
    expect(tabNames()).toEqual(['Overview', 'Definition']);
  });

  it('gives a system its Graph tab, whose entities open their pages', async () => {
    await renderPage('/software/catalog/system/default/checkout/graph');

    await userEvent.click(
      await screen.findByRole('button', { name: 'Graph of checkout' }),
    );
    expect(screen.getByRole('status', { name: 'Path' })).toHaveTextContent(
      '/software/catalog/component/default/orders',
    );
  });

  it('has no tab the app cannot draw', async () => {
    const client = new FixtureCatalogClient({ entities: ENTITIES });
    renderInTestApp(
      <TestApiProvider apis={[[catalogApiRef, client as CatalogApi]]}>
        <QueryClientProvider client={new QueryClient()}>
          <PageHeaderActionsProvider>
            <SoftwareLinksProvider links={LINKS}>
              <Routes>
                <Route
                  path="/software/catalog/:kind/*"
                  element={<SoftwareCatalogEntityRoute />}
                />
              </Routes>
              <Path />
            </SoftwareLinksProvider>
          </PageHeaderActionsProvider>
        </QueryClientProvider>
      </TestApiProvider>,
      {
        initialRouteEntries: [
          '/software/catalog/system/default/checkout/graph',
        ],
      },
    );

    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Path' })).toHaveTextContent(
        /^\/software\/catalog\/system\/default\/checkout$/,
      ),
    );
    expect(tabNames()).toEqual(['Overview']);
  });

  it('shows a group: members, subgroups and ownership counts into the list', async () => {
    await renderPage('/software/catalog/group/default/team-alder');

    const members = await screen.findByRole('region', { name: 'Members' });
    expect(
      await within(members).findByRole('link', { name: 'Fern' }),
    ).toHaveAttribute('href', '/software/catalog/user/default/fern');
    const ownership = screen.getByRole('region', { name: 'Ownership' });
    expect(
      within(ownership).getByRole('link', {
        name: '1 APIs owned by team-alder',
      }),
    ).toHaveAttribute(
      'href',
      '/software/catalog?kind=api&owner=group%3Adefault%2Fteam-alder',
    );
  });

  it('shows a template with its steps and Use template', async () => {
    await renderPage('/software/catalog/template/default/go-service');

    const steps = await screen.findByRole('region', { name: 'Steps' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('link', { name: 'Use template' })).toHaveAttribute(
      'href',
      '/deployments/create/default/go-service',
    );
  });

  it('makes no link of a URL that is not a web address', async () => {
    const unsafe = {
      apiVersion: 'backstage.io/v1alpha1',
      kind: 'Component',
      metadata: {
        name: 'unsafe',
        namespace: 'default',
        links: [
          { url: SCRIPT_URL, title: 'Script' },
          { url: 'data:text/html,<b>x</b>', title: 'Data' },
          { url: '/relative', title: 'Relative' },
        ],
        annotations: {
          'backstage.io/source-location': `url:${SCRIPT_URL}`,
          'backstage.io/edit-url': SCRIPT_URL,
          'github.com/project-slug': '../evil',
        },
      },
      spec: { type: 'service', owner: 'team-alder', lifecycle: 'production' },
    };
    await renderPage(
      '/software/catalog/component/default/unsafe',
      new FixtureCatalogClient({ entities: [unsafe] }),
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'unsafe' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Links' })).toBeNull();
    for (const link of screen.queryAllByRole('link')) {
      expect(link.getAttribute('href')).not.toMatch(/^(javascript|data):/i);
    }
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(
      await screen.findByRole('menuitem', { name: 'View entity YAML' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /View source/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /^Edit/ })).toBeNull();
  });

  it('says an entity is not there, with a way back', async () => {
    await renderPage('/software/catalog/component/default/gone');

    expect(
      await screen.findByText('No component gone in namespace default'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to catalog' }),
    ).toHaveAttribute('href', '/software/catalog');
  });

  it('says the read failed, and reads again on Try again', async () => {
    const getEntityByRef = jest
      .fn()
      .mockRejectedValueOnce(new Error('503 Service Unavailable'))
      .mockResolvedValue(ENTITIES.find(e => e.metadata.name === 'search'));
    await renderPage('/software/catalog/component/default/search', {
      getEntityByRef,
      getEntitiesByRefs: async () => ({ items: [] }),
    });

    expect(
      await screen.findByText(/did not answer the request.*503/),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'search' }),
    ).toBeInTheDocument();
  });

  it('writes the kind in lowercase, and sends a short address to the list', async () => {
    await renderPage('/software/catalog/Component/default/payments-api');
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Path' })).toHaveTextContent(
        '/software/catalog/component/default/payments-api',
      ),
    );
  });

  it('sends an address without a name to the list of its kind', async () => {
    await renderPage('/software/catalog/api/default');
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Path' })).toHaveTextContent(
        '/software/catalog?kind=api',
      ),
    );
  });
});
