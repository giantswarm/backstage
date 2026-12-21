import { type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Alert,
  Button,
  Cell,
  CellText,
  type ColumnConfig,
  Flex,
  Table,
  Text,
} from '@backstage/ui';
import {
  CatalogNoMatch,
  EmptyStateCard,
  ListToolbar,
  LoadingIndicator,
  Pager,
  pageCountOf,
  ROW_TAGS_MAX,
  StackedRowList,
  TAGS_COLUMN_MIN_WIDTH,
  TagList,
  usePhoneLayout,
  useTableColumns,
} from '@giantswarm/backstage-plugin-ui-react';
import { useMainSessionEnd } from '@giantswarm/backstage-plugin-gs-react';
import {
  CATALOG_SORT_FIELDS,
  isOneKind,
  SOFTWARE_CATALOG_COLUMN_LABELS,
  SOFTWARE_CATALOG_COLUMNS,
  SOFTWARE_CATALOG_DEFAULT_SORT,
  type SoftwareCatalogColumn,
  type SoftwareCatalogRow,
  visibleCatalogColumnsOf,
} from './softwareCatalogList';
import { useCatalogListView, useSoftwareCatalog } from './useSoftwareCatalog';

/** Where the list keeps a person's columns, per browser. */
export const SOFTWARE_CATALOG_TABLE_ID = 'software-catalog';

const PICKER_OPTIONS = SOFTWARE_CATALOG_COLUMNS.map(id => ({
  id,
  label: SOFTWARE_CATALOG_COLUMN_LABELS[id],
  isFixed: id === 'name',
}));

/** The dash of a value that is not there. */
function Missing() {
  return (
    <Text variant="body-medium" color="secondary">
      —
    </Text>
  );
}

/**
 * A value's cell, cut to one line with the whole value on hover, or its
 * dash. A function, not a component: the table needs a `Cell` or
 * `CellText` at the top of what a column returns.
 */
function valueCell(value: string | undefined) {
  return value ? (
    <CellText title={value} />
  ) : (
    <Cell>
      <Missing />
    </Cell>
  );
}

/** The entity's name and, where it has one of its own, its title under it. */
function nameCell(row: SoftwareCatalogRow) {
  const title = row.title && row.title !== row.name ? row.title : undefined;
  return (
    <Cell>
      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Text variant="body-medium" truncate title={row.name}>
          {row.name}
        </Text>
        {title && (
          <Text variant="body-small" color="secondary" truncate title={title}>
            {title}
          </Text>
        )}
      </div>
    </Cell>
  );
}

/**
 * Each column's least width, in px: the larger of its header (the label
 * plus 44px of sort arrow and padding) and its usual content on one line
 * ("experimental", "openapi"). Free text (the name, the description, an
 * owner's whole reference) gets less and ends in an ellipsis, the whole value
 * on hover. Tags get room for a few short ones on a line (ui-react's floor).
 */
const MIN_WIDTHS: Record<SoftwareCatalogColumn, number> = {
  name: 160,
  kind: 104,
  type: 104,
  owner: 160,
  lifecycle: 128,
  description: 200,
  tags: TAGS_COLUMN_MIN_WIDTH,
  namespace: 128,
};

type ColumnSpec = Omit<ColumnConfig<SoftwareCatalogRow>, 'id' | 'label'>;

const COLUMN_SPECS: Record<SoftwareCatalogColumn, ColumnSpec> = {
  name: {
    isRowHeader: true,
    defaultWidth: '2fr',
    minWidth: MIN_WIDTHS.name,
    cell: nameCell,
  },
  kind: {
    defaultWidth: '1fr',
    minWidth: MIN_WIDTHS.kind,
    cell: row => valueCell(row.kind),
  },
  type: {
    defaultWidth: '1fr',
    minWidth: MIN_WIDTHS.type,
    cell: row => valueCell(row.type),
  },
  owner: {
    defaultWidth: '1.2fr',
    minWidth: MIN_WIDTHS.owner,
    cell: row => valueCell(row.owner),
  },
  lifecycle: {
    defaultWidth: '1fr',
    minWidth: MIN_WIDTHS.lifecycle,
    cell: row => valueCell(row.lifecycle),
  },
  description: {
    defaultWidth: '3fr',
    minWidth: MIN_WIDTHS.description,
    cell: row => valueCell(row.description),
  },
  tags: {
    defaultWidth: '1.2fr',
    minWidth: MIN_WIDTHS.tags,
    // As many tags as fit on one line, then "+N": the row keeps its height.
    cell: row =>
      row.tags.length > 0 ? (
        <Cell>
          <TagList tags={row.tags} max={ROW_TAGS_MAX} oneLine />
        </Cell>
      ) : (
        valueCell(undefined)
      ),
  },
  namespace: {
    defaultWidth: '1fr',
    minWidth: MIN_WIDTHS.namespace,
    cell: row => valueCell(row.namespace),
  },
};

/** At phone width, one row per entity: its name and title, then its facts. */
function CatalogStackedList({ rows }: { rows: SoftwareCatalogRow[] }) {
  return (
    <StackedRowList
      aria-label="Catalog"
      rows={rows.map(row => ({
        id: row.id,
        title: row.title ?? row.name,
        facts: [row.kind, row.type, row.owner, row.lifecycle],
      }))}
    />
  );
}

/**
 * The Software page's Catalog tab: the software catalog the classic
 * `/catalog` shows, read as the signed-in person and paged on the catalog's
 * server, 50 entities at a time. Components first, as the classic page
 * opens; a search, the classic page's filters as dropdowns (Kind, Type,
 * Owner, Lifecycle, Tags, Namespace), a column picker at the end of the
 * filter bar and headers that sort. The view is kept in the address. Rows
 * do not open a page yet. Mounted inside the gs `QueryClientProvider` (the
 * Software page's `SoftwareAppsProvider` holds one).
 */
