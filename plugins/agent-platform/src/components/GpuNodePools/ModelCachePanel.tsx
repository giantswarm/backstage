import { type ReactNode, useCallback, useMemo } from 'react';
import {
  Alert,
  Button,
  ButtonIcon,
  Cell,
  CellText,
  ColumnConfig,
  Flex,
  Menu,
  MenuItem,
  MenuTrigger,
  Table,
  Text,
  useTable,
} from '@backstage/ui';
import DeleteOutlineIcon from '@material-ui/icons/DeleteOutline';
import MoreVertIcon from '@material-ui/icons/MoreVert';
import {
  DateComponent,
  InfoCard,
  INITIAL_ROWS,
  LoadingIndicator,
  MENU_WIDTH,
  ShowMore,
  StackedRowList,
  type FittingTier,
  useFittingColumns,
  useNow,
  useVisibleSort,
  type StackedRowItem,
} from '@giantswarm/backstage-plugin-ui-react';

// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Connector sign-in uses muster's shared alert.
import {
  ConnectorSignInAlert,
  type ConnectorSignIn,
} from '@giantswarm/backstage-plugin-muster';

import type { ModelCacheRow } from '../../hooks/useGpuNodePools';
import { describeWhereItRuns } from '../../lib/whereItRuns';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- GPU node pools and model hosting go through cluster-manager.
import {
  cacheKeptByCluster,
  describeClaimSize,
  describeMonthlyPrice,
  describePriceSource,
} from '@giantswarm/backstage-plugin-cluster-manager';

/** The default order, and the one while the Installation column is hidden. */
const BY_INSTALLATION = {
  column: 'installation',
  direction: 'ascending',
} as const;
const BY_CLAIM = { column: 'claim', direction: 'ascending' } as const;

export type ModelCachePanelProps = {
  rows: ModelCacheRow[];
  isLoading: boolean;
  /** The installations whose cluster-manager offers `remove_model_cache` (0.17+). */
  removable: string[];
  onRemove: (row: ModelCacheRow) => void;
  /** Columns to leave out: the page drops Installation where it would repeat. */
  hideColumns?: ReadonlyArray<'installation'>;
  /**
   * The connectors whose sign-in the reads asked for, and where: offered in
   * place of the caches those installations could not list.
   */
  signIns?: ConnectorSignIn[];
};

/** The empty state: no claim stands, nothing is billed. */
export const NO_MODEL_CACHE =
  'No cluster keeps a model cache, so nothing is billed for cached weights.';

/** Where a claim stands: its zone once Bound, else its phase. */
export function describeWhere(row: ModelCacheRow): string {
  const { claim } = row;
  if (claim.error) {
    return 'not readable as you';
  }
  if (claim.phase === 'Bound' && claim.zone) {
    return claim.zone;
  }
  return claim.phase ?? 'not Bound';
}

/**
 * What uses the claim: the cluster's serving slice mounts it (every pool
 * serves from it), or nothing does — it is kept, and billed, all the same.
 */
export function describeUse(row: ModelCacheRow): string {
  if (row.claim.mounted) {
    return 'Mounted by the serving slice — every pool of the cluster serves from it';
  }
  if (cacheKeptByCluster(row.cluster)) {
    return 'Kept — the serving slice mounts another claim';
  }
  return 'Kept — nothing mounts it';
}

/**
 * `$27.37/month across 1 claim` — what the listed claims cost together, from
 * the ones that carry a price; the unpriced ones are counted apart.
 */
export function describeTotal(rows: ModelCacheRow[]): string | undefined {
  const priced = rows.filter(row => row.claim.price);
  if (priced.length === 0) {
    return undefined;
  }
  const total = priced.reduce(
    (sum, row) => sum + (row.claim.price?.monthlyUSD ?? 0),
    0,
  );
  const unpriced = rows.length - priced.length;
  return `$${total.toFixed(2)}/month across ${priced.length} claim${
    priced.length === 1 ? '' : 's'
  } at list prices${
    unpriced > 0
      ? `, ${unpriced} more without a price (its tier is not known)`
      : ''
  }`;
}

