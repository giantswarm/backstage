import {
  DEFAULT_USAGE_WINDOW_DAYS,
  parseUsageWindowParam,
  type UsageWindowDays,
} from '@giantswarm/backstage-plugin-gs-react';

/**
 * The Usage screen's first load reads every caller's model usage from Mimir,
 * seconds per query over a long window. The portal reads it ahead, in the
 * background, so the Cost tab opens from the cache: see `UsagePrefetch`.
 */

/**
 * How often a tab reads ahead again. The plugin's query client keeps an
 * answer an hour after nothing reads it (`QueryClientProvider`), so a portal
 * in use keeps the answers cached.
 */
export const USAGE_PREFETCH_EVERY_MS = 25 * 60_000;

/** How long after the home page mounts the read-ahead starts. */
export const USAGE_PREFETCH_DELAY_MS = 5_000;

/**
 * The browser's local or session storage, or `undefined` where reading it
 * throws: a browser that blocks site data throws on the property itself, not
 * only on a read.
 */
export function browserStorage(
  kind: 'localStorage' | 'sessionStorage',
): Storage | undefined {
  try {
    return globalThis[kind];
  } catch {
    return undefined;
  }
}

const LAST_READ_KEY = 'agent-platform:usage-prefetch-at';
const LAST_WINDOW_KEY = 'agent-platform:usage-window-days';

/**
 * Whether this tab is due a read-ahead, and if so, that it has one now: the
 * time is noted before the reads start, so two pages mounting at once read
 * once. In the tab's session storage, so every tab reads for itself.
 */
export function claimUsagePrefetch(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined,
  now: number = Date.now(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    const stored = storage.getItem(LAST_READ_KEY);
    const last = stored === null ? Number.NaN : Number(stored);
    if (Number.isFinite(last) && now - last < USAGE_PREFETCH_EVERY_MS) {
      return false;
    }
    storage.setItem(LAST_READ_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/** Remember the days window last chosen on the Usage screen, for the read-ahead. */
export function rememberUsageWindowDays(
  storage: Pick<Storage, 'setItem'> | undefined,
  days: number,
): void {
  try {
    storage?.setItem(LAST_WINDOW_KEY, String(days));
  } catch {
    // Storage full or refused: the read-ahead reads the default window alone.
  }
}

/**
 * The windows to read ahead: the default one, which a plain link opens, and
 * the days window last chosen, where that is another.
 */
export function usagePrefetchWindows(
  storage: Pick<Storage, 'getItem'> | undefined,
): UsageWindowDays[] {
  let last: UsageWindowDays = DEFAULT_USAGE_WINDOW_DAYS;
  try {
    last = parseUsageWindowParam(storage?.getItem(LAST_WINDOW_KEY));
  } catch {
    // Unreadable storage: the default window alone.
  }
  return last === DEFAULT_USAGE_WINDOW_DAYS
    ? [DEFAULT_USAGE_WINDOW_DAYS]
    : [DEFAULT_USAGE_WINDOW_DAYS, last];
}
