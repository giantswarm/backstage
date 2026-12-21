import { type MouseEvent, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { makeStyles } from '@material-ui/core';
import {
  Alert,
  Button,
  Cell,
  CellText,
  type ColumnConfig,
  Flex,
  Link,
  type SortDescriptor,
  Table,
  Text,
} from '@backstage/ui';
import {
  type CatalogFacet,
  CatalogNoMatch,
  ListToolbar,
  EmptyStateCard,
  formatLocalDateFull,
  getRelativeDate,
  isSearchableList,
  LoadingIndicator,
  matchesQuery,
  StackedRowList,
  UnreachableInstallationsAlert,
  useCatalogFilters,
  Pager,
  pageOf,
  usePageParam,
  usePhoneLayout,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  useClusterAccessStatus,
  useSignInAgain,
} from '@giantswarm/backstage-plugin-gs-react';
import { useDeploymentsData } from '../../deployments/DeploymentsDataProvider';
import { useSoftwareAppsState } from '../SoftwareAppsProvider';
import { SoftwareAppStatusDot } from '../SoftwareAppStatusDot';
import { type SoftwareLinks, useSoftwareLinks } from '../SoftwareLinks';
import { appAddressOf } from '../softwareAppAddress';
import {
  APP_STATUS_ORDER,
  appStatusLabel,
  appKindLabel,
  appRowKey,
  clusterTypeLabel,
  componentLabel,
  replicasLabel,
  SOFTWARE_APP_COLUMN_LABELS,
  SOFTWARE_APP_COLUMNS,
  SOFTWARE_APPS_DEFAULT_SORT,
  type SoftwareAppColumn,
  type SoftwareAppRow,
  sortSoftwareAppRows,
  sourceLabel,
} from './softwareAppColumns';

/** Why a list that needs the portal session shows nothing while it is gone. */
const SESSION_ENDED_DESCRIPTION =
  'Your session in this browser ended. Sign in again to see them.';

/**
 * The list's dropdowns: the legacy Deployments list's filters, the
 * installation picker among them as the Environment dropdown.
 */
export const APP_FACETS: CatalogFacet<SoftwareAppRow>[] = [
  {
    id: 'environment',
    label: 'Environment',
    value: row => row.installationName,
  },
  {
    id: 'cluster',
    label: 'Cluster',
    value: row => row.clusterName,
  },
  {
    id: 'clusterType',
    label: 'Cluster type',
    value: row => row.clusterType,
    optionLabel: clusterTypeLabel,
  },
  {
    id: 'namespace',
    label: 'Namespace',
    value: row => row.namespace,
  },
  {
    id: 'kind',
    label: 'Kind',
    value: row => row.kind,
    optionLabel: appKindLabel,
  },
  {
    id: 'status',
    label: 'Status',
    value: row => row.status,
    optionLabel: appStatusLabel,
    order: APP_STATUS_ORDER,
  },
  {
    id: 'version',
    label: 'Version',
    value: row => row.version || undefined,
  },
  {
    id: 'component',
    label: 'Component',
    value: row => componentLabel(row),
  },
  {
    id: 'label',
    label: 'Label',
    value: row => row.labels,
  },
];

/** The column picker's options: the columns a list offers, Name fixed. */
function pickerOptionsOf(columns: readonly SoftwareAppColumn[]) {
  return columns.map(id => ({
    id,
    label: SOFTWARE_APP_COLUMN_LABELS[id],
    isFixed: id === 'name',
  }));
}

/** The text a search matches, token by token, as the shell's other lists do. */
function searchText(row: SoftwareAppRow): string {
  return [
    row.name,
    row.chartName,
    row.namespace,
    row.clusterName,
    row.installationName,
    componentLabel(row),
  ]
    .filter(Boolean)
    .join(' ');
}

/** The dash of a value that is not there. */
function Missing() {
  return (
    <Text variant="body-medium" color="secondary">
      —
    </Text>
  );
}

/**
 * A value's cell, or its dash. A function, not a component: the table needs
 * a `Cell` or `CellText` at the top of what a column returns.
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

/**
 * The version an app runs and, where its last attempt was at another one
 * (an upgrade that has not gone through), that version under it.
 */
function versionCell(row: SoftwareAppRow) {
  if (!row.version) {
    return (
      <Cell>
        <Missing />
      </Cell>
    );
  }
  const attempted =
    row.attemptedVersion && row.attemptedVersion !== row.version
      ? row.attemptedVersion
      : undefined;
  return (
    <Cell>
      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Text variant="body-medium" truncate title={row.version}>
          {row.version}
        </Text>
        {attempted && (
          <Text
            variant="body-small"
            color="warning"
            truncate
            title={`Attempted version: ${attempted}`}
          >
            Attempted {attempted}
          </Text>
        )}
      </div>
    </Cell>
  );
}

/**
 * Each column's least width, in px, measured in fixture mode: the larger of
 * its header (the label plus 44px of sort arrow and padding) and its usual
 * content on one line — "Suspended", "HelmRelease", "about 2 months ago".
 * The default columns add up to 960px, within a 1280px window's 960px of content
 * beside the rail; past that the table scrolls sideways. Free text (the
 * name, a cluster, a namespace, a component) gets less and ends in an
 * ellipsis, the whole value on hover.
 */
const MIN_WIDTHS: Record<SoftwareAppColumn, number> = {
  name: 140,
  status: 112,
  environment: 128,
  cluster: 112,
  clusterType: 160,
  namespace: 112,
  kind: 104,
  component: 128,
  chart: 100,
  source: 140,
  version: 100,
  replicas: 104,
  updated: 152,
};

/** One short unit on one line: a date, a count. */
const NO_WRAP = { whiteSpace: 'nowrap' } as const;

const useStyles = makeStyles({
  // The whole row opens its app for the mouse (see `openRowOnClick`).
  rows: {
    // Only a row with an app's link opens on a click.
    '& tbody [role=row]:has(a[href])': {
      cursor: 'pointer',
    },
  },
});

/** The app's page, where the list has the Software section's links. */
function appHref(
  links: SoftwareLinks | undefined,
  row: SoftwareAppRow,
): string | undefined {
  const address = appAddressOf(row);
  return links && address ? links.app(address) : undefined;
}

/** The name, a link to the app's page where it has one. */
function nameCell(row: SoftwareAppRow, href: string | undefined) {
  if (!href) {
    return <CellText title={row.name} />;
  }
  return (
    <Cell>
      {/* A flex row, so the link is a flex item its ellipsis can apply to. */}
      <span style={{ display: 'flex', minWidth: 0 }}>
        <Link
          href={href}
          data-app-id={row.id}
          variant="body-medium"
          truncate
          title={row.name}
          style={{ minWidth: 0 }}
        >
          {row.name}
        </Link>
      </span>
    </Cell>
  );
}

type ColumnSpec = Omit<ColumnConfig<SoftwareAppRow>, 'id' | 'label'>;

/**
 * Every column of the list, built once per clock, so the table keeps its
 * column identities between renders.
 */
function buildColumnSpecs(
  now: Date,
  links: SoftwareLinks | undefined,
): Record<SoftwareAppColumn, ColumnSpec> {
  return {
    name: {
      isRowHeader: true,
      defaultWidth: '2fr',
      minWidth: MIN_WIDTHS.name,
      cell: row => nameCell(row, appHref(links, row)),
    },
    status: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.status,
      cell: row =>
        row.status ? (
          <Cell>
            <SoftwareAppStatusDot status={row.status} />
          </Cell>
        ) : (
          <Cell>
            <Missing />
          </Cell>
        ),
    },
    environment: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.environment,
      cell: row => <CellText title={row.installationName} />,
    },
    cluster: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.cluster,
      cell: row => valueCell(row.clusterName),
    },
    clusterType: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.clusterType,
      cell: row =>
        valueCell(row.clusterType ? clusterTypeLabel(row.clusterType) : ''),
    },
    namespace: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.namespace,
      cell: row => valueCell(row.namespace),
    },
    kind: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.kind,
      cell: row => valueCell(appKindLabel(row.kind)),
    },
    component: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.component,
      cell: row => valueCell(componentLabel(row)),
    },
    chart: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.chart,
      cell: row => valueCell(row.chartName),
    },
    source: {
      defaultWidth: '1.2fr',
      minWidth: MIN_WIDTHS.source,
      cell: row => valueCell(sourceLabel(row)),
    },
    version: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.version,
      cell: row => versionCell(row),
    },
    replicas: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.replicas,
      cell: row => valueCell(replicasLabel(row)),
    },
    updated: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.updated,
      cell: row =>
        row.updated ? (
          <Cell>
            <Text
              variant="body-medium"
              color="secondary"
              title={formatLocalDateFull(row.updated)}
              style={NO_WRAP}
            >
              {getRelativeDate(row.updated, now)}
            </Text>
          </Cell>
        ) : (
          <Cell>
            <Missing />
          </Cell>
        ),
    },
  };
}

