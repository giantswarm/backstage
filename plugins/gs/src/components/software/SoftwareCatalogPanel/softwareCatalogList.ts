import type { SortDescriptor } from '@backstage/ui';
import type {
  EntityFilterQuery,
  EntityOrderQuery,
  GetEntityFacetsResponse,
  QueryEntitiesInitialRequest,
} from '@backstage/catalog-client';
import {
  type Entity,
  parseEntityRef,
  RELATION_OWNED_BY,
  stringifyEntityRef,
} from '@backstage/catalog-model';
import type {
  CatalogFilterDimension,
  CatalogFilterSelection,
} from '@giantswarm/backstage-plugin-ui-react';
import { LIST_PAGE_SIZE } from '@giantswarm/backstage-plugin-ui-react';

/** A row of the shell's Catalog list: one entity of the software catalog. */
export type SoftwareCatalogRow = {
  /** The entity's reference, `kind:namespace/name`. */
  id: string;
  name: string;
  title?: string;
  kind: string;
  namespace: string;
  type?: string;
  /**
   * Its owner's whole reference (`group:default/team-a`), the value the
   * Owner column sorts by on the server, so the order reads alphabetically.
   */
  owner?: string;
  lifecycle?: string;
  description?: string;
  tags: string[];
};

/** The columns of the Catalog list, Name first and always shown. */
export const SOFTWARE_CATALOG_COLUMNS = [
  'name',
  'kind',
  'type',
  'owner',
  'lifecycle',
  'description',
  'tags',
  'namespace',
] as const;

export type SoftwareCatalogColumn = (typeof SOFTWARE_CATALOG_COLUMNS)[number];

export const SOFTWARE_CATALOG_COLUMN_LABELS: Record<
  SoftwareCatalogColumn,
  string
> = {
  name: 'Name',
  kind: 'Kind',
  type: 'Type',
  owner: 'Owner',
  lifecycle: 'Lifecycle',
  description: 'Description',
  tags: 'Tags',
  namespace: 'Namespace',
};

/**
 * What a person sees before choosing columns: the legacy catalog table's,
 * Tags and Namespace on request (most entities are in `default`, and the
 * Tags filter finds a tag faster than a column shows it).
 */
export const DEFAULT_SOFTWARE_CATALOG_COLUMNS: readonly SoftwareCatalogColumn[] =
  ['kind', 'type', 'owner', 'lifecycle', 'description'];

/** The columns a person chose, or the defaults before they chose any. */
export function visibleCatalogColumnsOf(
  saved: readonly string[],
): SoftwareCatalogColumn[] {
  const known = SOFTWARE_CATALOG_COLUMNS.filter(id => saved.includes(id));
  if (known.length === 0) {
    return [...DEFAULT_SOFTWARE_CATALOG_COLUMNS];
  }
  return known.filter(id => id !== 'name');
}

/**
 * The field the catalog sorts each sortable column by, on its server. The
 * description and the tags do not sort: a sentence and a list have no order
 * worth reading. Name sorts by the entity's name, the cell's first line;
 * Owner by the resolved owner's reference (`relations.ownedBy`), which the
 * cell shows whole: `spec.owner` holds what the YAML wrote (`team-a`,
 * `default/team-a`, `group:team-a` for one owner), which sorts apart from
 * what the cell shows.
 *
 * The catalog sorts by one field and keeps its own order among equal values.
 */
export const CATALOG_SORT_FIELDS: Partial<
  Record<SoftwareCatalogColumn, string>
> = {
  name: 'metadata.name',
  kind: 'kind',
  type: 'spec.type',
  owner: `relations.${RELATION_OWNED_BY}`,
  lifecycle: 'spec.lifecycle',
  namespace: 'metadata.namespace',
};

export const SOFTWARE_CATALOG_DEFAULT_SORT: SortDescriptor = {
  column: 'name',
  direction: 'ascending',
};

/** The fields a search matches, as the legacy catalog's search does. */
export const CATALOG_SEARCH_FIELDS = [
  'metadata.name',
  'metadata.title',
  'spec.profile.displayName',
];