export function SoftwareCatalogPanel() {
  const isPhone = usePhoneLayout();
  const sessionEnd = useMainSessionEnd();
  const {
    view,
    searchInput,
    setSearchInput,
    select,
    clear,
    clearAll,
    setSort,
    page,
    setPage,
  } = useCatalogListView();
  const sort = isPhone ? SOFTWARE_CATALOG_DEFAULT_SORT : view.sort;
  const data = useSoftwareCatalog(
    isPhone ? { ...view, sort: SOFTWARE_CATALOG_DEFAULT_SORT } : view,
    page,
  );
  // Whether the catalog has answered once, or failed to: from then on the
  // toolbar stays.
  const hasAnswered = useRef(false);
  if (!data.isLoading) {
    hasAnswered.current = true;
  }

  const { visibleColumns: saved, saveVisibleColumns } = useTableColumns(
    SOFTWARE_CATALOG_TABLE_ID,
  );
  const visibleColumns = useMemo(() => visibleCatalogColumnsOf(saved), [saved]);
  const setVisibleColumns = useCallback(
    (columns: string[]) => saveVisibleColumns(['name', ...columns]),
    [saveVisibleColumns],
  );
  // Kind says nothing while the list shows one kind.
  const oneKind = isOneKind(view.selection);
  const columns = useMemo<ColumnConfig<SoftwareCatalogRow>[]>(
    () =>
      (['name', ...visibleColumns] as SoftwareCatalogColumn[])
        .filter(id => !(id === 'kind' && oneKind))
        .map(id => ({
          id,
          label: SOFTWARE_CATALOG_COLUMN_LABELS[id],
          isSortable: id in CATALOG_SORT_FIELDS,
          ...COLUMN_SPECS[id],
        })),
    [visibleColumns, oneKind],
  );

  // A page past the last (a shared link to a list that has shrunk) shows
  // the last.
  const pageCount = pageCountOf(data.total);
  useEffect(() => {
    if (!data.isFetching && data.total > 0 && page > pageCount) {
      setPage(pageCount);
    }
  }, [data.isFetching, data.total, page, pageCount, setPage]);

  const isSearched = view.search.trim() !== '';
  const isFiltered = Object.values(view.selection).some(
    values => values && values.length > 0,
  );
  const otherPicks = Object.entries(view.selection).some(
    ([id, values]) => id !== 'kind' && values && values.length > 0,
  );

  // Until the catalog first answers there is nothing to filter: one
  // indicator for the page. After that the toolbar stays, whatever a read
  // brings, so a search or a pick that failed can be changed in place.
  if (data.isLoading && !hasAnswered.current) {
    return <LoadingIndicator label="Reading the catalog…" />;
  }
  if (data.error && sessionEnd) {
    return (
      <EmptyStateCard
        title="Could not read the catalog"
        description="Your session in this browser ended. Sign in again to see it."
      />
    );
  }
  // The kind's counts are taken under every other pick: with none, they
  // add up to the whole catalog.
  if (
    !data.error &&
    !data.isLoading &&
    data.total === 0 &&
    !isSearched &&
    !otherPicks &&
    data.kindTotal === 0
  ) {
    return (
      <EmptyStateCard
        title="The catalog is empty"
        description="No component, API, system or other entity is registered in the software catalog yet."
      />
    );
  }

  let list: ReactNode;
  if (data.error) {
    list = (
      <Alert
        role="alert"
        status="danger"
        title="Could not read the catalog"
        description={data.error.message}
        customActions={
          <Flex gap="2">
            <Button size="small" variant="secondary" onPress={data.retry}>
              Try again
            </Button>
            {(isSearched || isFiltered) && (
              <Button size="small" variant="secondary" onPress={clearAll}>
                {isSearched ? 'Clear search and filters' : 'Clear filters'}
              </Button>
            )}
          </Flex>
        }
      />
    );
  } else if (data.isLoading) {
    list = <LoadingIndicator label="Reading the catalog…" />;
  } else if (data.total === 0) {
    list = (
      <CatalogNoMatch
        plural="entities"
        search={view.search}
        isFiltered={isFiltered}
        onClearFilters={clear}
      />
    );
  } else {
    list = (
      <Flex
        direction="column"
        gap="3"
        // Dimmed while the next page or view is read over this one.
        style={{ opacity: data.isFetching ? 0.6 : undefined }}
        aria-busy={data.isFetching || undefined}
      >
        {isPhone ? (
          <CatalogStackedList rows={data.rows} />
        ) : (
          <Table<SoftwareCatalogRow>
            columnConfig={columns}
            data={data.rows}
            pagination={{ type: 'none' }}
            sort={{ descriptor: sort, onSortChange: setSort }}
          />
        )}
        <Pager page={page} total={data.total} onPageChange={setPage} />
      </Flex>
    );
  }

  return (
    <Flex direction="column" gap="4">
      <ListToolbar
        search={{
          label: 'Search the catalog',
          value: searchInput,
          onChange: setSearchInput,
        }}
        filters={{
          dimensions: data.dimensions,
          onSelect: select,
          onClear: clear,
        }}
        columns={{
          options: PICKER_OPTIONS,
          visible: visibleColumns,
          onChange: setVisibleColumns,
        }}
      />
      {data.facetsError && (
        <Alert
          status="warning"
          title="Could not read the filters’ values"
          description={`The list is shown, but its filters may miss values: ${data.facetsError.message}`}
          customActions={
            <Button size="small" variant="secondary" onPress={data.retryFacets}>
              Try again
            </Button>
          }
        />
      )}
      {list}
    </Flex>
  );
}
