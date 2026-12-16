import { useCallback } from 'react';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  Alert,
  Button,
  Cell,
  CellText,
  type ColumnConfig,
  Flex,
  type SortDescriptor,
  Table,
  Text,
  useTable,
} from '@backstage/ui';
import {
  DateComponent,
  EmptyStateCard,
  formatCount,
  INITIAL_ROWS,
  LoadingIndicator,
  type BreadcrumbItem,
  ShellPage,
  ShowMore,
  StackedRowList,
  type StackedRowItem,
  useFittingColumns,
  useNow,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  type BlockedDestination,
  useEgressBlocks,
} from '../../hooks/useEgressBlocks';
import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import { useSortOnShownColumn } from '../../hooks/useSortOnShownColumn';
import {
  BLOCK_WINDOW_LABELS,
  type BlockWindow,
  destinationParams,
} from '../../lib/egressBlocks';
import { BLOCKED_CONNECTIONS_COPY as COPY } from '../../lib/egressCopy';
import { listOf } from '../../lib/listOf';
import { blockedDestinationRouteRef } from '../../routes';
import {
  BlockWindowSelect,
  blockWindowSearch,
  useBlockWindow,
} from '../BlockWindowSelect';
import { EnvironmentSelect } from '../EnvironmentSelect';

const COLUMN_MIN_WIDTHS = {
  destination: 220,
  attempts: 112,
  agents: 160,
  sessions: 112,
  lastSeen: 160,
  allowance: 128,
  installation: 152,
} as const;

/** Left out first where the columns don't fit. */
const DROPPED_FIRST = ['agents'] as const;

/** Counts and times read most first: their first click sorts high to low. */
const DESCENDING_FIRST = new Set(['attempts', 'sessions', 'lastSeen']);

/**
 * The sort a header click asks for: on a column not sorted yet, a count or a
 * time starts high to low; the next click on it turns it.
 */
export function firstSortOf(
  next: SortDescriptor,
  current: SortDescriptor | null | undefined,
): SortDescriptor {
  return next.column !== current?.column &&
    DESCENDING_FIRST.has(String(next.column))
    ? { ...next, direction: 'descending' }
    : next;
}

const DEFAULT_SORT: SortDescriptor = {
  column: 'attempts',
  direction: 'descending',
};

/** The destination as the list names it, folded hosts last by name. */
function titleOf(row: BlockedDestination): string {
  return row.name ?? COPY.unnamedHost;
}

function compareDefault(a: BlockedDestination, b: BlockedDestination) {
  return (
    b.attempts - a.attempts ||
    b.lastAt - a.lastAt ||
    titleOf(a).localeCompare(titleOf(b))
  );
}

export function sortBlockedDestinations(
  rows: BlockedDestination[],
  sort: SortDescriptor | undefined,
): BlockedDestination[] {
  const column = String(sort?.column ?? DEFAULT_SORT.column);
  const sign = sort?.direction === 'ascending' ? 1 : -1;
  const compareColumn = (a: BlockedDestination, b: BlockedDestination) => {
    switch (column) {
      case 'destination':
        // Ascending reads A to Z.
        return titleOf(a).localeCompare(titleOf(b));
      case 'sessions':
        return a.sessionCount - b.sessionCount;
      case 'lastSeen':
        return a.lastAt - b.lastAt;
      case 'installation':
        return a.installation.localeCompare(b.installation);
      default:
        return a.attempts - b.attempts;
    }
  };
  return [...rows].sort(
    (a, b) => sign * compareColumn(a, b) || compareDefault(a, b),
  );
}

/** The agents of the person's Sessions, or why none is named. */
export function agentsText(row: BlockedDestination): string {
  const names = row.agents.map(agent => agent.name);
  return names.length > 0 ? COPY.agentsMore(names) : COPY.noAgentKnown;
}

function useFrame() {
  const { customize, networkPolicies } = useCustomizePaths();
  const breadcrumbs: BreadcrumbItem[] = [
    { label: 'Customize', href: customize },
    { label: 'Network policies', href: networkPolicies?.() },
    { label: COPY.title },
  ];
  return {
    breadcrumbs,
    documentTitle: [COPY.title, 'Customize'],
  };
}