/** One dropdown of the filter bar: a field the catalog counts values of. */
export type CatalogListFacet = {
  /** The facet's id, and the query parameter that picks in it. */
  id: string;
  label: string;
  /** The field the catalog filters and counts by. */
  field: string;
  /** How a value reads; the value itself by default. */
  optionLabel?: (value: string) => string;
  /** The order values are offered in; others follow by label. */
  order?: readonly string[];
};

/** The kind's id is its value in lower case, as the address writes it. */
export const KIND_FACET_ID = 'kind';

/** The kind the list opens with, as the legacy catalog does. */
export const DEFAULT_KIND = 'component';

/** `?kind=all`: every kind, rather than the default one. */
export const ALL_KINDS = 'all';

/** The kinds in the order of the legacy catalog's kind picker. */
const KIND_ORDER = [
  'component',
  'api',
  'system',
  'domain',
  'resource',
  'group',
  'user',
  'template',
  'location',
];

/**
 * An owner's reference whole, as the catalog sorts it: `kind:namespace/name`,
 * a bare name read as a group in `namespace`. Shortening it (`team-a` for a
 * group in `default`) would show the Owner column out of its order.
 */
export function ownerRefOf(ref: string, namespace = 'default'): string {
  try {
    return stringifyEntityRef(
      parseEntityRef(ref, {
        defaultKind: 'group',
        defaultNamespace: namespace,
      }),
    ).toLocaleLowerCase('en-US');
  } catch {
    return ref;
  }
}

/**
 * The filters, in the legacy catalog's order: its kind picker, then type,
 * owner, lifecycle, tags and namespace.
 */
export const CATALOG_FACETS: readonly CatalogListFacet[] = [
  {
    id: KIND_FACET_ID,
    label: 'Kind',
    field: 'kind',
    order: KIND_ORDER,
  },
  { id: 'type', label: 'Type', field: 'spec.type' },
  {
    id: 'owner',
    label: 'Owner',
    field: `relations.${RELATION_OWNED_BY}`,
    optionLabel: ref => ownerRefOf(ref),
  },
  { id: 'lifecycle', label: 'Lifecycle', field: 'spec.lifecycle' },
  { id: 'tags', label: 'Tags', field: 'metadata.tags' },
  { id: 'namespace', label: 'Namespace', field: 'metadata.namespace' },
];

/** The parameter a search is kept in. */
export const SEARCH_PARAM = 'q';
/** The parameters the sort is kept in: the column, and `desc` for descending. */
export const SORT_PARAM = 'sort';
export const SORT_DIRECTION_PARAM = 'order';

/** What the list shows, as its address keeps it. */
export type CatalogListView = {
  search: string;
  selection: CatalogFilterSelection;
  sort: SortDescriptor;
};

/**
 * The view an address names. Each filter is a parameter of its facet's id,
 * once per picked value (`?tags=go&tags=helm`); the kind, without one, is
 * the default kind, and `?kind=all` every kind. An unknown sort column is
 * the default sort.
 */
export function viewOf(params: URLSearchParams): CatalogListView {
  const selection: Record<string, string[]> = {};
  for (const facet of CATALOG_FACETS) {
    const values = params.getAll(facet.id).filter(Boolean);
    if (facet.id === KIND_FACET_ID) {
      if (values.length === 0) {
        selection[facet.id] = [DEFAULT_KIND];
      } else if (!values.includes(ALL_KINDS)) {
        selection[facet.id] = values.map(value => value.toLowerCase());
      }
    } else if (values.length > 0) {
      selection[facet.id] = values;
    }
  }
  const column = params.get(SORT_PARAM);
  const sort: SortDescriptor =
    column && column in CATALOG_SORT_FIELDS
      ? {
          column,
          direction:
            params.get(SORT_DIRECTION_PARAM) === 'desc'
              ? 'descending'
              : 'ascending',
        }
      : SOFTWARE_CATALOG_DEFAULT_SORT;
  return { search: params.get(SEARCH_PARAM) ?? '', selection, sort };
}