export function sortModelCacheRowsBy(
  rows: ModelCacheRow[],
  sort: { column: unknown; direction: 'ascending' | 'descending' },
): ModelCacheRow[] {
  const column = String(sort.column);
  const key = (row: ModelCacheRow): string => {
    switch (column) {
      case 'installation':
        return `${row.installation} ${row.cluster.name} ${row.claim.name}`;
      case 'cluster':
        return `${row.cluster.name} ${row.claim.name}`;
      case 'created':
        return row.claim.created ?? '';
      default:
        return `${row.claim.name} ${row.installation} ${row.cluster.name}`;
    }
  };
  const sorted = [...rows].sort((a, b) => key(a).localeCompare(key(b)));
  return sort.direction === 'descending' ? sorted.reverse() : sorted;
}

/** Why a claim cannot be removed here: the installation's cluster-manager is too old. */
export const CACHE_READ_ONLY_REASON =
  "This environment's cluster-manager does not offer remove_model_cache yet (cluster-manager 0.17+).";

/**
 * One claim as a phone row (T22 B16): the table's nine columns clipped
 * **Remove cache** off the row, and its read-only reason lived only in
 * `title=`.
 *
 * - Line 1: the claim, its size, and a ⋯ menu holding Remove cache
 *   (destructive, so in the menu).
 * - Line 2: cluster · zone · environment · what it costs a month · when it
 *   was created.
 * - Under them: what uses it, the volume, the size's tier, and — where the
 *   claim cannot be removed here — why, in words.
 */
export function modelCacheStackedRow(
  row: ModelCacheRow,
  {
    removable,
    onRemove,
    showInstallation,
    now,
  }: {
    removable: boolean;
    onRemove: (row: ModelCacheRow) => void;
    showInstallation: boolean;
    now?: number;
  },
): StackedRowItem {
  const { claim } = row;
  const size = describeClaimSize(claim);
  const price = describeMonthlyPrice(claim.price);
  const tier = claim.tierNote ?? claim.storageClass;
  const priceSource = describePriceSource(claim);
  return {
    id: `${row.installation}/${row.cluster.name}/${claim.namespace}/${claim.name}`,
    title: claim.name,
    status: size ? (
      <Text as="span" variant="body-small" color="secondary">
        {size}
      </Text>
    ) : undefined,
    facts: [
      row.cluster.name,
      describeWhere(row),
      showInstallation ? row.installation : undefined,
      price ?? 'no price',
      claim.created ? (
        <>
          created <DateComponent value={claim.created} relative now={now} />
        </>
      ) : undefined,
    ],
    details: (
      <Flex direction="column" gap="1">
        <Text as="p" variant="body-small" color="secondary">
          {describeUse(row)}
        </Text>
        {claim.volume && (
          <Text as="p" variant="body-small" color="secondary">
            Volume {claim.volume}
          </Text>
        )}
        {tier && (
          <Text as="p" variant="body-small" color="secondary">
            {tier}
          </Text>
        )}
        {priceSource && priceSource !== tier && (
          <Text as="p" variant="body-small" color="secondary">
            {claim.price ? `Price: ${priceSource}` : priceSource}
          </Text>
        )}
        {!removable && (
          <Text as="p" variant="body-small" color="secondary">
            Read-only: {CACHE_READ_ONLY_REASON}
          </Text>
        )}
      </Flex>
    ),
    actions: removable ? (
      <MenuTrigger>
        <ButtonIcon
          size="small"
          variant="tertiary"
          icon={<MoreVertIcon />}
          aria-label={`Actions for cache ${claim.name} on ${row.cluster.name}`}
        />
        <Menu maxWidth={MENU_WIDTH}>
          <MenuItem
            color="danger"
            iconStart={<DeleteOutlineIcon />}
            onAction={() => onRemove(row)}
          >
            Remove cache…
          </MenuItem>
        </Menu>
      </MenuTrigger>
    ) : undefined,
  };
}

/** The actions column's width, px: Remove cache. */
const ACTIONS_COLUMN_WIDTH = 148;

/**
 * Each column's minimum width, px: its header with the sort arrow and the
 * padding, and its usual value ("$19.04/month", "about 2 months ago").
 */
