import { useCallback, useMemo } from 'react';
import { Badge, Cell, Flex, Table, Text, useTable } from '@backstage/ui';
import type { ColumnConfig } from '@backstage/ui';
import {
  columnMax,
  DataBar,
  InfoHint,
  INITIAL_ROWS,
  ShowMore,
  formatCount,
} from '@giantswarm/backstage-plugin-ui-react';
import type { LlmAgentRow } from '../../../lib/llmUsage';
import {
  formatPercent,
  formatTokens,
  USD,
  type Currency,
} from '../../../lib/formatNumbers';
import { CostFigure } from '../../CostFigure';
import { sortUsageRows } from '../../AgentUsageSection/helpers';
import { UsageCard } from '../UsageCard';
import { NameCell } from '../NameCell';
import { USAGE_COLUMN_MIN_WIDTH } from '../columnWidths';
import { useUsageTableColumns } from '../../../hooks/useUsageTableColumns';
import { useMeasureColor } from '../../../lib/measures';

export type LlmByAgentTableProps = {
  rows: LlmAgentRow[];
  emptyMessage: string;
  note?: string;
  /** The installation's display currency; USD when it has none. */
  currency?: Currency;
};

/** The mark on a row whose agent the portal no longer knows. */
const REMOVED_MARK = 'Removed';
const REMOVED_EXPLANATION =
  'This agent is unknown to this portal, either removed or outside this view. Its spend stays in the totals.';

/**
 * The agent column: a known agent's name, linked to its page; a removed
 * agent's technical name marked as removed, so it is not read as a system
 * component with spend; unattributed traffic by the caller's word for it.
 *
 * The mark sits under the name rather than beside it: `namespace/name` is
 * long as names go and the column is narrow, and a mark next to it left only
 * `kagent/lab-re…` of the one thing the row has to say. What the mark means
 * opens from the hint beside it — on a press too, so a phone reaches it
 * (T22 C23; a `title=` never shows on touch).
 */
function AgentCell({ row, compact }: { row: LlmAgentRow; compact: boolean }) {
  if (row.kind !== 'removed') {
    return <NameCell title={row.label} href={row.href} compact={compact} />;
  }
  return (
    <NameCell title={row.label} compact={compact}>
      <Flex align="center" gap="1">
        <Badge size="small">{REMOVED_MARK}</Badge>
        <InfoHint label={`What ${REMOVED_MARK} means`}>
          {REMOVED_EXPLANATION}
        </InfoHint>
      </Flex>
    </NameCell>
  );
}

/**
 * Spend and volume by the agent that made the calls, across every user.
 *
 * The agent is the one the gateway attributed the call to, so a row covers
 * everyone's traffic through that agent.
 *
 * Every numeric column carries a `DataBar` scaled to that column's own
 * maximum, each on its own hue. The bars are for comparing rows **down** a
 * column; they say nothing across columns, which is what the separate hues
 * signal.
 *
 * One row per agent with spend in the window — on a large fleet, hundreds.
 * The table sorts first and `ShowMore` slices the sorted rows, so the first
 * page is always the top spenders (or the top of whatever column is sorted),
 * and three agents render with no reveal control at all.
 */
export function LlmByAgentTable({
  rows,
  emptyMessage,
  note,
  currency = USD,
}: LlmByAgentTableProps) {
  const colorFor = useMeasureColor();

  // One maximum per column, so a bar is read against the column it sits in.
  const max = useMemo(
    () => ({
      calls: columnMax(rows, row => row.calls),
      tokens: columnMax(rows, row => row.tokens),
      cost: columnMax(rows, row => row.costUsd),
      ratio: columnMax(rows, row => row.sharePct),
    }),
    [rows],
  );

  const columnsFor = useCallback(
    (compact: boolean): ColumnConfig<LlmAgentRow>[] => [
      {
        id: 'label',
        label: 'Agent',
        isRowHeader: true,
        isSortable: true,
        minWidth: USAGE_COLUMN_MIN_WIDTH.name,
        cell: row => <AgentCell row={row} compact={compact} />,
      },
      {
        id: 'calls',
        label: 'Model calls',
        isSortable: true,
        minWidth: USAGE_COLUMN_MIN_WIDTH.calls,
        cell: row => (
          <Cell>
            <DataBar
              label={formatCount(row.calls)}
              value={row.calls}
              max={max.calls}
              color={colorFor('calls')}
            />
          </Cell>
        ),
      },
      {
        id: 'tokens',
        label: 'Tokens',
        isSortable: true,
        minWidth: USAGE_COLUMN_MIN_WIDTH.tokens,
        cell: row => (
          <Cell>
            <DataBar
              label={formatTokens(row.tokens)}
              value={row.tokens}
              max={max.tokens}
              color={colorFor('tokens')}
            />
          </Cell>
        ),
      },
      {
        id: 'costUsd',
        label: 'Spend',
        isSortable: true,
        minWidth: USAGE_COLUMN_MIN_WIDTH.spend,
        cell: row => (
          <Cell>
            <DataBar
              label={<CostFigure usd={row.costUsd} currency={currency} />}
              value={row.costUsd}
              max={max.cost}
              color={colorFor('cost')}
            />
          </Cell>
        ),
      },
      {
        id: 'sharePct',
        label: 'Share of spend',
        isSortable: true,
        minWidth: USAGE_COLUMN_MIN_WIDTH.share,
        cell: row => (
          <Cell>
            <DataBar
              label={formatPercent(row.sharePct)}
              value={row.sharePct}
              max={max.ratio}
              color={colorFor('ratio')}
            />
          </Cell>
        ),
      },
    ],
    [max, colorFor, currency],
  );

  const { tableProps } = useTable<LlmAgentRow>({
    mode: 'complete',
    data: rows,
    // Required in practice, though the type marks it optional: without it the
    // header indicator moves and the rows do not.
    sortFn: (data, sort) => sortUsageRows(data, sort, 'label'),
    initialSort: { column: 'costUsd', direction: 'descending' },
    // Off for the reason AgentsTable documents: `useCompletePagination` does
    // not reset its offset when the data shrinks.
    paginationOptions: { type: 'none' },
  });
  // At phone width, and wherever the card is narrower than the columns'
  // minimums, the agent and what it cost (T22 B10): five columns in 343px
  // squashed every figure to a clipped sliver. A known agent's calls
  // and tokens are on its own Usage tab, a link away.
  // It keeps Spend, the default sort.
  const { ref: tableRef, columns: shownColumns } = useUsageTableColumns(
    columnsFor,
    ['label', 'costUsd'],
    tableProps.sort,
  );

  return (
    <UsageCard title="By agent" note={note} wide>
      {/* Sort-then-slice: `tableProps.data` is the *sorted* rows, and
          `ShowMore` hands the table its first page of them. Passing the raw
          `rows` instead would silently undo every column sort while the
          header's indicator still moved. */}
      <div ref={tableRef}>
        <ShowMore
          items={tableProps.data ?? []}
          initial={INITIAL_ROWS}
          noun="agent"
        >
          {visible => (
            <Table<LlmAgentRow>
              {...tableProps}
              data={visible}
              columnConfig={shownColumns}
              emptyState={
                <Text variant="body-medium" color="secondary">
                  {emptyMessage}
                </Text>
              }
            />
          )}
        </ShowMore>
      </div>
    </UsageCard>
  );
}
