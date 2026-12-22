import { useMemo } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { catalogApiRef } from '@backstage/plugin-catalog-react';
import {
  type CompoundEntityRef,
  type Entity,
  stringifyEntityRef,
} from '@backstage/catalog-model';
import { useQuery } from '@tanstack/react-query';

/**
 * The catalog's answers are the person's own and change with what they may
 * read: they are not kept between visits, as the Catalog list's are not.
 */
const NOT_PERSISTED = { persist: false } as const;

/** The read of an entity, in the states its page can be in. */
export type CatalogEntityRead =
  | { state: 'loading' }
  | { state: 'not-found' }
  | { state: 'failed'; error: Error; retry: () => void }
  | { state: 'read'; entity: Entity };

/** Reads one entity of the catalog, as the signed-in person. */
export function useCatalogEntityRead(
  ref: CompoundEntityRef,
): CatalogEntityRead {
  const catalogApi = useApi(catalogApiRef);
  const key = stringifyEntityRef(ref);
  const query = useQuery({
    queryKey: ['software-catalog', 'entity', key],
    // `null`, not undefined, for an entity the catalog does not hold: the
    // query client takes undefined for no answer.
    queryFn: async () => (await catalogApi.getEntityByRef(key)) ?? null,
    meta: NOT_PERSISTED,
  });
  if (query.data) {
    return { state: 'read', entity: query.data };
  }
  if (query.data === null) {
    return { state: 'not-found' };
  }
  if (query.error) {
    return {
      state: 'failed',
      error: query.error,
      retry: () => void query.refetch(),
    };
  }
  return { state: 'loading' };
}

/** The entities an entity's relations name, by reference. */
export type RelatedEntities = {
  /**
   * Each reference read: its entity, or `null` where the catalog holds none
   * of that reference (a YAML file may name one that does not exist).
   * Undefined while they are read, and when the read failed.
   */
  byRef?: ReadonlyMap<string, Entity | null>;
  isLoading: boolean;
  error?: Error;
};

/**
 * Reads, in one request, the entities the given references name, for the
 * panels that list them with their titles, types and descriptions.
 */
export function useRelatedEntities(refs: readonly string[]): RelatedEntities {
  const catalogApi = useApi(catalogApiRef);
  const sorted = useMemo(() => [...new Set(refs)].sort(), [refs]);
  const query = useQuery({
    queryKey: ['software-catalog', 'related', sorted],
    queryFn: async () => {
      const { items } = await catalogApi.getEntitiesByRefs({
        entityRefs: sorted,
      });
      return new Map(
        sorted.map((ref, index) => [ref, items[index] ?? null] as const),
      );
    },
    enabled: sorted.length > 0,
    // One more try, not the client's three: the panels show the
    // references meanwhile, and a failure says so soon.
    retry: 1,
    meta: NOT_PERSISTED,
  });
  if (sorted.length === 0) {
    return { byRef: new Map(), isLoading: false };
  }
  return {
    byRef: query.data,
    isLoading: query.isLoading,
    error: query.error ?? undefined,
  };
}