/**
 * At phone width, one row per app: its name and state, then where it runs
 * and its version.
 */
function AppStackedList({
  rows,
  links,
  label,
}: {
  rows: SoftwareAppRow[];
  links: SoftwareLinks | undefined;
  label: string;
}) {
  return (
    <StackedRowList
      aria-label={label}
      rows={rows.map(row => ({
        id: row.id,
        href: appHref(links, row),
        title: row.name,
        status: row.status ? (
          <SoftwareAppStatusDot status={row.status} />
        ) : undefined,
        facts: [row.installationName, row.clusterName, row.version],
      }))}
    />
  );
}

/**
 * The environments whose apps could not be read, as the shell's other lists
 * name theirs, with a sign-in where one expired. With no app to show it is
 * the list's answer, a danger card; otherwise a warning above the list once
 * every environment has answered.
 */
function UnlistedEnvironments({ everything }: { everything: boolean }) {
  const { unlistedInstallations, isLoading, retry } = useDeploymentsData();
  const access = useClusterAccessStatus();
  const signInAgain = useSignInAgain();
  const failures = useMemo(
    () =>
      Object.fromEntries(
        unlistedInstallations.map(({ installation, reason }) => [
          installation,
          { reason },
        ]),
      ),
    [unlistedInstallations],
  );
  const expired = unlistedInstallations.some(({ installation }) =>
    access.some(
      entry =>
        entry.installation === installation &&
        entry.state === 'session-expired',
    ),
  );
  return (
    <UnreachableInstallationsAlert
      installations={unlistedInstallations.map(
        ({ installation }) => installation,
      )}
      failures={failures}
      resourceName="apps"
      isLoading={isLoading}
      onRetry={retry}
      everything={
        everything ? { title: 'Could not read your apps' } : undefined
      }
      actions={
        expired ? (
          <Button size="small" variant="secondary" onPress={signInAgain}>
            Sign in again
          </Button>
        ) : undefined
      }
    />
  );
}

