import type { Entity } from '@backstage/catalog-model';
import {
  catalogDimensionsOf,
  catalogRowOf,
  DEFAULT_SOFTWARE_CATALOG_COLUMNS,
  facetRequestsOf,
  filterOf,
  ownerRefOf,
  pageRequestOf,
  SOFTWARE_CATALOG_DEFAULT_SORT,
  viewOf,
  visibleCatalogColumnsOf,
  withView,
} from './softwareCatalogList';

const params = (query: string) => new URLSearchParams(query);

describe('viewOf and withView', () => {
  it('opens on Components, sorted by name, with no search', () => {
    expect(viewOf(params(''))).toEqual({
      search: '',
      selection: { kind: ['component'] },
      sort: SOFTWARE_CATALOG_DEFAULT_SORT,
    });
  });

  it('reads every kind from ?kind=all, and each picked value once per parameter', () => {
    const view = viewOf(
      params('kind=all&tags=go&tags=helm&owner=group:default/team-a&q=pay'),
    );
    expect(view.selection).toEqual({
      tags: ['go', 'helm'],
      owner: ['group:default/team-a'],
    });
    expect(view.search).toBe('pay');
  });

  it('reads the sort, and an unknown or unsortable column as the default', () => {
    expect(viewOf(params('sort=owner&order=desc')).sort).toEqual({
      column: 'owner',
      direction: 'descending',
    });
    expect(viewOf(params('sort=description')).sort).toEqual(
      SOFTWARE_CATALOG_DEFAULT_SORT,
    );
  });

  it('writes the view back as it reads it, leaving out the defaults and keeping other parameters', () => {
    const query =
      'fixtures=many&kind=api&kind=system&lifecycle=production&q=orders&sort=type&order=desc';
    const written = withView(
      params('fixtures=many&page=3'),
      viewOf(params(query)),
    );
    expect(viewOf(written)).toEqual(viewOf(params(query)));
    expect(written.get('fixtures')).toBe('many');
    expect(written.get('page')).toBe('3');

    const defaults = withView(params(''), viewOf(params('')));
    expect(defaults.toString()).toBe('');
  });

  it('writes every kind as ?kind=all, so clearing the filters survives a reload', () => {
    const cleared = withView(params('kind=api'), {
      ...viewOf(params('kind=api')),
      selection: {},
    });
    expect(cleared.toString()).toBe('kind=all');
    expect(viewOf(cleared).selection).toEqual({});
  });
});

describe('the catalog requests', () => {
  const view = viewOf(
    params('kind=component&owner=group:default/team-a&q=%20pay%20&sort=type'),
  );

  it('asks the catalog for one page, filtered, searched and sorted by one field', () => {
    expect(pageRequestOf(view, 3)).toEqual(
      expect.objectContaining({
        filter: {
          kind: ['component'],
          'relations.ownedBy': ['group:default/team-a'],
        },
        fullTextFilter: {
          term: 'pay',
          fields: [
            'metadata.name',
            'metadata.title',
            'spec.profile.displayName',
          ],
        },
        orderFields: [{ field: 'spec.type', order: 'asc' }],
        limit: 50,
        offset: 100,
      }),
    );
    expect(pageRequestOf(viewOf(params('')), 1)).not.toHaveProperty(
      'fullTextFilter',
    );
  });

  it('counts each facet under the other facets’ picks, sharing requests where the filters are the same', () => {
    expect(filterOf(view.selection, 'kind')).toEqual({
      'relations.ownedBy': ['group:default/team-a'],
    });
    expect(facetRequestsOf(view.selection)).toEqual([
      {
        filter: { 'relations.ownedBy': ['group:default/team-a'] },
        facets: ['kind'],
      },
      {
        filter: {
          kind: ['component'],
          'relations.ownedBy': ['group:default/team-a'],
        },
        facets: [
          'spec.type',
          'spec.lifecycle',
          'metadata.tags',
          'metadata.namespace',
        ],
      },
      { filter: { kind: ['component'] }, facets: ['relations.ownedBy'] },
    ]);
  });
});

