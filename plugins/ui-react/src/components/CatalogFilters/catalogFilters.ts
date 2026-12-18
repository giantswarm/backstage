import type { ReactNode } from 'react';

/**
 * Faceted filters over a catalog list (the shell's Customize tabs, and the
 * skill step of the agent wizard): each facet reads one value off an item,
 * the person picks any number of values per facet — an item stays when it has
 * one of them — and the facets combine, an item staying only when every facet
 * with picks keeps it. Each option's count is taken over the search and the
 * OTHER facets' picks, so it says what picking it would add.
 */

export type CatalogFacet<T> = {
  id: string;
  /** What the facet is about, named on its dropdown: "Source". */
  label: string;
  /**
   * The value an item has on this facet, or its values when it can have
   * several (tags); undefined or empty when it has none. An item with several
   * values is kept when any of them is picked, and counted under each.
   */
  value: (item: T) => string | readonly string[] | undefined;
  /** How a value reads in the dropdown; the value itself by default. */
  optionLabel?: (value: string) => string;
  /**
   * How a value is drawn in the dropdown's list, where it has a look of its
   * own elsewhere (a tool's effect badge); its label by default. The label
   * still names it for search, typeahead and the trigger.
   */
  optionContent?: (value: string) => ReactNode;
  /**
   * The order the options are offered in. Values it does not name follow, by
   * label. Without it: the most common value first, then by label.
   */
  order?: readonly string[];
  /**
   * Whether an item without a value is a choice in itself, so one value that
   * some items lack can narrow the list: a flag (Pinned, Starred, "Created
   * by: Me") or Tags (untagged). Off by default: there a missing value is one
   * not read yet or not matched, and the facet needs a value that some items
   * with one lack.
   */
  missingIsChoice?: boolean;
};

/**
 * The picked values per facet id. A missing, undefined or empty entry picks
 * every value of the facet.
 */
export type CatalogFilterSelection = Readonly<
  Record<string, readonly string[] | undefined>
>;

export type CatalogFilterOption = {
  id: string;
  label: string;
  /** How the option is drawn in the list, when not as its label. */
  content?: ReactNode;
  /**
   * How many items this option keeps, under the search and other picks;
   * left out where it cannot be counted (a catalog searched on its server,
   * whose counts do not take the search).
   */
  count?: number;
};

/** One facet as a filter bar draws it. */
export type CatalogFilterDimension = {
  id: string;
  label: string;
  options: CatalogFilterOption[];
  /** The picked option ids; empty when the facet keeps everything. */
  selected: string[];
};

function valuesOf<T>(facet: CatalogFacet<T>, item: T): readonly string[] {
  const value = facet.value(item);
  if (value === undefined) {
    return [];
  }
  // A value listed twice still counts the item once.
  return typeof value === 'string' ? [value] : [...new Set(value)];
}

function picksOf(
  selection: CatalogFilterSelection,
  facetId: string,
): readonly string[] {
  return selection[facetId] ?? [];
}

function matchesFacets<T>(
  item: T,
  facets: readonly CatalogFacet<T>[],
  selection: CatalogFilterSelection,
  except?: string,
): boolean {
  return facets.every(facet => {
    if (facet.id === except) {
      return true;
    }
    const picked = picksOf(selection, facet.id);
    if (picked.length === 0) {
      return true;
    }
    return valuesOf(facet, item).some(value => picked.includes(value));
  });
}

/** The items every facet's picks keep. */
export function applyCatalogFilters<T>(
  items: readonly T[],
  facets: readonly CatalogFacet<T>[],
  selection: CatalogFilterSelection,
): T[] {
  return items.filter(item => matchesFacets(item, facets, selection));
}

/** Whether any facet has a value picked. */
export function isCatalogFiltered(selection: CatalogFilterSelection): boolean {
  return Object.values(selection).some(
    values => values !== undefined && values.length > 0,
  );
}

