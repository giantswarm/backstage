import { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Cell,
  CellText,
  type ColumnConfig,
  Flex,
  SearchField,
  type SortDescriptor,
  Table,
  Text,
} from '@backstage/ui';
import {
  type CatalogFacet,
  CatalogFilterBar,
  CatalogNoMatch,
  ColumnPicker,
  EmptyStateCard,
  formatLocalDateFull,
  getRelativeDate,
  isSearchableList,
  LoadingIndicator,
  matchesQuery,
  StackedRowList,
  StatusDot,
  type StatusDotTone,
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
import {
  APP_STATUS_ORDER,
  appKindLabel,
  appRowKey,
  appStatusLabel,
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

const STATUS_TONES: Record<string, StatusDotTone> = {
  successful: 'success',
  pending: 'warning',
  failed: 'danger',
  suspended: 'neutral',
};

/** An app's state, as the list says it: a dot and its label. */
function AppStatusDot({ status }: { status: string }) {
  return (
    <StatusDot
      tone={STATUS_TONES[status] ?? 'danger'}
      label={appStatusLabel(status)}
    />
  );
}

/**
 * The list's dropdowns: the legacy Deployments list's filters, the
 * installation picker among them as the Environment dropdown.
 */
const APP_FACETS: CatalogFacet<SoftwareAppRow>[] = [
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

const PICKER_OPTIONS = SOFTWARE_APP_COLUMNS.map(id => ({
  id,
  label: SOFTWARE_APP_COLUMN_LABELS[id],
  isFixed: id === 'name',
}));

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
            title={`Last attempted version: ${attempted}`}
          >
            Last attempted {attempted}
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

/**
 * The widest the search grows. The page is full width (`ShellPage`'s
 * `width="full"`), so the field grows past the clusters list's 360px with the
 * row, but stops at about 60 characters: a query is a few words, and a field
 * across a wide screen reads as a banner, not a search.
 */
const SEARCH_MAX_WIDTH = 480;

/** One short unit on one line: a date, a count. */
const NO_WRAP = { whiteSpace: 'nowrap' } as const;

type ColumnSpec = Omit<ColumnConfig<SoftwareAppRow>, 'id' | 'label'>;

/**
 * Every column of the list, built once per clock, so the table keeps its
 * column identities between renders.
 */
function buildColumnSpecs(now: Date): Record<SoftwareAppColumn, ColumnSpec> {
  return {
    name: {
      isRowHeader: true,
      defaultWidth: '2fr',
      minWidth: MIN_WIDTHS.name,
      cell: row => <CellText title={row.name} />,
    },
    status: {
      defaultWidth: '1fr',
      minWidth: MIN_WIDTHS.status,
      cell: row =>
        row.status ? (
          <Cell>
            <AppStatusDot status={row.status} />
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
function AppStackedList({ rows }: { rows: SoftwareAppRow[] }) {
  return (
    <StackedRowList
      aria-label="Apps"
      rows={rows.map(row => ({
        id: row.id,
        title: row.name,
        status: row.status ? <AppStatusDot status={row.status} /> : undefined,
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
function IncompleteEnvironments() {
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
      consequence="Apps installed from an OCI chart are listed without their chart, replicas and component."
      isLoading={isLoading}
      onRetry={retry}
    />
  );
}

/** The rows, each with a key of its own. */
function rowsOf(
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

/**
 * The Software page's Apps tab: every workload the legacy Deployments list
 * shows, across environments, searchable, filtered by its filters, with a
 * column picker at the end of the filter bar and headers that sort. Rows do
 * not open a page yet. Mounted inside a `SoftwareAppsProvider`.
 */
export function SoftwareAppsPanel() {
  const { data } = useDeploymentsData();
  const {
    status,
    installationsError,
    retryInstallations,
    visibleColumns,
    setVisibleColumns,
  } = useSoftwareAppsState();
  const isPhone = usePhoneLayout();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortDescriptor>(SOFTWARE_APPS_DEFAULT_SORT);

  const rows = useMemo(() => rowsOf(data), [data]);
  const searched = useMemo(
    () => rows.filter(row => matchesQuery(search, searchText(row))),
    [rows, search],
  );
  const filters = useCatalogFilters({
    items: rows,
    searched,
    facets: APP_FACETS,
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
  const columnSpecs = useMemo(() => buildColumnSpecs(now), [now]);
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
    return <LoadingIndicator label="Reading apps…" />;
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
        title="No apps yet"
        description="None of your environments runs an app."
      />
    );
  }

  const narrowed = search.trim() !== '' || filters.isFiltered;
  const showChrome = isSearchableList(rows.length, narrowed);

  return (
    <Flex direction="column" gap="4">
      {showChrome && (
        // The search on a row of its own, as on the clusters list: beside
        // the dropdowns it pushed them onto a second row at laptop width.
        <div style={{ maxWidth: isPhone ? undefined : SEARCH_MAX_WIDTH }}>
          <SearchField
            aria-label="Search apps"
            placeholder="Search apps"
            value={search}
            onChange={setSearch}
          />
        </div>
      )}
      {(showChrome || !isPhone) && (
        // The column picker at the end of the filter bar, level with its
        // first row when the dropdowns wrap.
        <Flex align="start" gap="2">
          {showChrome && (
            <CatalogFilterBar
              dimensions={filters.dimensions}
              onSelect={filters.select}
              onClear={filters.clear}
            />
          )}
          {!isPhone && (
            <div style={{ marginLeft: 'auto', flex: 'none' }}>
              <ColumnPicker
                options={PICKER_OPTIONS}
                visible={visibleColumns}
                onChange={setVisibleColumns}
              />
            </div>
          )}
        </Flex>
      )}
      <UnlistedEnvironments everything={false} />
      <IncompleteEnvironments />
      {sorted.length === 0 ? (
        <CatalogNoMatch
          plural="apps"
          search={search}
          isFiltered={filters.isFiltered}
          onClearFilters={filters.clear}
        />
      ) : (
        <Flex direction="column" gap="3">
          {isPhone ? (
            <AppStackedList rows={shown} />
          ) : (
            <Table<SoftwareAppRow>
              columnConfig={columns}
              data={shown}
              pagination={{ type: 'none' }}
              sort={{ descriptor: sort, onSortChange: setSort }}
            />
          )}
          <Pager page={page} total={sorted.length} onPageChange={setPage} />
        </Flex>
      )}
    </Flex>
  );
}
