import { useCallback, useEffect, useState } from 'react';
import {
  SharedInstallationScope,
  useHomeRouting,
  type UsageWindowDays,
} from '@giantswarm/backstage-plugin-gs-react';
import { useMcpUsagePrefetch } from '@giantswarm/backstage-plugin-muster-react';
import { useLlmUsageView } from '../../hooks/useLlmUsageView';
import { useUsageOrganizations } from '../../hooks/useUsageOrganizations';
import {
  browserStorage,
  claimUsagePrefetch,
  USAGE_PREFETCH_DELAY_MS,
  usagePrefetchWindows,
} from '../../lib/usagePrefetch';

/**
 * Reads the Usage screen's Cost tab and Connectors section ahead, in the
 * background, so their first view opens from the cache instead of waiting for
 * Mimir: every caller's spend, and every connector's calls, over a long window
 * is seconds per query on the raw counters, tens of seconds on a cold Mimir.
 *
 * Mounted by the home page inside its providers (the query client is the
 * plugin's one, shared with the Usage screen). It waits a few seconds so the
 * home page's own reads go first, then runs the Cost tab's queries exactly as
 * the tab does (the same hooks, so the same query keys) for the default
 * window and the one last chosen, across every organization, in the Usage
 * screen's installation scope. Once they answered it unmounts; the plugin's
 * query client keeps the answers an hour after nothing reads them. A tab
 * reads ahead at most every `USAGE_PREFETCH_EVERY_MS`, counted from when a
 * read-ahead starts, so a home page left within the delay claims nothing.
 */
export function UsagePrefetch() {
  const [windows, setWindows] = useState<UsageWindowDays[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (claimUsagePrefetch(browserStorage('sessionStorage'))) {
        setWindows(usagePrefetchWindows(browserStorage('localStorage')));
      }
    }, USAGE_PREFETCH_DELAY_MS);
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
  const view = useLlmUsageView({ days, comparePrevious: true });
  const organizations = useUsageOrganizations(view.installation, {
    kind: 'days',
    days,
  });
  // The Connectors section's installation-wide usage too: its first read of
  // a long window is Mimir computing it, tens of seconds.
  const homeRouting = useHomeRouting();
  const connectors = useMcpUsagePrefetch({
    installation: view.installation,
    hours: days * 24,
    // Beside the Cost reads, not after them.
    enabled:
      view.installation !== undefined &&
      homeRouting?.[view.installation]?.muster !== false,
  });
  const settled =
    view.state !== 'loading' &&
    !organizations.isLoading &&
    !connectors.isLoading;
  useEffect(() => {
    if (settled) {
      onDone(days);
    }
  }, [settled, days, onDone]);
  return null;
}