/**
 * Customize › Network policies › Blocked outgoing connections: one row per
 * destination the egress gateway refused on the installations in scope over
 * the time range (`?window=`), with its attempts, the agents of the person's
 * Sessions that met it, how many Sessions did, when last, and whether an
 * egress setting can allow it. Each row opens the destination's page, which
 * says what to do for each agent.
 *
 * Every column while their minimums fit, then without Agents; a stacked
 * row per destination below that and at phone width.
 */
export function BlockedConnectionsPage() {
  const frame = useFrame();
  const [window, setWindow] = useBlockWindow();
  const blocks = useEgressBlocks({ window });
  const now = useNow(60_000);
  const destinationRoute = useRouteRef(blockedDestinationRouteRef);

  const hrefOf = useCallback(
    (row: BlockedDestination) => {
      const path = destinationRoute?.(destinationParams(row));
      return path && `${path}${blockWindowSearch(window)}`;
    },
    [destinationRoute, window],
  );

  const { tableProps } = useTable<BlockedDestination>({
    mode: 'complete',
    data: blocks.destinations,
    sortFn: sortBlockedDestinations,
    initialSort: DEFAULT_SORT,
    paginationOptions: { type: 'none' },
  });

  const columnsFor = useCallback(
    (): ColumnConfig<BlockedDestination>[] => [
      {
        id: 'destination',
        label: COPY.columns.destination,
        isRowHeader: true,
        isSortable: true,
        defaultWidth: '2.5fr',
        cell: row => (
          <CellText
            title={titleOf(row)}
            href={hrefOf(row)}
            description={
              row.host
                ? undefined
                : COPY.unnamedHostDetail(row.scheme, row.port)
            }
          />
        ),
      },
      {
        id: 'installation',
        label: COPY.columns.environment,
        isSortable: true,
        defaultWidth: '1fr',
        cell: row => (
          <Cell>
            <Text variant="body-medium" truncate title={row.installation}>
              {row.installation}
            </Text>
          </Cell>
        ),
      },
      {
        id: 'attempts',
        label: COPY.columns.attempts,
        isSortable: true,
        defaultWidth: '1fr',
        cell: row => <CellText title={formatCount(row.attempts)} />,
      },
      {
        id: 'agents',
        label: COPY.columns.agents,
        defaultWidth: '1.5fr',
        cell: row => (
          <Cell>
            <Text
              variant="body-medium"
              color={row.agents.length > 0 ? undefined : 'secondary'}
              truncate
              title={row.agents.map(agent => agent.name).join(', ')}
            >
              {agentsText(row)}
            </Text>
          </Cell>
        ),
      },
      {
        id: 'sessions',
        label: COPY.columns.sessions,
        isSortable: true,
        defaultWidth: '1fr',
        cell: row => <CellText title={formatCount(row.sessionCount)} />,
      },
      {
        id: 'lastSeen',
        label: COPY.columns.lastSeen,
        isSortable: true,
        defaultWidth: '1fr',
        cell: row => (
          <Cell>
            <Text variant="body-medium">
              <DateComponent
                value={new Date(row.lastAt).toISOString()}
                relative
                now={now}
              />
            </Text>
          </Cell>
        ),
      },
      {
        id: 'allowance',
        label: COPY.columns.allowance,
        defaultWidth: '1fr',
        cell: row => (
          <Cell>
            <Text
              variant="body-medium"
              title={COPY.allowanceHint[row.allowance]}
            >
              {COPY.allowance[row.allowance]}
            </Text>
          </Cell>
        ),
      },
    ],
    [hrefOf, now],
  );
  const fit = useFittingColumns(columnsFor, {
    minWidths: COLUMN_MIN_WIDTHS,
    dropFirst: DROPPED_FIRST,
  });
  useSortOnShownColumn(tableProps.sort, fit.columns, DEFAULT_SORT);
  const sort = tableProps.sort && {
    ...tableProps.sort,
    onSortChange: (next: SortDescriptor) =>
      tableProps.sort?.onSortChange?.(
        firstSortOf(next, tableProps.sort?.descriptor),
      ),
  };

  const stackedOf = (row: BlockedDestination): StackedRowItem => {
    const href = hrefOf(row);
    return {
      id: row.id,
      title: titleOf(row),
      ...(href ? { href } : {}),
      facts: [
        COPY.destination.meta(row.attempts),
        <DateComponent
          key="last"
          value={new Date(row.lastAt).toISOString()}
          relative
          now={now}
        />,
        row.installation,
      ],
      description: [
        row.host ? undefined : COPY.unnamedHostDetail(row.scheme, row.port),
        `${COPY.columns.agents}: ${agentsText(row)}`,
        `${COPY.columns.allowance}: ${COPY.allowance[row.allowance]}`,
      ]
        .filter(Boolean)
        .join(' · '),
    };
  };

  const windowName = BLOCK_WINDOW_LABELS[window].toLowerCase();
  const rows = tableProps.data ?? [];
  let body;
  if (blocks.destinations.length === 0 && blocks.isLoading) {
    body = <LoadingIndicator label={COPY.loading} />;
  } else if (blocks.installations.length === 0) {
    // Nothing was read: the alert above names what has no metrics.
    const saidAbove =
      blocks.withoutMetrics.length > 0 ||
      blocks.failures.length > 0 ||
      blocks.environmentsUnread;
    body = saidAbove ? null : (
      <EmptyStateCard
        title={COPY.emptyTitle}
        description={COPY.noInstallation}
      />
    );
  } else if (blocks.destinations.length === 0) {
    // What could not be read says so above; never "none" for it.
    body =
      blocks.failures.length > 0 || blocks.environmentsUnread ? null : (
        <EmptyStateCard
          title={COPY.emptyTitle}
          description={COPY.emptyDescription(windowName)}
        />
      );
  } else {
    body = (
      <ShowMore
        key={`${window}|${String(tableProps.sort?.descriptor?.column)}|${String(
          tableProps.sort?.descriptor?.direction,
        )}`}
        items={rows}
        initial={INITIAL_ROWS}
        noun="destination"
      >
        {visible =>
          fit.isCompact ? (
            <StackedRowList
              aria-label={COPY.title}
              rows={visible.map(stackedOf)}
            />
          ) : (
            <Table<BlockedDestination>
              {...tableProps}
              data={visible}
              sort={sort}
              columnConfig={fit.columns}
              rowConfig={{ getHref: hrefOf }}
            />
          )
        }
      </ShowMore>
    );
  }

  return (
    <ShellPage
      title={COPY.title}
      description={COPY.description}
      {...frame}
      actions={
        <>
          <EnvironmentSelect component="kagent" />
          <BlockWindowSelect value={window} onChange={setWindow} />
        </>
      }
    >
      <Flex direction="column" gap="5">
        {blocks.environmentsUnread && (
          <Alert
            status="warning"
            title={COPY.environmentsUnread}
            description={COPY.environmentsUnreadDetail}
            customActions={
              <Button variant="secondary" onPress={blocks.recheck}>
                Check again
              </Button>
            }
          />
        )}
        {blocks.failures.length > 0 && (
          <Alert
            status="warning"
            title={COPY.readFailure(
              listOf(blocks.failures.map(failure => failure.installation)),
            )}
            description={[
              ...new Set(blocks.failures.map(failure => failure.message)),
            ].join(' ')}
            customActions={
              <Button variant="secondary" onPress={blocks.recheck}>
                Check again
              </Button>
            }
          />
        )}
        {blocks.withoutMetrics.length > 0 && (
          <Alert
            status="info"
            title={COPY.withoutMetrics(listOf(blocks.withoutMetrics))}
          />
        )}
        {/* Measured whatever it holds, so the layout is known before the
            rows arrive. */}
        <div ref={fit.ref}>{body}</div>
      </Flex>
    </ShellPage>
  );
}

/** For the window's name in a sentence, the same words as the select. */
export function blockWindowName(window: BlockWindow): string {
  return BLOCK_WINDOW_LABELS[window].toLowerCase();
}
