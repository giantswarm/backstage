import { useMemo } from 'react';
import {
  type MimirWorkload,
  useMimirWorkloads,
} from '../hooks/useMimirWorkloads';
import { APP_REFRESH_MS } from './SoftwareAppPage/useSoftwareAppRead';
import type { SoftwareAppView } from './softwareAppView';
import { podPatternOf, releaseWorkloadsOf } from './softwareAppWorkloads';

export type SoftwareAppWorkloads = {
  /** The app's workloads: a workload alone itself, a release's own. */
  workloads: MimirWorkload[];
  /** A PromQL regex for their pods, undefined while there are none. */
  podPattern: string | undefined;
  isLoading: boolean;
  error: Error | null;
};

/**
 * The workloads of the app a page shows, and the names of their pods: a
 * workload alone is its own; an App's or a HelmRelease's are the ones its
 * Helm release installed on its cluster ({@link releaseWorkloadsOf}), read
 * again every {@link APP_REFRESH_MS}. The same read as a workload page's,
 * for one cluster, so the two share it.
 */
export function useSoftwareAppWorkloads(
  view: SoftwareAppView,
  { enabled = true }: { enabled?: boolean } = {},
): SoftwareAppWorkloads {
  const { installationName, clusterName } = view.data;
  const isRelease = Boolean(view.resource);
  const clustersByInstallation = useMemo(
    () =>
      isRelease && enabled && clusterName
        ? { [installationName]: [clusterName] }
        : undefined,
    [isRelease, enabled, installationName, clusterName],
  );
  const read = useMimirWorkloads({
    clustersByInstallation,
    refetchInterval: APP_REFRESH_MS,
  });

  const workloads = useMemo(() => {
    if (view.workload) {
      return [view.workload];
    }
    if (!clusterName) {
      return [];
    }
    return releaseWorkloadsOf(read.workloads, {
      clusterName,
      namespace: view.workloadNamespace,
      releaseName: view.podPrefix,
    });
  }, [
    view.workload,
    view.workloadNamespace,
    view.podPrefix,
    clusterName,
    read.workloads,
  ]);
  const podPattern = useMemo(() => podPatternOf(workloads), [workloads]);

  if (view.workload) {
    return { workloads, podPattern, isLoading: false, error: null };
  }
  return {
    workloads,
    podPattern,
    isLoading: Boolean(clustersByInstallation) && read.isLoading,
    error: read.errors[0] ?? null,
  };
}