/**
 * The environments whose OCIRepositories could not be read: their apps are
 * listed, but a HelmRelease of an OCI chart without its chart's name, and so
 * without its replicas and component. A warning of its own, as the classic
 * Deployments list names the failed read in its error box.
 */
const INCOMPLETE_CONSEQUENCE =
  'Apps installed from an OCI chart are listed without their chart, replicas and component.';

function IncompleteEnvironments({ consequence }: { consequence: string }) {
  const { incompleteInstallations, isLoading, retry } = useDeploymentsData();
  const failures = useMemo(
    () =>
      Object.fromEntries(
        incompleteInstallations.map(({ installation, reason }) => [
          installation,
          { reason },
        ]),
      ),
    [incompleteInstallations],
  );
  return (
    <UnreachableInstallationsAlert
      installations={incompleteInstallations.map(
        ({ installation }) => installation,
      )}
      failures={failures}
      resourceName="OCI repositories"
      consequence={consequence}
      isLoading={isLoading}
      onRetry={retry}
    />
  );
}

/** The rows, each with a key of its own. */
export function rowsOf(
  data: ReturnType<typeof useDeploymentsData>['data'],
): SoftwareAppRow[] {
  const seen = new Map<string, number>();
  return data.map(item => {
    const key = appRowKey(item);
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    return { ...item, id: count === 0 ? key : `${key}#${count}` };
  });
}

/** What a list built on the Apps list's rows says in its own words. */
export type SoftwareAppsListCopy = {
  /** The loading indicator's label: "Reading apps…". */
  loading: string;
  /** The search field's label: "Search apps". */
  searchLabel: string;
  /** What the rows are called where none matches: "apps". */
  plural: string;
  /** The stacked list's label at phone width: "Apps". */
  listLabel: string;
  /** Every environment answered and none has a row to show. */
  empty: { title: string; description: string };
  /**
   * There is no row to show, but an environment did not answer or its OCI
   * charts could not be read: the card under the warning that names it.
   * Without it, `empty`.
   */
  partialEmpty?: { title: string; description: string };
  /** What the OCIRepositories that could not be read leave out. */
  incompleteConsequence: string;
};