/** Items per value, and how many items have any value (`[]` is none). */
function countValues<T>(
  items: readonly T[],
  facet: CatalogFacet<T>,
): { counts: Map<string, number>; withValue: number } {
  const counts = new Map<string, number>();
  let withValue = 0;
  for (const item of items) {
    const values = valuesOf(facet, item);
    if (values.length > 0) {
      withValue += 1;
    }
    for (const value of values) {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  return { counts, withValue };
}

function sortOptions<T>(
  facet: CatalogFacet<T>,
  catalogCounts: Map<string, number>,
  options: CatalogFilterOption[],
): CatalogFilterOption[] {
  const rank = (id: string) => {
    const index = facet.order?.indexOf(id) ?? -1;
    return index === -1 ? Number.POSITIVE_INFINITY : index;
  };
  return [...options].sort((a, b) => {
    if (facet.order) {
      const [rankA, rankB] = [rank(a.id), rank(b.id)];
      if (rankA !== rankB) {
        return rankA < rankB ? -1 : 1;
      }
    } else {
      const byCount =
        (catalogCounts.get(b.id) ?? 0) - (catalogCounts.get(a.id) ?? 0);
      if (byCount !== 0) {
        return byCount;
      }
    }
    return a.label.localeCompare(b.label);
  });
}

/**
 * The facets to draw, with their options and counts.
 *
 * A facet is drawn only when picking from it can narrow the catalog: a value
 * some of the items that have one lack (two repositories; `[a]` beside
 * `[a, b]` where an item can have several), or, for a facet whose missing
 * value is a choice (`missingIsChoice`), one value some items lack
 * (Favorites: "Starred"; Tags, untagged being a choice). One value every item has, one
 * value with the rest not read yet (one organization while agents load) or
 * no value at all (no favorites yet) make a dropdown with nothing to choose,
 * and it is left out — unless a pick on it is still standing, so it can be
 * undone.
 * Its options are the catalog's values (not the search's, so options do not
 * come and go while typing); each count is over the search and the other
 * facets' picks.
 *
 * @param items the whole catalog, unsearched
 * @param searched the catalog narrowed by the search
 */
export function catalogFilterDimensions<T>(
  items: readonly T[],
  searched: readonly T[],
  facets: readonly CatalogFacet<T>[],
  selection: CatalogFilterSelection,
): CatalogFilterDimension[] {
  const dimensions: CatalogFilterDimension[] = [];
  for (const facet of facets) {
    const picked = picksOf(selection, facet.id);
    const { counts: catalogCounts, withValue } = countValues(items, facet);
    // A picked value the catalog no longer holds stays offered, at zero, so
    // the pick that empties the list can be undone.
    const ids = new Set([...catalogCounts.keys(), ...picked]);
    // Picking a value narrows when some item it is weighed against lacks it:
    // any item where a missing value is a choice, an item with some other
    // value otherwise.
    const weighed = facet.missingIsChoice ? items.length : withValue;
    const canNarrow = [...catalogCounts.values()].some(
      count => count < weighed,
    );
    if (!canNarrow && picked.length === 0) {
      continue;
    }
    const narrowed = searched.filter(item =>
      matchesFacets(item, facets, selection, facet.id),
    );
    const { counts } = countValues(narrowed, facet);
    const options = [...ids].map(id => ({
      id,
      label: facet.optionLabel?.(id) ?? id,
      ...(facet.optionContent ? { content: facet.optionContent(id) } : {}),
      count: counts.get(id) ?? 0,
    }));
    dimensions.push({
      id: facet.id,
      label: facet.label,
      options: sortOptions(facet, catalogCounts, options),
      selected: [...picked],
    });
  }
  return dimensions;
}

/**
 * A short stable string for the current picks, to key a windowed list on so a
 * new filter starts again from the first page.
 */
export function catalogFilterKey(selection: CatalogFilterSelection): string {
  return Object.keys(selection)
    .filter(id => picksOf(selection, id).length > 0)
    .sort()
    .map(id => `${id}=${[...picksOf(selection, id)].sort().join(',')}`)
    .join('&');
}
