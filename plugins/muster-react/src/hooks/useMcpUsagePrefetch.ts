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
 * next person. Not retried: a read ahead that fails costs nothing, and the
 * section reads for itself.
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
          queryFn: () => musterApi.getMcpUsage({ installation, hours }),
          enabled: wanted,
          staleTime: MCP_USAGE_STALE_MS,
          retry: false,
        },
        {
          queryKey: mcpToolLatencyQueryKey(installation, hours),
          queryFn: () =>
            musterApi.getMcpToolLatency({ installation, hours, servers: [] }),
          enabled: wanted,
          staleTime: MCP_USAGE_STALE_MS,
          retry: false,
        },
      ],
    },
    musterQueryClient,
  );
  return {
    isLoading: results.some(result => isAwaitingData(result)),
  };
}