/** The columns a list offers, those shown and how a choice is saved. */
export type SoftwareAppsListColumns = {
  offered: readonly SoftwareAppColumn[];
  visible: SoftwareAppColumn[];
  onChange: (columns: string[]) => void;
};

export type SoftwareAppsListProps = {
  /** The rows to show of every row the provider read; all by default. */
  select?: (rows: SoftwareAppRow[]) => SoftwareAppRow[];
  facets: CatalogFacet<SoftwareAppRow>[];
  columns: SoftwareAppsListColumns;
  copy: SoftwareAppsListCopy;
};

/**
 * The Apps list's rows, searchable, filtered by the given facets, with a
 * column picker at the end of the filter bar, headers that sort and pages.
 * Each row opens its app's page. The Apps tab shows every row; an entity's
 * Deployments tab the rows of its charts. Mounted inside a
 * `SoftwareAppsProvider`, and a `SoftwareLinksProvider` for the links.
 */
export function SoftwareAppsList({
  select,
  facets,
  columns: columnChoice,
  copy,
}: SoftwareAppsListProps) {
  const { data, unlistedInstallations, incompleteInstallations } =
    useDeploymentsData();
  const { status, installationsError, retryInstallations, installations } =
    useSoftwareAppsState();
  const { visible: visibleColumns } = columnChoice;
  const isPhone = usePhoneLayout();
  const classes = useStyles();
  const links = useSoftwareLinks();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortDescriptor>(SOFTWARE_APPS_DEFAULT_SORT);

  const rows = useMemo(() => {
    const all = rowsOf(data);
    return select ? select(all) : all;
  }, [data, select]);
  const searched = useMemo(
    () => rows.filter(row => matchesQuery(search, searchText(row))),
    [rows, search],
  );
  const filters = useCatalogFilters({
    items: rows,
    searched,
    facets,
  });
  const sorted = useMemo(
    () =>
      sortSoftwareAppRows(
        filters.filtered,
        isPhone ? SOFTWARE_APPS_DEFAULT_SORT : sort,
      ),
    [filters.filtered, sort, isPhone],
  );
  // A new search, filter or sort goes back to the first page.
  const listKey = `${search.trim()}|${filters.key}|${sort.column}|${sort.direction}`;
  const [page, setPage] = usePageParam({ resetKey: listKey });
  const shown = useMemo(() => pageOf(sorted, page), [sorted, page]);

  // One clock per read of the list, so every Updated cell agrees.
  const now = useMemo(() => new Date(), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const columnSpecs = useMemo(() => buildColumnSpecs(now, links), [now, links]);
  const pickerOptions = useMemo(
    () => pickerOptionsOf(columnChoice.offered),
    [columnChoice.offered],
  );

  // A click anywhere else on a table row opens it too, for the mouse only:
  // the name is the row's one link and its one tab stop (the tables skill),
  // as on the clusters list. A click on a control in the row, a selection of
  // its text, or a click with a modifier is left alone. By the row's id on
  // its name, not by the rendered href, which carries the app's base path.
  const openRowOnClick = (event: MouseEvent<HTMLElement>) => {
    const element = event.target as Element;
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      element.closest('a, button, input, [role=checkbox]') ||
      !element.closest('tbody [role=row]') ||
      window.getSelection()?.toString()
    ) {
      return;
    }
    const id = element
      .closest('tbody [role=row]')
      ?.querySelector<HTMLElement>('[data-app-id]')?.dataset.appId;
    const row = id ? shown.find(candidate => candidate.id === id) : undefined;
    const href = row ? appHref(links, row) : undefined;
    if (href) {
      navigate(href);
    }
  };
  const columns = useMemo<ColumnConfig<SoftwareAppRow>[]>(
    () =>
      (['name', ...visibleColumns] as SoftwareAppColumn[]).map(id => ({
        id,
        label: SOFTWARE_APP_COLUMN_LABELS[id],
        isSortable: true,
        ...columnSpecs[id],
      })),
    [columnSpecs, visibleColumns],
  );

  if (status === 'loading') {
    return <LoadingIndicator label={copy.loading} />;
  }
  if (status === 'session-ended') {
    return (
      <EmptyStateCard
        title="Could not read your apps"
        description={SESSION_ENDED_DESCRIPTION}
      />
    );
  }
  if (status === 'installations-failed') {
    return (
      <Alert
        role="alert"
        status="danger"
        title="Could not read your environments"
        description={`The environments the apps are read from could not be listed${
          installationsError?.message ? `: ${installationsError.message}` : ''
        }`}
        customActions={
          <Button size="small" variant="secondary" onPress={retryInstallations}>
            Try again
          </Button>
        }
      />
    );
  }
  if (status === 'no-installations') {
    return (
      <EmptyStateCard
        title="No environments to read"
        description="Apps are read from your environments, and none is configured or switched on."
      />
    );
  }
  if (status === 'failed') {
    return <UnlistedEnvironments everything />;
  }
  if (status === 'empty') {
    return (
      <EmptyStateCard
        title={copy.empty.title}
        description={copy.empty.description}
      />
    );
  }
  // Apps were read, and none of them is a row of this list: in the Apps
  // list, which shows every row, this cannot happen.
  if (rows.length === 0) {
    const unlisted = new Set(
      unlistedInstallations.map(({ installation }) => installation),
    );
    // None of the environments answered: the rows read are workloads Mimir
    // reports, none of them this list's.
    if (
      installations.length > 0 &&
      installations.every(installation => unlisted.has(installation))
    ) {
      return <UnlistedEnvironments everything />;
    }
    // An environment that did not answer, or whose OCI charts could not be
    // read: the rows it would have given may be missing.
    const partial = unlisted.size > 0 || incompleteInstallations.length > 0;
    const card = (partial && copy.partialEmpty) || copy.empty;
    return (
      <Flex direction="column" gap="4">
        <UnlistedEnvironments everything={false} />
        <IncompleteEnvironments consequence={copy.incompleteConsequence} />
        <EmptyStateCard title={card.title} description={card.description} />
      </Flex>
    );
  }

  const narrowed = search.trim() !== '' || filters.isFiltered;
  const showChrome = isSearchableList(rows.length, narrowed);

  return (
    <Flex direction="column" gap="4">
      <ListToolbar
        search={
          showChrome
            ? { label: copy.searchLabel, value: search, onChange: setSearch }
            : undefined
        }
        filters={
          showChrome
            ? {
                dimensions: filters.dimensions,
                onSelect: filters.select,
                onClear: filters.clear,
              }
            : undefined
        }
        columns={{
          options: pickerOptions,
          visible: visibleColumns,
          onChange: columnChoice.onChange,
        }}
      />
      <UnlistedEnvironments everything={false} />
      <IncompleteEnvironments consequence={copy.incompleteConsequence} />
      {sorted.length === 0 ? (
        <CatalogNoMatch
          plural={copy.plural}
          search={search}
          isFiltered={filters.isFiltered}
          onClearFilters={filters.clear}
        />
      ) : (
        <Flex direction="column" gap="3">
          {isPhone ? (
            <AppStackedList rows={shown} links={links} label={copy.listLabel} />
          ) : (
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- the mouse's shortcut to the name's link, which the keyboard reaches
            <div className={classes.rows} onClick={openRowOnClick}>
              <Table<SoftwareAppRow>
                columnConfig={columns}
                data={shown}
                pagination={{ type: 'none' }}
                sort={{ descriptor: sort, onSortChange: setSort }}
              />
            </div>
          )}
          <Pager page={page} total={sorted.length} onPageChange={setPage} />
        </Flex>
      )}
    </Flex>
  );
}

/** The Apps list's own words. */
const APPS_COPY: SoftwareAppsListCopy = {
  loading: 'Reading apps…',
  searchLabel: 'Search apps',
  plural: 'apps',
  listLabel: 'Apps',
  empty: {
    title: 'No apps yet',
    description: 'None of your environments runs an app.',
  },
  incompleteConsequence: INCOMPLETE_CONSEQUENCE,
};

/**
 * The Software page's Apps tab: every workload the legacy Deployments list
 * shows, across environments, searchable, filtered by its filters, with a
 * column picker at the end of the filter bar and headers that sort. Each row
 * opens its app's page. Mounted inside a `SoftwareAppsProvider`, and a
 * `SoftwareLinksProvider` for the links.
 */
export function SoftwareAppsPanel() {
  const { visibleColumns, setVisibleColumns } = useSoftwareAppsState();
  const columns = useMemo(
    () => ({
      offered: SOFTWARE_APP_COLUMNS,
      visible: visibleColumns,
      onChange: setVisibleColumns,
    }),
    [visibleColumns, setVisibleColumns],
  );
  return (
    <SoftwareAppsList facets={APP_FACETS} columns={columns} copy={APPS_COPY} />
  );
}
