import type {
  CatalogApi,
  EntityFilterQuery,
  GetEntityFacetsRequest,
  QueryEntitiesInitialRequest,
  QueryEntitiesRequest,
} from '@backstage/catalog-client';
import { InMemoryCatalogClient } from '@backstage/catalog-client/testUtils';
import {
  type Entity,
  parseEntityRef,
  RELATION_OWNED_BY,
  RELATION_OWNER_OF,
  stringifyEntityRef,
} from '@backstage/catalog-model';
import {
  type FixtureCatalogEntity,
  fixtureDataSet,
  fixtureScenarioError,
  withFixtureScenario,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';

/** The calls of the Software section's Catalog list, which `error` fails. */
const LIST_METHODS = ['queryEntities', 'getEntityFacets'];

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

/**
 * A fixture entity as the catalog backend serves it: its metadata and spec,
 * and the `ownedBy` relation (with the owner's `ownerOf`) the backend adds.
 */
export function fixtureEntitiesOf(
  entities: readonly FixtureCatalogEntity[],
): Entity[] {
  const owned = new Map<string, string[]>();
  const result = entities.map(entity => {
    const ref = stringifyEntityRef({
      kind: entity.kind,
      namespace: entity.namespace,
      name: entity.name,
    });
    const owner = ownerRefOf(entity);
    if (owner) {
      owned.set(owner, [...(owned.get(owner) ?? []), ref]);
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
      },
      spec: {
        ...(entity.type ? { type: entity.type } : {}),
        ...(entity.owner ? { owner: entity.owner } : {}),
        ...(entity.lifecycle ? { lifecycle: entity.lifecycle } : {}),
        ...(entity.kind === 'User' && entity.title
          ? { profile: { displayName: entity.title } }
          : {}),
      },
      relations: owner ? [{ type: RELATION_OWNED_BY, targetRef: owner }] : [],
    } satisfies Entity;
  });
  for (const entity of result) {
    const targets = owned.get(stringifyEntityRef(entity)) ?? [];
    entity.relations.push(
      ...targets.map(targetRef => ({ type: RELATION_OWNER_OF, targetRef })),
    );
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
}

/**
 * The fixture `CatalogApi`: the data set's catalog in the in-memory catalog
 * client (`FixtureCatalogClient`). In `error`, the Catalog list's calls fail with
 * a 500 and every other answers, so the pages that read a few entities
 * (the Apps list's components, owners) show as they do in `base`.
 */
export function catalogFixtureApi(): CatalogApi {
  return withFixtureScenario(
    'CatalogApi',
    new FixtureCatalogClient({
      entities: fixtureEntitiesOf(fixtureDataSet().catalogEntities),
    }),
    method =>
      LIST_METHODS.includes(method)
        ? fixtureScenarioError('CatalogApi', method)
        : undefined,
  );
}
