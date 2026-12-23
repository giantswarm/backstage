import type {
  CatalogApi,
  EntityFilterQuery,
  GetEntitiesByRefsRequest,
  GetEntitiesRequest,
  GetEntityFacetsRequest,
  QueryEntitiesInitialRequest,
  QueryEntitiesRequest,
} from '@backstage/catalog-client';
import { InMemoryCatalogClient } from '@backstage/catalog-client/testUtils';
import {
  type Entity,
  type EntityRelation,
  parseEntityRef,
  RELATION_API_CONSUMED_BY,
  RELATION_API_PROVIDED_BY,
  RELATION_CHILD_OF,
  RELATION_CONSUMES_API,
  RELATION_DEPENDENCY_OF,
  RELATION_DEPENDS_ON,
  RELATION_HAS_MEMBER,
  RELATION_HAS_PART,
  RELATION_MEMBER_OF,
  RELATION_OWNED_BY,
  RELATION_OWNER_OF,
  RELATION_PARENT_OF,
  RELATION_PART_OF,
  RELATION_PROVIDES_API,
  stringifyEntityRef,
} from '@backstage/catalog-model';
import {
  type FixtureCatalogEntity,
  fixtureDataSet,
  fixtureScenarioError,
  UNREADABLE_CATALOG_ENTITY,
  withFixtureScenario,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';

/**
 * The calls `error` fails: the Software section's Catalog list's, and the
 * read of one entity, which the entity pages make (the Software section's
 * and the classic one). The calls other pages make to read a few entities
 * (the Apps list's components, owners) still answer.
 */
const FAILING_METHODS = ['queryEntities', 'getEntityFacets', 'getEntityByRef'];

/**
 * The spec fields that name other entities, the kind a bare name in each
 * is of, and the relations the catalog backend adds for them: from the
 * entity, and back from the entity it names.
 */
const REF_FIELDS: ReadonlyArray<{
  field: keyof FixtureCatalogEntity;
  defaultKind: string;
  relation: string;
  reverse: string;
}> = [
  {
    field: 'system',
    defaultKind: 'system',
    relation: RELATION_PART_OF,
    reverse: RELATION_HAS_PART,
  },
  {
    field: 'domain',
    defaultKind: 'domain',
    relation: RELATION_PART_OF,
    reverse: RELATION_HAS_PART,
  },
  {
    field: 'subdomainOf',
    defaultKind: 'domain',
    relation: RELATION_PART_OF,
    reverse: RELATION_HAS_PART,
  },
  {
    field: 'subcomponentOf',
    defaultKind: 'component',
    relation: RELATION_PART_OF,
    reverse: RELATION_HAS_PART,
  },
  {
    field: 'providesApis',
    defaultKind: 'api',
    relation: RELATION_PROVIDES_API,
    reverse: RELATION_API_PROVIDED_BY,
  },
  {
    field: 'consumesApis',
    defaultKind: 'api',
    relation: RELATION_CONSUMES_API,
    reverse: RELATION_API_CONSUMED_BY,
  },
  {
    field: 'dependsOn',
    defaultKind: 'component',
    relation: RELATION_DEPENDS_ON,
    reverse: RELATION_DEPENDENCY_OF,
  },
  {
    field: 'parent',
    defaultKind: 'group',
    relation: RELATION_CHILD_OF,
    reverse: RELATION_PARENT_OF,
  },
  {
    field: 'memberOf',
    defaultKind: 'group',
    relation: RELATION_MEMBER_OF,
    reverse: RELATION_HAS_MEMBER,
  },
];

/** Whether a reference names the entity the fixture catalog refuses to read. */
function isUnreadable(ref: string): boolean {
  return parseEntityRef(ref).name.startsWith(UNREADABLE_CATALOG_ENTITY);
}

/** The reference of an entity's owner, as the catalog backend resolves it. */
function ownerRefOf(entity: FixtureCatalogEntity): string | undefined {
  return entity.owner
    ? stringifyEntityRef(
        parseEntityRef(entity.owner, {
          defaultKind: 'group',
          defaultNamespace: entity.namespace,
        }),
      )
    : undefined;
}

/** The spec a fixture entity's kind has, beyond type, owner and lifecycle. */
function kindSpecOf(entity: FixtureCatalogEntity): Record<string, unknown> {
  const spec: Record<string, unknown> = {};
  for (const { field } of REF_FIELDS) {
    if (entity[field] !== undefined) {
      spec[field] = entity[field];
    }
  }
  if (entity.kind === 'Group') {
    spec.children = [];
    delete spec.memberOf;
  }
  if (entity.email || (entity.kind === 'User' && entity.title)) {
    spec.profile = {
      ...(entity.kind === 'User' && entity.title
        ? { displayName: entity.title }
        : {}),
      ...(entity.email ? { email: entity.email } : {}),
    };
  }
  if (entity.definition) {
    spec.definition = entity.definition;
  }
  if (entity.kind === 'Template') {
    spec.parameters = (entity.steps ?? []).map(title => ({
      title,
      properties: {},
    }));
    spec.steps = [];
  }
  return spec;
}

/**
 * The relations of a fixture entity's spec, as the catalog backend adds
 * them, each with the reverse relation it adds to the entity named.
 */
function specRelationsOf(
  entity: FixtureCatalogEntity,
): Array<{ type: string; targetRef: string; reverse: string }> {
  return REF_FIELDS.flatMap(({ field, defaultKind, relation, reverse }) =>
    [entity[field] ?? []].flat().map(ref => ({
      type: relation,
      targetRef: stringifyEntityRef(
        parseEntityRef(String(ref), {
          defaultKind,
          defaultNamespace: entity.namespace,
        }),
      ),
      reverse,
    })),
  );
}

/**
 * A fixture entity as the catalog backend serves it: its metadata and spec,
 * the relations its spec names and the `ownedBy` relation, each with the
 * reverse relation the backend adds to the entity named, and the errors
 * the catalog reports for it.
 */
export function fixtureEntitiesOf(
  entities: readonly FixtureCatalogEntity[],
): Entity[] {
  const reverse = new Map<string, EntityRelation[]>();
  const addReverse = (target: string, relation: EntityRelation) =>
    reverse.set(target, [...(reverse.get(target) ?? []), relation]);
  const result = entities.map(entity => {
    const ref = stringifyEntityRef({
      kind: entity.kind,
      namespace: entity.namespace,
      name: entity.name,
    });
    const owner = ownerRefOf(entity);
    if (owner) {
      addReverse(owner, { type: RELATION_OWNER_OF, targetRef: ref });
    }
    const specRelations = specRelationsOf(entity);
    for (const relation of specRelations) {
      addReverse(relation.targetRef, {
        type: relation.reverse,
        targetRef: ref,
      });
    }
    return {
      apiVersion: 'backstage.io/v1alpha1',
      kind: entity.kind,
      metadata: {
        uid: `fixture-catalog-${ref}`,
        name: entity.name,
        namespace: entity.namespace,
        ...(entity.title ? { title: entity.title } : {}),
        ...(entity.description ? { description: entity.description } : {}),
        tags: entity.tags,
        ...(entity.links ? { links: entity.links } : {}),
        ...(entity.annotations ? { annotations: entity.annotations } : {}),
      },
      spec: {
        ...(entity.type ? { type: entity.type } : {}),
        ...(entity.owner ? { owner: entity.owner } : {}),
        ...(entity.lifecycle ? { lifecycle: entity.lifecycle } : {}),
        ...kindSpecOf(entity),
      },
      relations: [
        ...(owner ? [{ type: RELATION_OWNED_BY, targetRef: owner }] : []),
        ...specRelations.map(({ type, targetRef }) => ({ type, targetRef })),
      ] as EntityRelation[],
      ...(entity.errors
        ? {
            status: {
              items: entity.errors.map(message => ({
                type: 'backstage.io/catalog-processing',
                level: 'error' as const,
                message,
                error: { name: 'InputError', message },
              })),
            },
          }
        : {}),
    } satisfies Entity;
  });
  for (const entity of result) {
    entity.relations.push(...(reverse.get(stringifyEntityRef(entity)) ?? []));
  }
  return result;
}

/** The catalog's predicate query, `{ $all: [...] }` and the like. */
type FilterPredicate = NonNullable<QueryEntitiesInitialRequest['query']>;

/**
 * A filter of one set (`{ kind: ['api'], 'spec.type': ['grpc'] }`) as the
 * predicate query it means: every key, each any of its values.
 */
function queryOf(filter: Record<string, unknown>): FilterPredicate {
  return {
    $all: Object.entries(filter).map(([key, value]) => ({
      [key]: { $in: [value].flat().map(String) },
    })),
  } as FilterPredicate;
}

/** Every combination of one value from each list, in order. */
function combinations(lists: unknown[][]): unknown[][] {
  return lists.reduce<unknown[][]>(
    (result, values) =>
      result.flatMap(combination =>
        values.map(value => [...combination, value]),
      ),
    [[]],
  );
}

/**
 * A filter, one set or a list of sets, as the sets of single values it
 * means: `{ kind: ['a', 'b'], 'relations.ownedBy': ['x'] }` is
 * `[{ kind: 'a', … : 'x' }, { kind: 'b', … : 'x' }]`, which the in-memory
 * client reads whole (see `FixtureCatalogClient`).
 */
export function expandedFilter(
  filter: EntityFilterQuery | undefined,
): EntityFilterQuery | undefined {
  if (!filter) {
    return filter;
  }
  return [filter].flat().flatMap(set => {
    const entries = Object.entries(set);
    return combinations(entries.map(([, value]) => [value].flat())).map(
      values =>
        Object.fromEntries(entries.map(([key], index) => [key, values[index]])),
    );
  }) as EntityFilterQuery;
}

/** `query` and `filter` merged into one predicate, where the filter is one set. */
function withFilterAsQuery<
  T extends { filter?: EntityFilterQuery; query?: FilterPredicate },
>(request: T): T {
  const { filter, query } = request;
  if (!filter || Array.isArray(filter)) {
    return request;
  }
  const predicate = queryOf(filter as Record<string, unknown>);
  return {
    ...request,
    filter: undefined,
    query: query
      ? ({ $all: [query, predicate] } as FilterPredicate)
      : predicate,
  };
}

/**
 * Backstage's in-memory catalog client, which filters, searches, sorts,
 * pages and counts facets as the catalog backend does, but for one thing:
 * its `filter` stops at the first key with a list of values, so
 * `{ kind: ['component'], 'spec.type': ['website'] }` kept every component.
 * A filter of one set goes to it as the predicate query it means, which it
 * reads whole.
 */
export class FixtureCatalogClient extends InMemoryCatalogClient {
  async queryEntities(request?: QueryEntitiesRequest) {
    return super.queryEntities(
      request && !('cursor' in request) ? withFilterAsQuery(request) : request,
    );
  }

  async getEntityFacets(request: GetEntityFacetsRequest) {
    return super.getEntityFacets(withFilterAsQuery(request));
  }

  // A filter of several sets, or with lists, as `getEntities` and
  // `getEntitiesByRefs` take it (the classic Ownership card's), would stop
  // at its first list too: it goes as the single-valued sets it means.
  async getEntities(request?: GetEntitiesRequest) {
    return super.getEntities(
      request
        ? { ...request, filter: expandedFilter(request.filter) }
        : request,
    );
  }

  /**
   * As the catalog, but a read that names the entity the fixture catalog
   * refuses to read (`UNREADABLE_CATALOG_ENTITY`) fails with a 503, for a
   * page's partial read.
   */
  async getEntitiesByRefs(request: GetEntitiesByRefsRequest) {
    if (request.entityRefs.some(isUnreadable)) {
      throw new Error(
        `The catalog could not read ${request.entityRefs.find(isUnreadable)}: 503 Service Unavailable`,
      );
    }
    return super.getEntitiesByRefs({
      ...request,
      filter: expandedFilter(request.filter),
    });
  }
}

/**
 * The fixture `CatalogApi`: the data set's catalog in the in-memory catalog
 * client (`FixtureCatalogClient`). In `error`, the Catalog list's calls and
 * the read of one entity fail with a 500 and every other answers, so the
 * pages that read a few entities (the Apps list's components, owners) show
 * as they do in `base`.
 */
export function catalogFixtureApi(): CatalogApi {
  return withFixtureScenario(
    'CatalogApi',
    new FixtureCatalogClient({
      entities: fixtureEntitiesOf(fixtureDataSet().catalogEntities),
    }),
    method =>
      FAILING_METHODS.includes(method)
        ? fixtureScenarioError('CatalogApi', method)
        : undefined,
  );
}