/**
 * `params` with the view written into it, every parameter of another
 * purpose (the page among them) kept. What is the default is left out.
 */
export function withView(
  params: URLSearchParams,
  view: CatalogListView,
): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const facet of CATALOG_FACETS) {
    next.delete(facet.id);
    const values = view.selection[facet.id] ?? [];
    if (facet.id === KIND_FACET_ID) {
      if (values.length === 0) {
        next.append(facet.id, ALL_KINDS);
        continue;
      }
      if (values.length === 1 && values[0] === DEFAULT_KIND) {
        continue;
      }
    }
    values.forEach(value => next.append(facet.id, value));
  }
  const search = view.search.trim();
  if (search) {
    next.set(SEARCH_PARAM, view.search);
  } else {
    next.delete(SEARCH_PARAM);
  }
  const isDefaultSort =
    view.sort.column === SOFTWARE_CATALOG_DEFAULT_SORT.column &&
    view.sort.direction === SOFTWARE_CATALOG_DEFAULT_SORT.direction;
  if (isDefaultSort) {
    next.delete(SORT_PARAM);
    next.delete(SORT_DIRECTION_PARAM);
  } else {
    next.set(SORT_PARAM, String(view.sort.column));
    if (view.sort.direction === 'descending') {
      next.set(SORT_DIRECTION_PARAM, 'desc');
    } else {
      next.delete(SORT_DIRECTION_PARAM);
    }
  }
  return next;
}

/**
 * The catalog filter of the picks, but those of `except`: within a facet
 * any picked value keeps an entity, the facets narrow each other.
 */
export function filterOf(
  selection: CatalogFilterSelection,
  except?: string,
): EntityFilterQuery {
  const filter: Record<string, string[]> = {};
  for (const facet of CATALOG_FACETS) {
    const values = selection[facet.id];
    if (facet.id !== except && values && values.length > 0) {
      filter[facet.field] = [...values];
    }
  }
  return filter;
}

/** The fields a row reads, so the catalog sends no more than the list shows. */
const ROW_FIELDS = [
  'kind',
  'metadata.name',
  'metadata.namespace',
  'metadata.title',
  'metadata.description',
  'metadata.tags',
  'spec.type',
  'spec.owner',
  'spec.lifecycle',
  'relations',
];

/** The request of one page of the list: filtered, searched and sorted on the server. */
export function pageRequestOf(
  view: CatalogListView,
  page: number,
): QueryEntitiesInitialRequest {
  const field =
    CATALOG_SORT_FIELDS[view.sort.column as SoftwareCatalogColumn] ??
    CATALOG_SORT_FIELDS.name!;
  const order = view.sort.direction === 'descending' ? 'desc' : 'asc';
  // One field: the catalog sorts by no more, and logs a warning (a Sentry
  // event) for every read that sends a second.
  const orderFields: EntityOrderQuery = [{ field, order }];
  const term = view.search.trim();
  return {
    filter: filterOf(view.selection),
    orderFields,
    ...(term
      ? { fullTextFilter: { term, fields: CATALOG_SEARCH_FIELDS } }
      : {}),
    fields: ROW_FIELDS,
    limit: LIST_PAGE_SIZE,
    offset: (Math.max(1, page) - 1) * LIST_PAGE_SIZE,
  };
}

/**
 * The facet requests the filter bar needs: each facet is counted under the
 * other facets' picks, so its counts say what picking a value would keep.
 * Facets whose filters are the same share one request. The search is not
 * in them: the catalog counts facets without it.
 */
export function facetRequestsOf(
  selection: CatalogFilterSelection,
): { filter: EntityFilterQuery; facets: string[] }[] {
  const byFilter = new Map<
    string,
    { filter: EntityFilterQuery; facets: string[] }
  >();
  for (const facet of CATALOG_FACETS) {
    const filter = filterOf(selection, facet.id);
    const key = JSON.stringify(filter);
    const request = byFilter.get(key) ?? { filter, facets: [] };
    request.facets.push(facet.field);
    byFilter.set(key, request);
  }
  return [...byFilter.values()];
}

