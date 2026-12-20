import {
  buildCatalogEntities,
  setFixtureScenarioForTests,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import {
  catalogFixtureApi,
  FixtureCatalogClient,
  fixtureEntitiesOf,
} from './CatalogFixtureApi';

const entities = fixtureEntitiesOf(buildCatalogEntities());

describe('fixtureEntitiesOf', () => {
  it('gives each owned entity its ownedBy relation, and its owner the ownerOf', () => {
    const recommendations = entities.find(
      e => e.metadata.name === 'recommendations',
    )!;
    expect(recommendations.relations).toEqual([
      { type: 'ownedBy', targetRef: 'user:default/fern' },
    ]);
    const fern = entities.find(e => e.metadata.name === 'fern')!;
    expect(fern.relations).toContainEqual({
      type: 'ownerOf',
      targetRef: 'component:default/recommendations',
    });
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

describe('catalogFixtureApi', () => {
  afterEach(() => setFixtureScenarioForTests(undefined));

  it('fails the Catalog list’s calls in the error scenario, and answers the rest', async () => {
    setFixtureScenarioForTests('error');
    const api = catalogFixtureApi();
    await expect(api.queryEntities({ limit: 1 })).rejects.toThrow(
      'CatalogApi.queryEntities failed',
    );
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