const CACHE_COLUMN_MIN_WIDTHS: Record<string, number> = {
  claim: 140,
  installation: 130,
  cluster: 110,
  where: 100,
  size: 110,
  price: 130,
  created: 160,
  use: 120,
  actions: ACTIONS_COLUMN_WIDTH,
};

/** The columns a card too narrow for every one leaves out, under the claim's name. */
const CACHE_COLUMNS_DROPPED_FIRST = ['installation', 'cluster'];

function getColumnConfig(
  removable: string[],
  onRemove: (row: ModelCacheRow) => void,
  now: number,
  {
    isNarrow,
    showInstallation,
  }: { isNarrow: boolean; showInstallation: boolean },
): ColumnConfig<ModelCacheRow>[] {
  return [
    {
      id: 'claim',
      label: 'Claim',
      isRowHeader: true,
      isSortable: true,
      cell: row => (
        <CellText
          title={row.claim.name}
          description={
            isNarrow
              ? [
                  row.claim.namespace,
                  describeWhereItRuns(row, showInstallation),
                ]
                  .filter(Boolean)
                  .join(' · ')
              : row.claim.namespace
          }
        />
      ),
    },
    {
      id: 'installation',
      label: 'Environment',
      isSortable: true,
      cell: row => <CellText title={row.installation} />,
    },
    {
      id: 'cluster',
      label: 'Cluster',
      isSortable: true,
      cell: row => (
        <CellText
          title={row.cluster.name}
          description={row.cluster.organization}
        />
      ),
    },
    {
      id: 'where',
      label: 'Zone',
      cell: row => (
        <CellText
          title={describeWhere(row)}
          description={row.claim.volume ? `volume ${row.claim.volume}` : ''}
        />
      ),
    },
    {
      id: 'size',
      label: 'Size',
      cell: row => (
        <Cell>
          <Text
            as="p"
            variant="body-medium"
            title={row.claim.tierNote ?? row.claim.storageClass}
          >
            {describeClaimSize(row.claim) ?? '—'}
          </Text>
        </Cell>
      ),
    },
    {
      id: 'price',
      label: 'Cost',
      cell: row => (
        <Cell>
          <Text
            as="p"
            variant="body-medium"
            title={describePriceSource(row.claim)}
            data-testid="cache-price"
            style={{ whiteSpace: 'nowrap' }}
          >
            {describeMonthlyPrice(row.claim.price) ?? 'no price'}
          </Text>
          {!row.claim.price && (
            <Text variant="body-small" color="secondary">
              {row.claim.priceNote ?? row.claim.tierNote ?? ''}
            </Text>
          )}
        </Cell>
      ),
    },
    {
      id: 'created',
      label: 'Created',
      isSortable: true,
      cell: row =>
        row.claim.created ? (
          <Cell>
            <Text variant="body-medium" style={{ whiteSpace: 'nowrap' }}>
              <DateComponent value={row.claim.created} relative now={now} />
            </Text>
          </Cell>
        ) : (
          <CellText title="—" />
        ),
    },
    {
      id: 'use',
      label: 'Mount',
      cell: row => <CellText title={describeUse(row)} />,
    },
    {
      id: 'actions',
      label: '',
      // Room for Remove cache: shared out equally with the other columns,
      // the cell was narrower than the button.
      width: ACTIONS_COLUMN_WIDTH,
      cell: row => (
        <Cell>
          <Flex justify="end">
            {removable.includes(row.installation) ? (
              <Button
                size="small"
                variant="secondary"
                onPress={() => onRemove(row)}
                aria-label={`Remove cache ${row.claim.name} on ${row.cluster.name}`}
              >
                Remove cache
              </Button>
            ) : (
              <Text
                variant="body-small"
                color="secondary"
                title={CACHE_READ_ONLY_REASON}
              >
                read-only
              </Text>
            )}
          </Flex>
        </Cell>
      ),
    },
  ];
}

/**
 * The model cache claims of the clusters cluster-manager lists, pool or not
 * (giantswarm/backstage#2493): a claim is a gp3 volume that outlives every
 * pool and the serving slice by design and is billed every month it exists,
 * filled or not — so the card names each with its size, tier and monthly
 * list price as cluster-manager reads them, when it was created, and what
 * uses it. **Remove cache** opens the confirm; an installation whose
 * cluster-manager predates the tool shows its claims read-only.
 */
