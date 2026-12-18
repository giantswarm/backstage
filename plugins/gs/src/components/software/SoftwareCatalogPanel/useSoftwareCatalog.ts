import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApi } from '@backstage/core-plugin-api';
import { catalogApiRef } from '@backstage/plugin-catalog-react';
import type { GetEntityFacetsResponse } from '@backstage/catalog-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  type CatalogFilterDimension,
  isAwaitingData,
  usePageParam,
} from '@giantswarm/backstage-plugin-ui-react';
import type { SortDescriptor } from '@backstage/ui';
import {
  type CatalogListView,
  catalogDimensionsOf,
  catalogRowOf,
  facetRequestsOf,
  pageRequestOf,
  type SoftwareCatalogRow,
  viewOf,
  withView,
} from './softwareCatalogList';

/** How long typing rests before the search goes to the catalog. */
export const SEARCH_DEBOUNCE_MS = 300;

/**
 * The Catalog list's view, kept in the address so a reload or a shared link
 * opens it: the search (`?q=`), the filters (a parameter per facet), the sort
 * (`?sort=` and `?order=desc`), and the page (`usePageParam`), which a new
 * search, filter or sort sets back to the first. The search field answers
 * at once; the address, and the catalog, follow once typing rests.
 */
export function useCatalogListView() {
  const [params, setParams] = useSearchParams();
  const view = useMemo(() => viewOf(params), [params]);
  const [searchInput, setSearchInput] = useState(view.search);

  const write = useCallback(
    (change: (view: CatalogListView) => CatalogListView) =>
      setParams(current => withView(current, change(viewOf(current))), {
        replace: true,
      }),
    [setParams],
  );

  // The address follows the field once typing rests; a search the address
  // changed (Back, a link) shows in the field.
  const written = useRef(view.search);
  useEffect(() => {
    if (searchInput === written.current) {
      return undefined;
    }
    const timer = setTimeout(() => {
      written.current = searchInput;
      write(current => ({ ...current, search: searchInput }));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput, write]);
  useEffect(() => {
    if (view.search !== written.current) {
      written.current = view.search;
      setSearchInput(view.search);
    }
  }, [view.search]);

  const select = useCallback(
    (facetId: string, values: readonly string[]) =>
      write(current => ({
        ...current,
        selection: { ...current.selection, [facetId]: [...values] },
      })),
    [write],
  );
  const clear = useCallback(
    () => write(current => ({ ...current, selection: {} })),
    [write],
  );
  // The search too, at once: the way back from a view the catalog failed on.
  const clearAll = useCallback(() => {
    written.current = '';
    setSearchInput('');
    write(current => ({ ...current, search: '', selection: {} }));
  }, [write]);
  const setSort = useCallback(
    (sort: SortDescriptor) => write(current => ({ ...current, sort })),
    [write],
  );

  const listKey = JSON.stringify([
    view.search.trim(),
    view.selection,
    view.sort,
  ]);
  const [page, setPage] = usePageParam({ resetKey: listKey });

  return {
    view,
    searchInput,
    setSearchInput,
    select,
    clear,
    clearAll,
    setSort,
    page,
    setPage,
  };
}

/** The catalog list's queries are not kept in the browser: one per page and search. */
const NOT_PERSISTED = { persist: false } as const;

const NO_FACETS: GetEntityFacetsResponse['facets'] = {};

export type SoftwareCatalogData = {
  /** The rows of the page shown. */
  rows: SoftwareCatalogRow[];
  /** How many entities the search and filters keep, over every page. */
  total: number;
  /** Whether the first answer has not come yet. */
  isLoading: boolean;
  /** Why the list could not be read, with nothing to show. */
  error?: Error;
  /** Whether a new page or view is being read over the one shown. */
  isFetching: boolean;
  retry: () => void;
  dimensions: CatalogFilterDimension[];
  /** Why the filters' values could not be read; the list is still shown. */
  facetsError?: Error;
  retryFacets: () => void;
  /**
   * How many entities the catalog holds under every pick but the kind's,
   * from the kind's counts; undefined until they are read.
   */
  kindTotal?: number;
};

/**
 * One page of the software catalog, read as the signed-in person: filtered,
 * searched, sorted and paged by the catalog backend (`queryEntities` with an
 * offset), so a catalog of thousands of entities sends 50 at a time. The
 * filter bar's values and counts come from `getEntityFacets`, each facet
 * under the other facets' picks.
 */
export function useSoftwareCatalog(
  view: CatalogListView,
  page: number,
): SoftwareCatalogData {
  const catalogApi = useApi(catalogApiRef);
  const request = useMemo(() => pageRequestOf(view, page), [view, page]);
  const list = useQuery({
    queryKey: ['software-catalog', 'entities', request],
    queryFn: () => catalogApi.queryEntities(request),
    placeholderData: keepPreviousData,
    meta: NOT_PERSISTED,
  });

  const facetRequests = useMemo(
    () => facetRequestsOf(view.selection),
    [view.selection],
  );
  // One query for every facet request, so `keepPreviousData` carries the
  // last answer across a pick: per-request queries (`useQueries`) start each
  // new key empty, and the dropdowns that had no pick would vanish until
  // their counts came back.
  const facetQuery = useQuery({
    queryKey: ['software-catalog', 'facets', facetRequests],
    queryFn: async () => {
      const answers = await Promise.all(
        facetRequests.map(facetRequest =>
          catalogApi.getEntityFacets(facetRequest),
        ),
      );
      const merged: GetEntityFacetsResponse['facets'] = {};
      for (const answer of answers) {
        Object.assign(merged, answer.facets);
      }
      return merged;
    },
    placeholderData: keepPreviousData,
    meta: NOT_PERSISTED,
  });
  // The last facets read, for while a read fails: the bar keeps its shape.
  const lastFacets = useRef<GetEntityFacetsResponse['facets']>();
  if (facetQuery.data) {
    lastFacets.current = facetQuery.data;
  }
  const facets = facetQuery.data ?? lastFacets.current ?? NO_FACETS;
  const facetsError = facetQuery.data
    ? undefined
    : ((facetQuery.error as Error | null) ?? undefined);
  const facetsRead = Boolean(facetQuery.data) && !facetQuery.isPlaceholderData;
  const isSearched = view.search.trim() !== '';
  const dimensions = useMemo(
    () => catalogDimensionsOf(facets, view.selection, isSearched),
    [facets, view.selection, isSearched],
  );
  const kindTotal = facetsRead
    ? (facets.kind ?? []).reduce((sum, { count }) => sum + count, 0)
    : undefined;

  const { refetch: refetchFacets } = facetQuery;
  const retryFacets = useCallback(() => {
    refetchFacets();
  }, [refetchFacets]);

  const rows = useMemo(
    () => (list.data?.items ?? []).map(catalogRowOf),
    [list.data],
  );

  return {
    rows,
    total: list.data?.totalItems ?? 0,
    isLoading: !list.data && isAwaitingData(list),
    error: list.data ? undefined : ((list.error as Error | null) ?? undefined),
    isFetching: list.isFetching,
    retry: list.refetch,
    dimensions,
    facetsError,
    retryFacets,
    kindTotal,
  };
}
