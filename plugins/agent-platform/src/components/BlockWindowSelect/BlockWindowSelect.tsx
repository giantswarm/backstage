import { useSearchParams } from 'react-router-dom';
import { Select } from '@backstage/ui';

import {
  BLOCK_WINDOW_LABELS,
  type BlockWindow,
  DEFAULT_BLOCK_WINDOW,
  isBlockWindow,
} from '../../lib/egressBlocks';
import { BLOCKED_CONNECTIONS_COPY } from '../../lib/egressCopy';

/** Shortest first, as a person reads a range. */
const WINDOW_ORDER: readonly BlockWindow[] = ['24h', '7d', '30d'];

/** The address's window: `?window=24h`; absent, the default (7 days). */
export const BLOCK_WINDOW_PARAM = 'window';

/** The window the address names, and the setter that writes it there. */
export function useBlockWindow(): [BlockWindow, (window: BlockWindow) => void] {
  const [params, setParams] = useSearchParams();
  const named = params.get(BLOCK_WINDOW_PARAM);
  const window = isBlockWindow(named) ? named : DEFAULT_BLOCK_WINDOW;
  const setWindow = (next: BlockWindow) =>
    setParams(
      current => {
        if (next === DEFAULT_BLOCK_WINDOW) {
          current.delete(BLOCK_WINDOW_PARAM);
        } else {
          current.set(BLOCK_WINDOW_PARAM, next);
        }
        return current;
      },
      { replace: true },
    );
  return [window, setWindow];
}

/** The search that keeps a window other than the default on a link. */
export function blockWindowSearch(window: BlockWindow): string {
  return window === DEFAULT_BLOCK_WINDOW
    ? ''
    : `?${BLOCK_WINDOW_PARAM}=${window}`;
}

/**
 * The blocked connections' time range, labelled as the Usage screen's:
 * the last 24 hours, 7 days (the default) or 30 days, the metrics' reach
 * the page offers.
 */
export function BlockWindowSelect({
  value,
  onChange,
}: {
  value: BlockWindow;
  onChange: (window: BlockWindow) => void;
}) {
  return (
    <Select
      label={BLOCKED_CONNECTIONS_COPY.windowLabel}
      options={WINDOW_ORDER.map(window => ({
        id: window,
        label: BLOCK_WINDOW_LABELS[window],
      }))}
      selectedKey={value}
      onSelectionChange={key => {
        if (isBlockWindow(key)) {
          onChange(key);
        }
      }}
    />
  );
}
