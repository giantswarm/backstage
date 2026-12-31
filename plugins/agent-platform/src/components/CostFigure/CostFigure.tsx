import { formatMoney, type Currency } from '../../lib/formatNumbers';

/** Why a cost is unknown, for the figure's tooltip. */
export const UNKNOWN_COST_REASON =
  'The cost is unknown: the gateway has no priced model calls here.';

export type CostFigureProps = {
  /** The cost in USD; `undefined` when the gateway could not price it. */
  usd: number | undefined;
  currency?: Currency;
};

/** A cost in `currency`; an unknown one says why in its tooltip. */
export function CostFigure({ usd, currency }: CostFigureProps) {
  const text = formatMoney(usd, currency);
  return usd === undefined ? (
    <span title={UNKNOWN_COST_REASON}>{text}</span>
  ) : (
    <>{text}</>
  );
}