describe('catalogDimensionsOf', () => {
  const facets = {
    kind: [
      { value: 'API', count: 3 },
      { value: 'Component', count: 10 },
      { value: 'component', count: 1 },
    ],
    'spec.type': [{ value: 'service', count: 10 }],
    'relations.ownedBy': [
      { value: 'group:default/team-a', count: 6 },
      { value: 'user:default/fern', count: 5 },
    ],
  };

  it('offers each kind in the legacy order, merging its spellings, and leaves out a facet with one value', () => {
    const dimensions = catalogDimensionsOf(
      facets,
      { kind: ['component'] },
      false,
    );
    expect(dimensions.map(d => d.id)).toEqual(['kind', 'owner']);
    expect(dimensions[0]).toEqual({
      id: 'kind',
      label: 'Kind',
      options: [
        { id: 'component', label: 'Component', count: 11 },
        { id: 'api', label: 'API', count: 3 },
      ],
      selected: ['component'],
    });
    expect(dimensions[1].options.map(o => o.label)).toEqual([
      'group:default/team-a',
      'user:default/fern',
    ]);
  });

  it('keeps a picked value the catalog no longer has, at 0, and its facet', () => {
    const [, type] = catalogDimensionsOf(
      facets,
      { kind: ['component'], type: ['website'] },
      false,
    );
    expect(type.options).toEqual([
      { id: 'service', label: 'service', count: 10 },
      { id: 'website', label: 'website', count: 0 },
    ]);
  });

  it('leaves the counts out while a search narrows the list', () => {
    const [kind] = catalogDimensionsOf(facets, {}, true);
    expect(kind.options[0]).toEqual({ id: 'component', label: 'Component' });
  });
});

describe('catalogRowOf', () => {
  it('reads the row off an entity, its owner from the ownedBy relation', () => {
    const entity: Entity = {
      apiVersion: 'backstage.io/v1alpha1',
      kind: 'Component',
      metadata: {
        name: 'payments-api',
        title: 'Payments API',
        description: 'Takes payments.',
        tags: ['go'],
      },
      spec: { type: 'service', owner: 'team-a', lifecycle: 'production' },
      relations: [{ type: 'ownedBy', targetRef: 'group:default/team-a' }],
    };
    expect(catalogRowOf(entity)).toEqual({
      id: 'component:default/payments-api',
      name: 'payments-api',
      title: 'Payments API',
      kind: 'Component',
      namespace: 'default',
      type: 'service',
      owner: 'group:default/team-a',
      lifecycle: 'production',
      description: 'Takes payments.',
      tags: ['go'],
    });
  });

  it('falls back to spec.owner, and leaves out what an entity does not have', () => {
    const row = catalogRowOf({
      apiVersion: 'backstage.io/v1alpha1',
      kind: 'Group',
      metadata: { name: 'team-a', namespace: 'platform' },
      spec: { type: 'team', owner: '  ' },
    });
    expect(row).toEqual(
      expect.objectContaining({
        namespace: 'platform',
        owner: undefined,
        lifecycle: undefined,
        tags: [],
      }),
    );
  });
});

describe('ownerRefOf', () => {
  it('writes an owner whole, a bare name as a group in the namespace given', () => {
    expect(ownerRefOf('team-a')).toBe('group:default/team-a');
    expect(ownerRefOf('default/team-hazel', 'platform')).toBe(
      'group:default/team-hazel',
    );
    expect(ownerRefOf('team-a', 'platform')).toBe('group:platform/team-a');
    expect(ownerRefOf('user:Fern')).toBe('user:default/fern');
  });
});

describe('the Owner sort', () => {
  it('sorts by the resolved owner, which the cell shows', () => {
    const view = viewOf(new URLSearchParams('sort=owner'));
    expect(pageRequestOf(view, 1).orderFields).toEqual([
      { field: 'relations.ownedBy', order: 'asc' },
    ]);
  });
});

describe('visibleCatalogColumnsOf', () => {
  it('shows the defaults until a person chooses, then their choice without the name', () => {
    expect(visibleCatalogColumnsOf([])).toEqual(
      DEFAULT_SOFTWARE_CATALOG_COLUMNS,
    );
    expect(visibleCatalogColumnsOf(['name', 'tags', 'gone'])).toEqual(['tags']);
  });
});
