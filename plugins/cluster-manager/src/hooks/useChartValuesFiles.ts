import { useQuery } from '@tanstack/react-query';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';

import type { DeployableChart } from '../lib/appDeployments';
import {
  musterChartDefaultValuesQueryKey,
  musterChartValuesSchemaQueryKey,
} from '../lib/queryKeys';
import { useClusterManagerClient } from './useClusterManager';

/** One person's view through muster: kept out of every persisted query cache. */
const OPTIONS = {
  meta: { persist: false },
  staleTime: 5 * 60_000,
  retry: false,
} as const;

/**
 * A chart version's `values.yaml` and `values.schema.json`, as the
 * environment's cluster-manager reads them from the chart. Keyed by all
 * three, so an answer for an earlier chart or version is never shown for the
 * one chosen since.
 */
export function useChartValuesFiles(
  installation: string | undefined,
  chart: DeployableChart | undefined,
  version: string,
) {
  const client = useClusterManagerClient(installation);
  const enabled = Boolean(client && chart && version);
  const of = [installation ?? '', chart?.url ?? '', version] as const;
  const defaults = useQuery({
    ...OPTIONS,
    queryKey: musterChartDefaultValuesQueryKey(...of),
    enabled,
    queryFn: () => client!.getChartDefaultValues(chart!.url, version),
  });
  const schema = useQuery({
    ...OPTIONS,
    queryKey: musterChartValuesSchemaQueryKey(...of),
    enabled,
    queryFn: () => client!.getChartValuesSchema(chart!.url, version),
  });
  return {
    defaults: readOf(defaults, enabled),
    schema: readOf(schema, enabled),
  };
}

/** One of the chart's files, being read, read or failed. */
export type ChartFileRead<T> = {
  data: T | undefined;
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
};

function readOf<T>(
  query: {
    data: T | undefined;
    error: Error | null;
    isPending: boolean;
    isFetching: boolean;
    fetchStatus: 'fetching' | 'paused' | 'idle';
    refetch: () => Promise<unknown>;
  },
  enabled: boolean,
): ChartFileRead<T> {
  // Try again shows the progress line, not the failure it is about to replace.
  const isRetrying = !query.data && query.isFetching;
  return {
    data: query.data,
    isLoading: enabled && (isAwaitingData(query) || isRetrying),
    error: query.data || isRetrying ? null : query.error,
    retry: () => void query.refetch(),
  };
}
