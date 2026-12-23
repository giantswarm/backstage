import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  renderInTestApp,
  TestApiProvider,
} from '@backstage/frontend-test-utils';
import { catalogApiRef } from '@backstage/plugin-catalog-react';
import type { CatalogApi } from '@backstage/catalog-client';
import type { Entity } from '@backstage/catalog-model';
import {
  type MockedLayout,
  mockDesktopLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';
import { FixtureCatalogClient } from '../../../apis/catalog/fixtures/CatalogFixtureApi';
import { type SoftwareLinks, SoftwareLinksProvider } from '../SoftwareLinks';
import { SoftwareCatalogPanel } from './SoftwareCatalogPanel';

const LINKS: SoftwareLinks = {
  software: '/software',
  apps: '/software/apps',
  app: () => '/software/apps/x',
  catalog: '/software/catalog',
  entity: ref =>
    `/software/catalog/${ref.kind.toLowerCase()}/${ref.namespace}/${ref.name}`,
};

let mockSessionEnd: Date | undefined;
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useMainSessionEnd: () => mockSessionEnd,
}));

function entity(
  kind: string,
  name: string,
  {
    owner = 'team-a',
    type = 'service',
    lifecycle = 'production',
    title,
    description,
    tags = [],
  }: Partial<{
    owner: string;
    type: string;
    lifecycle: string;
    title: string;
    description: string;
    tags: string[];
  }> = {},
): Entity {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind,
    metadata: {
      name,
      namespace: 'default',
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      tags,
    },
    spec: { type, owner, lifecycle },
    relations: [{ type: 'ownedBy', targetRef: `group:default/${owner}` }],
  };
}

const ENTITIES: Entity[] = [
  entity('Component', 'payments-api', {
    title: 'Payments API',
    description: 'Takes card payments.',
    tags: ['go'],
  }),
  entity('Component', 'checkout-web', {
    type: 'website',
    owner: 'team-b',
    lifecycle: 'experimental',
  }),
  entity('API', 'payments-openapi', { type: 'openapi' }),
  entity('Group', 'team-a', { type: 'team' }),
  entity('Group', 'team-b', { type: 'team' }),
];

/** 120 components, for the pages. */
const MANY: Entity[] = Array.from({ length: 120 }, (_, i) =>
  entity('Component', `component-${String(i).padStart(3, '0')}`),
);

function Location() {
  const { pathname, search } = useLocation();
  return (
    <>
      <div data-testid="location">{search}</div>
      <div data-testid="pathname">{pathname}</div>
    </>
  );
}

let layout: MockedLayout;
beforeEach(() => {
  mockSessionEnd = undefined;
  layout = mockDesktopLayout();
  localStorage.clear();
});
afterEach(() => layout.restore());

async function renderPanel(
  catalogApi: Partial<CatalogApi>,
  path = '/software/catalog',
  links?: SoftwareLinks,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const panel = (
    <>
      <SoftwareCatalogPanel />
      <Location />
    </>
  );
  return renderInTestApp(
    <TestApiProvider apis={[[catalogApiRef, catalogApi as CatalogApi]]}>
      <QueryClientProvider client={client}>
        {links ? (
          <SoftwareLinksProvider links={links}>{panel}</SoftwareLinksProvider>
        ) : (
          panel
        )}
      </QueryClientProvider>
    </TestApiProvider>,
    { initialRouteEntries: [path] },
  );
}

const rowNames = () =>
  screen
    .getAllByRole('rowheader')
    .map(cell => cell.textContent?.split(/(?=[A-Z])/)[0]);

