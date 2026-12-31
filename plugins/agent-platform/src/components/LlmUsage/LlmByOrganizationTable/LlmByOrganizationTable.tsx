import { useCallback, useMemo } from 'react';
import { Cell, Table, Text, useTable } from '@backstage/ui';
import type { ColumnConfig } from '@backstage/ui';
import {
  columnMax,
  DataBar,
  INITIAL_ROWS,
  ShowMore,
  formatCount,
} from '@giantswarm/backstage-plugin-ui-react';
import type { LlmOrganizationRow } from '../../../lib/llmUsage';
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

export type LlmByOrganizationTableProps = {
  rows: LlmOrganizationRow[];
  emptyMessage: string;
  note?: string;
  /** The installation's display currency; USD when it has none. */
  currency?: Currency;
  /**
   * Where a row's name links to: the same view narrowed to that organization.
   * `undefined` for a row that is no scope (unattributed traffic).
   */
  hrefFor?: (row: LlmOrganizationRow) => string | undefined;
};

/**
 * Spend and volume by the organization whose agents made the calls: the cost
 * centre of the agent-permissions plan (giantswarm/giantswarm#36698, D8).
 *
 * A row covers every agent of one namespace, across every user, so the table
 * answers "which organization spent what" where the by-agent table answers
 * "which agent". Both reduce the same vectors, so their totals agree.
 *
 * The platform's shared agents are a row of their own, under `None` with a
 * line saying what it is, and traffic the gateway attributed to no caller is
 * one too, so the rows still add up to the tiles above them.
 *
 * Every numeric column carries a `DataBar` scaled to that column's own
 * maximum, for comparing rows down a column; the hues say the bars mean
 * nothing across columns.
 */
export function LlmByOrganizationTable({
  rows,
  emptyMessage,
  note,
  currency = USD,
  hrefFor,
}: LlmByOrganizationTableProps) {
  const colorFor = useMeasureColor();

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
    (compact: boolean): ColumnConfig<LlmOrganizationRow>[] => [
      {
        id: 'label',
        label: 'Organization',
        isRowHeader: true,
        isSortable: true,
        minWidth: USAGE_COLUMN_MIN_WIDTH.name,
        cell: row => (
          <NameCell
            compact={compact}
            title={row.label}
            description={row.description}
            href={hrefFor?.(row)}
          />
        ),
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
    [max, colorFor, currency, hrefFor],
  );

  const { tableProps } = useTable<LlmOrganizationRow>({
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
  // At phone width, and in a card too narrow for every column, the
  // organization and what it cost, as the by-agent table.
  // It keeps Spend, the default sort.
  const { ref: tableRef, columns: shownColumns } = useUsageTableColumns(
    columnsFor,
    ['label', 'costUsd'],
    tableProps.sort,
  );

  return (
    <UsageCard title="By organization" note={note} wide>
      {/* Sort-then-slice, as the by-agent table: `tableProps.data` is the
          sorted rows, and `ShowMore` hands the table its first page of them. */}
      <div ref={tableRef}>
        <ShowMore
          items={tableProps.data ?? []}
          initial={INITIAL_ROWS}
          noun="organization"
        >
          {visible => (
            <Table<LlmOrganizationRow>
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
