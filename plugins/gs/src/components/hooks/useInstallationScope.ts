import { useCallback, useMemo } from 'react';
import { useClustersInfo } from '@giantswarm/backstage-plugin-kubernetes-react';
import { useMutedInstallations } from '@giantswarm/backstage-plugin-gs-react';
import { useDisabledInstallations } from './useDisabledInstallations';

/** The installations a shell list reads, and whether they are known yet. */
export type InstallationScope = {
  installations: string[];
  isResolving: boolean;
  /** Why the list of installations could not be read. */
  error?: Error;
  /** Reads the list of installations again. */
  retry: () => void;
};

/**
 * Every installation the person can reach, as a classic list reads with all
 * of them picked: the ones whose backend is down and the ones the person
 * switched off app-wide are left out. The shell's lists (the Platform
 * section's clusters, the Software section's apps) read all of them and
 * filter by environment instead of picking.
 */
export function useInstallationScope(): InstallationScope {
  const { clusters, isLoading, error, retry } = useClustersInfo();
  const { disabledInstallations, isLoading: isLoadingDisabled } =
    useDisabledInstallations();
  const muted = useMutedInstallations();
  const installations = useMemo(() => {
    const skipped = new Set([...disabledInstallations, ...muted]);
    return clusters.filter(cluster => !skipped.has(cluster));
  }, [clusters, disabledInstallations, muted]);
  const retryInstallations = useCallback(() => {
    retry();
  }, [retry]);
  return {
    installations,
    isResolving: isLoading || isLoadingDisabled,
    error: error ?? undefined,
    retry: retryInstallations,
  };
}