describe('SoftwareCatalogPanel', () => {
  it('links each name to its entity and each owner to the owner', async () => {
    await renderPanel(
      new FixtureCatalogClient({ entities: ENTITIES }),
      '/software/catalog',
      LINKS,
    );

    expect(
      await screen.findByRole('link', { name: 'payments-api' }),
    ).toHaveAttribute(
      'href',
      '/software/catalog/component/default/payments-api',
    );
    expect(
      screen.getAllByRole('link', { name: 'group:default/team-a' })[0],
    ).toHaveAttribute('href', '/software/catalog/group/default/team-a');
  });

  it('opens an entity on a click elsewhere on its row', async () => {
    await renderPanel(
      new FixtureCatalogClient({ entities: ENTITIES }),
      '/software/catalog',
      LINKS,
    );

    await userEvent.click(await screen.findByText('Takes card payments.'));
    expect(screen.getByTestId('pathname')).toHaveTextContent(
      '/software/catalog/component/default/payments-api',
    );
  });

  it('links nothing outside the Software section', async () => {
    await renderPanel(new FixtureCatalogClient({ entities: ENTITIES }));

    expect(await screen.findByText('payments-api')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'payments-api' }),
    ).not.toBeInTheDocument();
  });

  it('opens on Components, without a Kind column, title under the name', async () => {
    await renderPanel(new FixtureCatalogClient({ entities: ENTITIES }));

    expect(await screen.findByText('payments-api')).toBeInTheDocument();
    expect(screen.getByText('Payments API')).toBeInTheDocument();
    expect(screen.getAllByRole('rowheader')).toHaveLength(2);
    const headers = screen
      .getAllByRole('columnheader')
      .map(header => header.textContent);
    expect(headers).toEqual(
      expect.arrayContaining(['Name', 'Type', 'Owner', 'Lifecycle']),
    );
    expect(headers).not.toContain('Kind');
    expect(
      screen.getByRole('button', { name: /Filter by kind/ }),
    ).toHaveTextContent('Component');
  });

  it('shows every kind, with a Kind column, from ?kind=all, and keeps a search in the address', async () => {
    await renderPanel(
      new FixtureCatalogClient({ entities: ENTITIES }),
      '/software/catalog?kind=all',
    );

    expect(await screen.findByText('payments-openapi')).toBeInTheDocument();
    expect(screen.getAllByRole('rowheader')).toHaveLength(5);
    expect(
      screen.getAllByRole('columnheader').map(header => header.textContent),
    ).toContain('Kind');

    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search the catalog' }),
      'payments',
    );
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        '?kind=all&q=payments',
      ),
    );
    await waitFor(() =>
      expect(screen.getAllByRole('rowheader')).toHaveLength(2),
    );
  });

  it('filters by a dropdown, writing the pick into the address', async () => {
    await renderPanel(new FixtureCatalogClient({ entities: ENTITIES }));
    await screen.findByText('payments-api');

    await userEvent.click(
      screen.getByRole('button', { name: /Filter by owner/ }),
    );
    await userEvent.click(
      await screen.findByRole('option', { name: /team-b/ }),
    );
    await userEvent.keyboard('{Escape}');

    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        `?owner=${encodeURIComponent('group:default/team-b')}`,
      ),
    );
    await waitFor(() => expect(rowNames()).toEqual(['checkout-web']));
  });

  it('sorts on the server by the column, keeping the sort in the address', async () => {
    const catalogApi = new FixtureCatalogClient({ entities: ENTITIES });
    const queryEntities = jest.spyOn(catalogApi, 'queryEntities');
    await renderPanel(catalogApi, '/software/catalog?sort=type&order=desc');

    expect(await screen.findByText('checkout-web')).toBeInTheDocument();
    expect(rowNames()).toEqual(['checkout-web', 'payments-api']);
    expect(queryEntities).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderFields: [{ field: 'spec.type', order: 'desc' }],
      }),
    );
    expect(
      screen.queryByRole('columnheader', { name: /Description/ }),
    ).not.toHaveAttribute('aria-sort');
  });

  it('sorts by owner in the order the Owner column reads', async () => {
    // spec.owner as written: `default/team-hazel` sorts before `team-alder`,
    // but both resolve to groups in default, alder first.
    const hazel = entity('Component', 'alert-router', {
      owner: 'default/team-hazel',
    });
    hazel.metadata.namespace = 'platform';
    hazel.relations = [
      { type: 'ownedBy', targetRef: 'group:default/team-hazel' },
    ];
    const alder = entity('Component', 'payments-api', { owner: 'team-alder' });
    await renderPanel(
      new FixtureCatalogClient({ entities: [hazel, alder] }),
      '/software/catalog?sort=owner',
    );

    await screen.findByText('alert-router');
    expect(rowNames()).toEqual(['payments-api', 'alert-router']);
    const owners = screen
      .getAllByRole('row')
      .slice(1)
      .map(row => within(row).getByText(/^group:/).textContent);
    expect(owners).toEqual([
      'group:default/team-alder',
      'group:default/team-hazel',
    ]);
  });

  it('pages 50 entities at a time on the server, the page in the address', async () => {
    const catalogApi = new FixtureCatalogClient({ entities: MANY });
    const queryEntities = jest.spyOn(catalogApi, 'queryEntities');
    await renderPanel(catalogApi, '/software/catalog?page=2');

    expect(await screen.findByText('component-050')).toBeInTheDocument();
    expect(screen.getAllByRole('rowheader')).toHaveLength(50);
    expect(screen.getByText('51–100 of 120')).toBeInTheDocument();
    expect(queryEntities).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 50, offset: 50 }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Last page' }));
    expect(await screen.findByText('component-119')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('?page=3');
  });

  it('says what emptied the list, with the way back', async () => {
    await renderPanel(
      new FixtureCatalogClient({ entities: ENTITIES }),
      '/software/catalog?kind=user',
    );

    expect(
      await screen.findByText('No entities match these filters.'),
    ).toBeInTheDocument();
    // The filter bar's and the message's: both clear every filter.
    const [clear] = screen.getAllByRole('button', { name: 'Clear filters' });
    await userEvent.click(clear);
    expect(await screen.findByText('payments-openapi')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('?kind=all');
  });

  it('says when the catalog is empty', async () => {
    await renderPanel(new FixtureCatalogClient({ entities: [] }));

    expect(await screen.findByText('The catalog is empty')).toBeInTheDocument();
  });

  it('names a failed read, with a retry', async () => {
    const queryEntities = jest
      .fn()
      .mockRejectedValue(new Error('the catalog answered 500'));
    await renderPanel({
      queryEntities,
      getEntityFacets: async () => ({ facets: {} }),
    });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not read the catalog');
    expect(alert).toHaveTextContent('the catalog answered 500');
    await userEvent.click(
      within(alert).getByRole('button', { name: 'Try again' }),
    );
    expect(queryEntities).toHaveBeenCalledTimes(2);
  });

  it('keeps the toolbar on a failed read, so the search that broke it can be cleared', async () => {
    const catalogApi = new FixtureCatalogClient({ entities: ENTITIES });
    await renderPanel({
      queryEntities: async request => {
        if (JSON.stringify(request).includes('boom')) {
          throw new Error('the catalog answered 500');
        }
        return catalogApi.queryEntities(request);
      },
      getEntityFacets: request => catalogApi.getEntityFacets(request),
    });
    await screen.findByText('payments-api');

    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search the catalog' }),
      'boom',
    );
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not read the catalog');
    expect(
      screen.getByRole('searchbox', { name: 'Search the catalog' }),
    ).toHaveValue('boom');
    expect(
      screen.getByRole('button', { name: /Filter by kind/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Choose columns|Columns/ }),
    ).toBeInTheDocument();

    await userEvent.click(
      within(alert).getByRole('button', {
        name: 'Clear search and filters',
      }),
    );
    expect(await screen.findByText('payments-api')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      screen.getByRole('searchbox', { name: 'Search the catalog' }),
    ).toHaveValue('');
  });

  it('keeps the filter bar’s shape while the counts of a new pick are read', async () => {
    const catalogApi = new FixtureCatalogClient({ entities: ENTITIES });
    // Facet reads wait on `gate.hold` once it is set.
    const gate: { hold?: Promise<void>; release: () => void } = {
      release: () => {},
    };
    await renderPanel({
      queryEntities: request => catalogApi.queryEntities(request),
      getEntityFacets: async request => {
        await gate.hold;
        return catalogApi.getEntityFacets(request);
      },
    });
    await screen.findByText('payments-api');
    const filters = () =>
      screen
        .getAllByRole('button', { name: /Filter by/ })
        .map(button => button.getAttribute('aria-label') ?? button.textContent);
    await waitFor(() => expect(filters().length).toBeGreaterThan(2));
    const before = filters();

    gate.hold = new Promise(resolve => {
      gate.release = resolve;
    });
    await userEvent.click(
      screen.getByRole('button', { name: /Filter by owner/ }),
    );
    await userEvent.click(
      await screen.findByRole('option', { name: /team-b/ }),
    );
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(rowNames()).toEqual(['checkout-web']));

    expect(filters()).toEqual(before);
    gate.release();
  });

  it('shows the list with a warning when the filters’ values could not be read', async () => {
    const catalogApi = new FixtureCatalogClient({ entities: ENTITIES });
    await renderPanel({
      queryEntities: request => catalogApi.queryEntities(request),
      getEntityFacets: async () => {
        throw new Error('facets failed');
      },
    });

    expect(await screen.findByText('payments-api')).toBeInTheDocument();
    expect(
      await screen.findByText('Could not read the filters’ values'),
    ).toBeInTheDocument();
  });
});
