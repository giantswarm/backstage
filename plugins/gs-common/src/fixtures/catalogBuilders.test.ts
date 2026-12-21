import { buildCatalogEntities } from './catalogBuilders';
import { MAX_NAME_LENGTH } from './names';

const refOf = (entity: { kind: string; namespace: string; name: string }) =>
  `${entity.kind.toLowerCase()}:${entity.namespace}/${entity.name}`;

/** The reference an owner names, as the catalog resolves it from `entity`. */
const ownerRefOf = (owner: string, namespace: string) => {
  const [, kind = 'group', ns = namespace, name] =
    /^(?:([^:/]+):)?(?:([^:/]+)\/)?(.+)$/.exec(owner)!;
  return `${kind}:${ns}/${name}`;
};

describe('buildCatalogEntities', () => {
  it('gives every filter of the Catalog list more than one value among the components', () => {
    const components = buildCatalogEntities().filter(
      entity => entity.kind === 'Component',
    );
    const valuesOf = (read: (e: (typeof components)[number]) => unknown) =>
      new Set(components.flatMap(e => [read(e)].flat()));
    expect(valuesOf(e => e.type).size).toBeGreaterThan(1);
    expect(valuesOf(e => e.owner).size).toBeGreaterThan(1);
    expect(valuesOf(e => e.lifecycle).size).toBeGreaterThan(1);
    expect(valuesOf(e => e.namespace).size).toBeGreaterThan(1);
    expect(valuesOf(e => e.tags).size).toBeGreaterThan(1);
  });

  it('names owners that are entities of the catalog', () => {
    for (const settings of [{}, { catalog: { nameLength: MAX_NAME_LENGTH } }]) {
      const entities = buildCatalogEntities(settings);
      const refs = new Set(entities.map(refOf));
      const missing = entities
        .flatMap(entity =>
          entity.owner ? [ownerRefOf(entity.owner, entity.namespace)] : [],
        )
        .filter(ref => !refs.has(ref));
      expect(missing).toEqual([]);
    }
  });

  it('names related entities of the catalog, but for the two meant to be missing', () => {
    for (const settings of [{}, { catalog: { nameLength: MAX_NAME_LENGTH } }]) {
      const entities = buildCatalogEntities(settings);
      const names = new Set(entities.map(entity => entity.name));
      const named = entities.flatMap(entity =>
        [
          entity.system,
          entity.domain,
          entity.subdomainOf,
          entity.subcomponentOf,
          entity.parent,
          ...(entity.providesApis ?? []),
          ...(entity.consumesApis ?? []),
          ...(entity.dependsOn ?? []),
          ...(entity.memberOf ?? []),
        ].flatMap(ref => (ref ? [ref.replace(/^.*[:/]/, '')] : [])),
      );
      const missing = [...new Set(named.filter(name => !names.has(name)))];
      expect(missing).toHaveLength(2);
      expect(missing.join()).toMatch(/payments-cache/);
      expect(missing.join()).toMatch(/ledger-archive/);
    }
  });

  it('makes every reference unique', () => {
    const entities = buildCatalogEntities({ catalog: { count: 150 } });
    expect(new Set(entities.map(refOf)).size).toBe(entities.length);
    expect(
      entities.filter(entity => entity.kind === 'Component').length,
    ).toBeGreaterThan(100);
  });

  it('makes long names as long as a Kubernetes name may be', () => {
    const entities = buildCatalogEntities({
      catalog: { nameLength: MAX_NAME_LENGTH },
    });
    for (const entity of entities) {
      expect(entity.name.length).toBeGreaterThan(MAX_NAME_LENGTH - 10);
      expect(entity.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
    }
  });

  it('leaves the catalog empty at a count of 0', () => {
    expect(buildCatalogEntities({ catalog: { count: 0 } })).toEqual([]);
  });
});
