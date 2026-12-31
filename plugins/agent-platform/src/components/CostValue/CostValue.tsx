import { formatMoney, type Currency } from '../../lib/formatNumbers';

/** Why a cost is unpriced, for its tooltip. */
export const UNPRICED_REASON =
  'The cost is unknown: the gateway has no priced model calls here.';

export type CostValueProps = {
  /** The cost in USD; `undefined` when the gateway could not price it. */
  usd: number | undefined;
  currency?: Currency;
};

/** A cost in `currency`; an unpriced one says why in its tooltip. */
export function CostValue({ usd, currency }: CostValueProps) {
  const text = formatMoney(usd, currency);
  return usd === undefined ? (
    <span title={UNPRICED_REASON}>{text}</span>
  ) : (
    <>{text}</>
  );
}