export function ModelCachePanel({
  rows,
  isLoading,
  removable,
  onRemove,
  hideColumns,
  signIns = [],
}: ModelCachePanelProps) {
  const now = useNow(
    60_000,
    rows.some(row => Boolean(row.claim.created)),
  );
  const showInstallation = !hideColumns?.includes('installation');
  const columnsFor = useCallback(
    (tier: FittingTier) =>
      getColumnConfig(removable, onRemove, now, {
        isNarrow: tier !== 'full',
        showInstallation,
      }).filter(column => !hideColumns?.includes(column.id as 'installation')),
    [removable, onRemove, hideColumns, showInstallation, now],
  );
  // Too narrow for every column, the table names where a claim is under its
  // name instead of in Environment and Cluster; too narrow for the rest, and
  // at phone width, each claim is a stacked row.
  const fit = useFittingColumns(columnsFor, {
    minWidths: CACHE_COLUMN_MIN_WIDTHS,
    dropFirst: CACHE_COLUMNS_DROPPED_FIRST,
  });
  const columnConfig = fit.columns;
  // The default sort, on Environment, moves to the claim while the narrow
  // layout hides it, as does a sort on any column it hides.
  const hiddenColumns = useMemo(
    () => [...(hideColumns ?? []), ...fit.hiddenIds],
    [hideColumns, fit.hiddenIds],
  );
  const { sort, onSortChange } = useVisibleSort(
    BY_INSTALLATION,
    BY_CLAIM,
    hiddenColumns,
  );
  const { tableProps } = useTable<ModelCacheRow>({
    mode: 'complete',
    data: rows,
    sortFn: sortModelCacheRowsBy,
    sort,
    onSortChange,
    paginationOptions: { type: 'none' },
  });
  const total = useMemo(() => describeTotal(rows), [rows]);
  const readOnly = useMemo(
    () =>
      [...new Set(rows.map(row => row.installation))].filter(
        installation => !removable.includes(installation),
      ),
    [rows, removable],
  );

  let body: ReactNode;
  if (rows.length > 0) {
    // A page of the sorted claims at a time (list scale). At phone width
    // each claim is a stacked row, in the table's order.
    body = (
      <div ref={fit.ref}>
        <ShowMore
          items={tableProps.data ?? []}
          initial={INITIAL_ROWS}
          noun="cache claim"
        >
          {visible =>
            fit.isCompact ? (
              <StackedRowList
                aria-label="Model cache claims"
                rows={visible.map(row =>
                  modelCacheStackedRow(row, {
                    now,
                    removable: removable.includes(row.installation),
                    onRemove,
                    showInstallation,
                  }),
                )}
              />
            ) : (
              <Table<ModelCacheRow>
                {...tableProps}
                data={visible}
                columnConfig={columnConfig}
              />
            )
          }
        </ShowMore>
      </div>
    );
  } else if (isLoading) {
    body = <LoadingIndicator label="Reading model caches…" />;
  } else if (signIns.length === 0) {
    body = (
      <Text variant="body-medium" color="secondary">
        {NO_MODEL_CACHE}
      </Text>
    );
  }

  return (
    <div data-testid="model-cache-panel">
      <InfoCard title="Model cache">
        <Flex direction="column" gap="3">
          <Text as="p" variant="body-small" color="secondary">
            The cache keeps the weights and compiled graphs of a cluster's
            served models, so a model starts about 90 s faster the second time.
            Every pool of the cluster serves from it. The volume outlives the
            pools and is billed every month, filled or not, until you remove it
            here.
            {total ? ` Standing: ${total}.` : ''}
          </Text>
          {signIns.map(({ server, installations }) => (
            <ConnectorSignInAlert
              key={server}
              server={server}
              installations={installations}
              purpose="see the model cache"
            />
          ))}
          {body}
          {readOnly.length > 0 && (
            <Alert
              status="info"
              title="Removing needs a newer cluster-manager on some environments"
              description={`${readOnly.join(', ')}: the environment's cluster-manager does not offer remove_model_cache yet (0.17+); the cache is shown as it stands and stays until removed by other means.`}
              data-testid="cache-read-only"
            />
          )}
        </Flex>
      </InfoCard>
    </div>
  );
}
