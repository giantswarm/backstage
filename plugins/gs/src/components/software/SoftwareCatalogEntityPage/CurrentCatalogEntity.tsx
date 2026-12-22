import { createContext, type ReactNode, useContext, useMemo } from 'react';
import type { Entity } from '@backstage/catalog-model';
import { RELATION_OWNER_OF } from '@backstage/catalog-model';
import {
  type RelatedEntities,
  useRelatedEntities,
} from './useCatalogEntityRead';

type CurrentCatalogEntity = {
  entity: Entity;
  /**
   * The entities its relations name, read once for every panel: every
   * relation but the ones to what it owns, which the Ownership panel counts
   * by kind from the references alone.
   */
  related: RelatedEntities;
};

const CurrentCatalogEntityContext = createContext<
  CurrentCatalogEntity | undefined
>(undefined);

/** The entity a page shows, and the entities its relations name. */
export function CurrentCatalogEntityProvider({
  entity,
  children,
}: {
  entity: Entity;
  children: ReactNode;
}) {
  const refs = useMemo(
    () =>
      (entity.relations ?? [])
        .filter(relation => relation.type !== RELATION_OWNER_OF)
        .map(relation => relation.targetRef),
    [entity],
  );
  const related = useRelatedEntities(refs);
  const value = useMemo(() => ({ entity, related }), [entity, related]);
  return (
    <CurrentCatalogEntityContext.Provider value={value}>
      {children}
    </CurrentCatalogEntityContext.Provider>
  );
}

/** The entity of the page, inside `CurrentCatalogEntityProvider`. */
export function useCurrentCatalogEntity(): CurrentCatalogEntity {
  const value = useContext(CurrentCatalogEntityContext);
  if (!value) {
    throw new Error(
      'useCurrentCatalogEntity is used outside CurrentCatalogEntityProvider',
    );
  }
  return value;
}
