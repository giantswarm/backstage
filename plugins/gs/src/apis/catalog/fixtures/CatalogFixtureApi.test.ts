import {
  buildCatalogEntities,
  setFixtureScenarioForTests,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import {
  catalogFixtureApi,
  expandedFilter,
  FixtureCatalogClient,
  fixtureEntitiesOf,
} from './CatalogFixtureApi';

const entities = fixtureEntitiesOf(buildCatalogEntities());

describe('fixtureEntitiesOf', () => {
  it('gives each owned entity its ownedBy relation, and its owner the ownerOf', () => {
    const recommendations = entities.find(
      e => e.metadata.name === 'recommendations',
    )!;
    expect(recommendations.relations).toContainEqual({
      type: 'ownedBy',
      targetRef: 'user:default/fern',
    });
    const fern = entities.find(e => e.metadata.name === 'fern')!;
    expect(fern.relations).toContainEqual({
      type: 'ownerOf',
      targetRef: 'component:default/recommendations',
    });
  });
});

describe('fixtureEntitiesOf, relations', () => {
  const byName = (name: string) =>
    entities.find(e => e.metadata.name === name)!;

  it('adds the relations a spec names, and the reverse to the entity named', () => {
    expect(byName('payments-api').relations).toEqual(
      expect.arrayContaining([
        { type: 'partOf', targetRef: 'system:default/checkout' },
        { type: 'providesApi', targetRef: 'api:default/payments-openapi' },
        { type: 'dependsOn', targetRef: 'resource:default/orders-db' },
        { type: 'dependencyOf', targetRef: 'component:default/checkout-web' },
      ]),
    );
    expect(byName('checkout').relations).toEqual(
      expect.arrayContaining([
        { type: 'partOf', targetRef: 'domain:default/payments' },
        { type: 'hasPart', targetRef: 'component:default/payments-api' },
        { type: 'hasPart', targetRef: 'resource:default/orders-db' },
      ]),
    );
    expect(byName('payments-openapi').relations).toContainEqual({
      type: 'apiProvidedBy',
      targetRef: 'component:default/payments-api',
    });
    expect(byName('team-alder').relations).toEqual(
      expect.arrayContaining([
        { type: 'childOf', targetRef: 'group:default/platform' },
        { type: 'hasMember', targetRef: 'user:default/fern' },
      ]),
    );
    expect(byName('fern').relations).toContainEqual({
      type: 'memberOf',
      targetRef: 'group:default/team-alder',
    });
  });

  it('resolves a bare name in the entity’s own namespace', () => {
    expect(byName('alert-router').relations).toContainEqual({
      type: 'partOf',
      targetRef: 'component:platform/metrics-exporter',
    });
  });

  it('keeps a reference to an entity the catalog does not hold', () => {
    expect(byName('payments-api').relations).toContainEqual({
      type: 'dependsOn',
      targetRef: 'resource:default/payments-cache',
    });
  });

  it('serves the errors the catalog reports for an entity', () => {
    expect(
      (byName('legacy-billing') as { status?: { items?: unknown[] } }).status
        ?.items,
    ).toEqual([
      expect.objectContaining({
        type: 'backstage.io/catalog-processing',
        level: 'error',
      }),
    ]);
  });
});

describe('expandedFilter', () => {
  it('turns lists into the single-valued sets they mean', () => {
    expect(
      expandedFilter([{ kind: ['a', 'b'], owner: 'x' }, { kind: 'c' }]),
    ).toEqual([
      { kind: 'a', owner: 'x' },
      { kind: 'b', owner: 'x' },
      { kind: 'c' },
    ]);
  });
});

describe('FixtureCatalogClient', () => {
  const client = new FixtureCatalogClient({ entities });

  it('narrows by every key of a filter, not the first alone', async () => {
    const { items, totalItems } = await client.queryEntities({
      filter: { kind: ['component'], 'spec.type': ['website'] },
      limit: 50,
    });
    expect(totalItems).toBe(1);
    expect(items.map(e => e.metadata.name)).toEqual(['checkout-web']);
  });

  it('counts facets under every key of a filter', async () => {
    const { facets } = await client.getEntityFacets({
      facets: ['spec.type'],
      filter: {
        kind: ['component'],
        'relations.ownedBy': ['user:default/fern'],
      },
    });
    expect(facets['spec.type']).toEqual([{ value: 'service', count: 1 }]);
  });
});

describe('FixtureCatalogClient, reads of a few entities', () => {
  const client = new FixtureCatalogClient({ entities });

  it('counts what each owner owns, not every owner’s together', async () => {
    const owned = async (owner: string) =>
      (
        await client.getEntities({
          filter: [
            {
              kind: ['component', 'api', 'system', 'resource'],
              'relations.ownedBy': [owner],
            },
          ],
        })
      ).items.length;
    expect(await owned('user:default/fern')).toBe(2);
    expect(await owned('group:default/team-alder')).toBeGreaterThan(2);
  });

  it('fails a read of related entities that names the unreadable one', async () => {
    await expect(
      client.getEntitiesByRefs({
        entityRefs: [
          'resource:default/orders-db',
          'resource:default/ledger-archive',
        ],
      }),
    ).rejects.toThrow('could not read resource:default/ledger-archive');
    await expect(
      client.getEntitiesByRefs({ entityRefs: ['resource:default/orders-db'] }),
    ).resolves.toEqual({ items: [expect.anything()] });
  });
});

describe('catalogFixtureApi', () => {
  afterEach(() => setFixtureScenarioForTests(undefined));

  it('fails the Catalog list’s calls in the error scenario, and answers the rest', async () => {
    setFixtureScenarioForTests('error');
    const api = catalogFixtureApi();
    await expect(api.queryEntities({ limit: 1 })).rejects.toThrow(
      'CatalogApi.queryEntities failed',
    );
    await expect(
      api.getEntityByRef('component:default/payments-api'),
    ).rejects.toThrow('CatalogApi.getEntityByRef failed');
    await expect(
      api.getEntities({ filter: { kind: 'component' } }),
    ).resolves.toEqual(expect.objectContaining({ items: expect.any(Array) }));
  });

  it('serves an empty catalog in the empty scenario', async () => {
    setFixtureScenarioForTests('empty');
    const { totalItems } = await catalogFixtureApi().queryEntities({
      limit: 1,
    });
    expect(totalItems).toBe(0);
  });
});