/**
 * The filter bar's dropdowns from the catalog's facet counts. A value's id
 * is its value (a kind's in lower case); its count is left out while a
 * search narrows the list, which the catalog's counts do not take. A facet
 * is drawn when it has two values or more to pick from, or a pick standing;
 * a picked value the catalog no longer has stays, at 0, so it can be
 * undone.
 */
export function catalogDimensionsOf(
  facets: GetEntityFacetsResponse['facets'],
  selection: CatalogFilterSelection,
  isSearched: boolean,
): CatalogFilterDimension[] {
  const dimensions: CatalogFilterDimension[] = [];
  for (const facet of CATALOG_FACETS) {
    const isKind = facet.id === KIND_FACET_ID;
    const counts = new Map<string, { label: string; count: number }>();
    for (const { value, count } of facets[facet.field] ?? []) {
      const id = isKind ? value.toLowerCase() : value;
      const known = counts.get(id);
      counts.set(id, {
        label: known?.label ?? facet.optionLabel?.(value) ?? value,
        count: (known?.count ?? 0) + count,
      });
    }
    const picked = [...(selection[facet.id] ?? [])];
    for (const id of picked) {
      if (!counts.has(id)) {
        counts.set(id, { label: facet.optionLabel?.(id) ?? id, count: 0 });
      }
    }
    if (counts.size < 2 && picked.length === 0) {
      continue;
    }
    const rank = (id: string) => {
      const index = facet.order?.indexOf(id) ?? -1;
      return index === -1 ? Number.POSITIVE_INFINITY : index;
    };
    const options = [...counts.entries()]
      .map(([id, { label, count }]) => ({
        id,
        label,
        ...(isSearched ? {} : { count }),
      }))
      .sort((a, b) => {
        const [rankA, rankB] = [rank(a.id), rank(b.id)];
        if (rankA !== rankB) {
          return rankA < rankB ? -1 : 1;
        }
        return a.label.localeCompare(b.label);
      });
    dimensions.push({
      id: facet.id,
      label: facet.label,
      options,
      selected: picked,
    });
  }
  return dimensions;
}

/** An entity as a row of the list. */
export function catalogRowOf(entity: Entity): SoftwareCatalogRow {
  const namespace = entity.metadata.namespace ?? 'default';
  const spec = (entity.spec ?? {}) as Record<string, unknown>;
  const text = (value: unknown) =>
    typeof value === 'string' && value.trim() ? value : undefined;
  const ownerRef = entity.relations?.find(
    relation => relation.type === RELATION_OWNED_BY,
  )?.targetRef;
  const specOwner = text(spec.owner);
  const owner = ownerRef ?? specOwner;
  return {
    id: stringifyEntityRef({
      kind: entity.kind,
      namespace,
      name: entity.metadata.name,
    }),
    name: entity.metadata.name,
    title: text(entity.metadata.title),
    kind: entity.kind,
    namespace,
    type: text(spec.type),
    owner: owner ? ownerRefOf(owner, namespace) : undefined,
    lifecycle: text(spec.lifecycle),
    description: text(entity.metadata.description),
    tags: entity.metadata.tags ?? [],
  };
}

/** Whether the picks narrow the list to exactly one kind. */
export function isOneKind(selection: CatalogFilterSelection): boolean {
  return (selection[KIND_FACET_ID] ?? []).length === 1;
}

/**
 * The Catalog list's address with the given picks and nothing else
 * (`/software/catalog?kind=api&owner=group%3Adefault%2Fteam-a`), for links
 * into it from an entity's page. No kind picked is every kind.
 */
export function catalogListHref(
  catalog: string,
  selection: CatalogFilterSelection,
): string {
  const search = withView(new URLSearchParams(), {
    search: '',
    selection: { [KIND_FACET_ID]: [], ...selection },
    sort: SOFTWARE_CATALOG_DEFAULT_SORT,
  }).toString();
  return search ? `${catalog}?${search}` : catalog;
}
