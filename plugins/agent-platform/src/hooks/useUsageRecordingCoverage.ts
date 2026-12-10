import { useMimirQuery } from '@giantswarm/backstage-plugin-gs-react';
import {
  usageRecordingCoverageQuery,
  usageRecordingCoverageSeconds,
} from '@giantswarm/backstage-plugin-agent-platform-common';

/**
 * How far back, in seconds, the recorded usage series reach on an
 * installation (`usageRecordingCoverageSeconds`): a usage query whose window
 * they cover reads them instead of the raw gateway counters, many times fewer
 * series over a long window.
 *
 * One small read that every usage query waits for (`isLoading`), so no query
 * key changes from raw to recorded under a loaded page. A failed read, or an
 * installation whose rules do not run, is `0`: every query reads the raw
 * counters, as before the rules.
 */
export function useUsageRecordingCoverage(
  installation: string | undefined,
  gcTime?: number,
): { recordedSeconds: number; isLoading: boolean } {
  const coverage = useMimirQuery({
    installationName: installation ?? '',
    gcTime,
    query: usageRecordingCoverageQuery(),
    enabled: Boolean(installation),
  });
  return {
    recordedSeconds: usageRecordingCoverageSeconds(
      coverage.data?.data?.result,
    ),
    isLoading: coverage.isLoading,
  };
}
