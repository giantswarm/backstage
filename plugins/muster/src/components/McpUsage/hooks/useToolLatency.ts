import { useApi } from '@backstage/frontend-plugin-api';
import { useQuery } from '@tanstack/react-query';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';
import {
  MCP_USAGE_STALE_MS,
  mcpToolLatencyQueryKey,
  type McpToolLatency,
  type McpUsage,
  musterApiRef,
} from '@giantswarm/backstage-plugin-muster-react';

// Shared with the home page's read-ahead (`useMcpUsagePrefetch`), which
// fills this cache with the same keys.
export { MCP_USAGE_STALE_MS };

export interface ToolLatency {
  latency?: McpToolLatency;
  /** Still reading: the p95 column shows placeholders, not "—". */
  isLoading: boolean;
}

/**
 * Every tool's p95 over the window, from `/usage/tool-latency`: read beside
 * `/usage` so the figures do not wait for the slowest query. A failed read
 * leaves the column empty and the rest of the view as it is.
 */
export function useToolLatency({
  installation,
  hours,
  servers = [],
  enabled,
}: {
  installation: string | undefined;
  hours: number;
  servers?: readonly string[];
  enabled: boolean;
}): ToolLatency {
  const musterApi = useApi(musterApiRef);
  const { data, isPending, fetchStatus } = useQuery({
    queryKey: mcpToolLatencyQueryKey(installation, hours, servers),
    queryFn: () =>
      musterApi.getMcpToolLatency({ installation, hours, servers }),
    enabled: enabled && Boolean(installation),
    staleTime: MCP_USAGE_STALE_MS,
  });
  return {
    latency: data,
    isLoading: isAwaitingData({ isPending, fetchStatus }),
  };
}

/**
 * The usage with each tool row's p95 from the latency read. A row the latency
 * read does not name, or a usage narrowed to one tool, keeps its own.
 */
export function withToolLatency(
  usage: McpUsage,
  latency: McpToolLatency | undefined,
): McpUsage {
  if (!latency?.available) {
    return usage;
  }
  const byTool = new Map(latency.tools.map(row => [row.tool, row.p95_seconds]));
  return {
    ...usage,
    top_tools: usage.top_tools.map(row =>
      byTool.has(row.tool)
        ? { ...row, p95_seconds: byTool.get(row.tool) ?? null }
        : row,
    ),
  };
}
