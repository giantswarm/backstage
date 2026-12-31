import { useCallback, useMemo } from 'react';
import { Cell, Table, useTable } from '@backstage/ui';
import type { ColumnConfig } from '@backstage/ui';
import {
  columnMax,
  DataBar,
  formatCount,
} from '@giantswarm/backstage-plugin-ui-react';
import type { LlmUsageLine, LlmUsageLineKind } from '../../../lib/llmUsage';
import {
  formatPercent,
  formatTokens,
  USD,
  type Currency,
} from '../../../lib/formatNumbers';
import { CostFigure } from '../../CostFigure';
import type { PublicOwner } from '../../../lib/publicNamespaces';
import { PublicBadge } from '../../PublicBadge';
import { UsageCard } from '../UsageCard';
import { NameCell } from '../NameCell';
import { USAGE_COLUMN_MIN_WIDTH } from '../columnWidths';
import { useUsageTableColumns } from '../../../hooks/useUsageTableColumns';
import { useMeasureColor } from '../../../lib/measures';

/** What each line is called, under the label "Line". */
export const USAGE_LINE_LABELS: Record<LlmUsageLineKind, string> = {
  private: 'Private',
  public: 'Public',
};

export type LlmByLineTableProps = {
  /** The organization's private and public line, in that order. */
  lines: LlmUsageLine[];
  /** The organization whose lines they are, for the Public badge. */
  owner: PublicOwner;
  note?: string;
  /** The installation's display currency; USD when it has none. */
  currency?: Currency;
};

/**
 * An organization's spend as its two lines (giantswarm/giantswarm#39343):
 * Private, the agents of its organization namespace, and Public, with the
 * Public badge, the agents it shares with everyone on the environment in its
 * public namespace. The organization is the cost centre of both, so the two
 * rows add up to the tiles above, and Share of spend is each line's part of
 * the organization's spend.
 *
 * Always the two rows, private first: two rows need no sort, and a line with
 * no calls in the window reads as none rather than vanishing.
 */
export function LlmByLineTable({
  lines,
  owner,
  note,
  currency = USD,
}: LlmByLineTableProps) {
  const colorFor = useMeasureColor();

  const max = useMemo(
    () => ({
      calls: columnMax(lines, line => line.calls),
      tokens: columnMax(lines, line => line.tokens),
      cost: columnMax(lines, line => line.costUsd),
      ratio: columnMax(lines, line => line.sharePct),
    }),
    [lines],
  );

  const columnsFor = useCallback(
    (compact: boolean): ColumnConfig<LlmUsageLine>[] => [
      {
        id: 'label',
        label: 'Line',
        isRowHeader: true,
        minWidth: USAGE_COLUMN_MIN_WIDTH.name,
        cell: line => (
          <NameCell
            compact={compact}
            title={USAGE_LINE_LABELS[line.kind]}
            description={line.namespace}
          >
            {/* Both lines in the same cell layout, the badge's or not. */}
            {line.kind === 'public' ? (
              <span>
                <PublicBadge owner={owner} noun="spend" />
              </span>
            ) : null}
          </NameCell>
        ),
      },
      {
        id: 'calls',
        label: 'Model calls',
        minWidth: USAGE_COLUMN_MIN_WIDTH.calls,
        cell: line => (
          <Cell>
            <DataBar
              label={formatCount(line.calls)}
              value={line.calls}
              max={max.calls}
              color={colorFor('calls')}
            />
          </Cell>
        ),
      },
      {
        id: 'tokens',
        label: 'Tokens',
        minWidth: USAGE_COLUMN_MIN_WIDTH.tokens,
        cell: line => (
          <Cell>
            <DataBar
              label={formatTokens(line.tokens)}
              value={line.tokens}
              max={max.tokens}
              color={colorFor('tokens')}
            />
          </Cell>
        ),
      },
      {
        id: 'costUsd',
        label: 'Spend',
        minWidth: USAGE_COLUMN_MIN_WIDTH.spend,
        cell: line => (
          <Cell>
            <DataBar
              label={<CostFigure usd={line.costUsd} currency={currency} />}
              value={line.costUsd}
              max={max.cost}
              color={colorFor('cost')}
            />
          </Cell>
        ),
      },
      {
        id: 'sharePct',
        label: 'Share of spend',
        minWidth: USAGE_COLUMN_MIN_WIDTH.share,
        cell: line => (
          <Cell>
            <DataBar
              label={formatPercent(line.sharePct)}
              value={line.sharePct}
              max={max.ratio}
              color={colorFor('ratio')}
            />
          </Cell>
        ),
      },
    ],
    [max, colorFor, currency, owner],
  );

  const { tableProps } = useTable<LlmUsageLine>({
    mode: 'complete',
    data: lines,
    // Off for the reason AgentsTable documents: `useCompletePagination` does
    // not reset its offset when the data shrinks.
    paginationOptions: { type: 'none' },
  });
  // At phone width, and in a card too narrow for every column, the line and
  // what it cost, as the other usage tables.
  const { ref: tableRef, columns: shownColumns } = useUsageTableColumns(
    columnsFor,
    ['label', 'costUsd'],
    tableProps.sort,
  );

  return (
    <UsageCard title="Private and public" note={note} wide>
      <div ref={tableRef}>
        <Table<LlmUsageLine> {...tableProps} columnConfig={shownColumns} />
      </div>
    </UsageCard>
  );
}
