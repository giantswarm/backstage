import { useApi } from '@backstage/core-plugin-api';
import { useQueries } from '@tanstack/react-query';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';

import { musterApiRef } from '../apis';
import { musterQueryClient } from '../components/QueryClientProvider/QueryClientProvider';

/**
 * How long an installation's MCP usage is fresh: every connector's calls over
 * a long window costs Mimir seconds, so a remount or a revisit reuses it. The
 * backend caches it for as long.
 */
export const MCP_USAGE_STALE_MS = 5 * 60_000;

/**
 * How long a read-ahead answer is kept with nothing reading it: the home page
 * reads ahead every 25 minutes.
 */
export const MCP_USAGE_PREFETCH_KEEP_MS = 30 * 60_000;

/** The query key of an installation's `/usage` over `hours`. */
export function mcpUsageQueryKey(
  installation: string | undefined,
  hours: number,
) {
  return ['muster', 'mcp-usage', installation, hours] as const;
}

/**
 * The query key of an installation's `/usage/tool-latency` over `hours`, one
 * per set of servers in any order (the backend's own cache entry).
 */
export function mcpToolLatencyQueryKey(
  installation: string | undefined,
  hours: number,
  servers: readonly string[] = [],
) {
  return [
    'muster',
    'mcp-tool-latency',
    installation,
    hours,
    [...new Set(servers)].sort(),
  ] as const;
}

/**
 * Reads an installation's installation-wide MCP usage ahead, in the
 * background: the two reads the Usage screen's Connectors section makes, with
 * its keys, into muster's own query client, so the section opens from the
 * cache. The first read of a long window is Mimir computing it, tens of
 * seconds; a read ahead also leaves Mimir's shared results cache warm for the
 * next person. The reads are silent (never a sign-in prompt) and retried as
 * every muster read is, since the section joins a read still in flight. The
 * answers are kept {@link MCP_USAGE_PREFETCH_KEEP_MS}, beyond muster's
 * client default of five minutes, so a page opened later still starts from
 * them while it reads them again.
 *
 * Returns whether the reads are still on their way.
 */
export function useMcpUsagePrefetch({
  installation,
  hours,
  enabled,
}: {
  installation: string | undefined;
  hours: number;
  enabled: boolean;
}): { isLoading: boolean } {
  const musterApi = useApi(musterApiRef);
  const wanted = enabled && Boolean(installation);
  const results = useQueries(
    {
      queries: [
        {
          queryKey: mcpUsageQueryKey(installation, hours),
          queryFn: () =>
            musterApi.getMcpUsage({ installation, hours, silent: true }),
          enabled: wanted,
          staleTime: MCP_USAGE_STALE_MS,
          gcTime: MCP_USAGE_PREFETCH_KEEP_MS,
        },
        {
          queryKey: mcpToolLatencyQueryKey(installation, hours),
          queryFn: () =>
            musterApi.getMcpToolLatency({
              installation,
              hours,
              servers: [],
              silent: true,
            }),
          enabled: wanted,
          staleTime: MCP_USAGE_STALE_MS,
          gcTime: MCP_USAGE_PREFETCH_KEEP_MS,
        },
      ],
    },
    musterQueryClient,
  );
  return {
    isLoading: results.some(result => isAwaitingData(result)),
  };
}
