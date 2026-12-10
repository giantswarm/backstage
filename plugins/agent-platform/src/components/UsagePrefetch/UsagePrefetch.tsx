import { useCallback, useEffect, useState } from 'react';
import {
  SharedInstallationScope,
  type UsageWindowDays,
} from '@giantswarm/backstage-plugin-gs-react';
import { useLlmUsageView } from '../../hooks/useLlmUsageView';
import { useUsageOrganizations } from '../../hooks/useUsageOrganizations';
import {
  claimUsagePrefetch,
  USAGE_PREFETCH_DELAY_MS,
  USAGE_PREFETCH_GC_MS,
  usagePrefetchWindows,
} from '../../lib/usagePrefetch';

/**
 * Reads the Usage screen's Cost tab ahead, in the background, so its first
 * view opens from the cache instead of waiting for Mimir: every caller's
 * spend over a long window is seconds per query on the raw counters.
 *
 * Mounted by the home page inside its providers (the query client is the
 * plugin's one, shared with the Usage screen). It waits a few seconds so the
 * home page's own reads go first, then runs the Cost tab's queries exactly as
 * the tab does (the same hooks, so the same query keys) for the default
 * window and the one last chosen, across every organization, in the Usage
 * screen's installation scope. Once they answered it unmounts, so nothing
 * refetches them on window focus; the answers stay cached for
 * `USAGE_PREFETCH_GC_MS`. A tab reads ahead at most every
 * `USAGE_PREFETCH_EVERY_MS`.
 */
export function UsagePrefetch() {
  const [windows, setWindows] = useState<UsageWindowDays[]>([]);
  useEffect(() => {
    if (!claimUsagePrefetch(globalThis.sessionStorage)) {
      return undefined;
    }
    const timer = setTimeout(
      () => setWindows(usagePrefetchWindows(globalThis.localStorage)),
      USAGE_PREFETCH_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, []);
  const done = useCallback(
    (days: UsageWindowDays) =>
      setWindows(current => current.filter(window => window !== days)),
    [],
  );
  if (windows.length === 0) {
    return null;
  }
  // One window after the other: the first is the one a plain link opens.
  return (
    <SharedInstallationScope id="usage">
      <UsageWindowPrefetch key={windows[0]} days={windows[0]} onDone={done} />
    </SharedInstallationScope>
  );
}

function UsageWindowPrefetch({
  days,
  onDone,
}: {
  days: UsageWindowDays;
  onDone: (days: UsageWindowDays) => void;
}) {
  const view = useLlmUsageView({
    days,
    comparePrevious: true,
    gcTime: USAGE_PREFETCH_GC_MS,
  });
  const organizations = useUsageOrganizations(
    view.installation,
    { kind: 'days', days },
    undefined,
    USAGE_PREFETCH_GC_MS,
  );
  const settled = view.state !== 'loading' && !organizations.isLoading;
  useEffect(() => {
    if (settled) {
      onDone(days);
    }
  }, [settled, days, onDone]);
  return null;
}
