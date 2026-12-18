import { useMemo } from 'react';
import {
  KubePodOwner,
  KubeReplicasetOwner,
} from '@giantswarm/backstage-plugin-gs-common';
import {
  type MimirQueryResponse,
  sanitizePromQLValue,
  useMimirQuery,
} from '@giantswarm/backstage-plugin-gs-react';
import {
  App,
  HelmRelease,
  useResources,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  type MimirWorkload,
  useMimirWorkloads,
} from '../hooks/useMimirWorkloads';
import { collectDeploymentData } from '../deployments/DeploymentsDataProvider/utils';
import {
  getWorkloadNamespace,
  getWorkloadPodPrefix,
} from '../deployments/utils/getWorkloadIdentifiers';
import { APP_REFRESH_MS } from './SoftwareAppPage/useSoftwareAppRead';
import type { SoftwareAppView } from './softwareAppView';
import {
  podPatternOf,
  releaseWorkloadsOf,
  type WorkloadOwners,
} from './softwareAppWorkloads';

export type SoftwareAppWorkloads = {
  /** The app's workloads: a workload alone itself, a release's own. */
  workloads: MimirWorkload[];
  /** A PromQL regex for their pods, undefined while there are none. */
  podPattern: string | undefined;
  /**
   * Whether a release's workloads were told apart by their names, as
   * kube-state-metrics does not report their instance label.
   */
  byName: boolean;
  isLoading: boolean;
  error: Error | null;
};

function ownersOf(
  pods: MimirQueryResponse | undefined,
  replicaSets: MimirQueryResponse | undefined,
): WorkloadOwners {
  return {
    pods: (pods?.data?.result ?? []).map(({ metric }) => ({
      pod: metric.pod ?? '',
      ownerKind: metric.owner_kind ?? '',
      ownerName: metric.owner_name ?? '',
    })),
    replicaSets: (replicaSets?.data?.result ?? []).map(({ metric }) => ({
      replicaSet: metric.replicaset ?? '',
      ownerKind: metric.owner_kind ?? '',
      ownerName: metric.owner_name ?? '',
    })),
  };
}

/**
 * The release names of the other Apps and HelmReleases of the installation
 * that install into this cluster and namespace, which may claim a workload
 * named after this one's release ({@link releaseWorkloadsOf}). The same
 * reads as the Apps list's.
 */
function useOtherReleaseNames(
  view: SoftwareAppView,
  enabled: boolean,
): { names: string[]; isLoading: boolean } {
  const { installationName, clusterName } = view.data;
  const installations = enabled ? [installationName] : [];
  const apps = useResources(installations, App);
  const helmReleases = useResources(installations, HelmRelease);
  const names = useMemo(() => {
    const self = view.resource;
    return [...apps.resources, ...helmReleases.resources]
      .filter(
        other =>
          other !== self &&
          !(
            self &&
            other.getKind() === self.getKind() &&
            other.getNamespace() === self.getNamespace() &&
            other.getName() === self.getName()
          ),
      )
      .filter(
        other =>
          getWorkloadNamespace(other) === view.workloadNamespace &&
          collectDeploymentData({ deployment: other, catalogEntitiesMap: {} })
            .clusterName === clusterName,
      )
      .map(getWorkloadPodPrefix);
  }, [
    apps.resources,
    helmReleases.resources,
    view.resource,
    view.workloadNamespace,
    clusterName,
  ]);
  return {
    names,
    isLoading: enabled && (apps.isLoading || helmReleases.isLoading),
  };
}

/**
 * The workloads of the app a page shows, and the names of their pods: a
 * workload alone is its own; an App's or a HelmRelease's are the ones its
 * Helm release installed on its cluster ({@link releaseWorkloadsOf}), read
 * again every {@link APP_REFRESH_MS}. Their pods are the ones their owner
 * series name, else the ones their names say ({@link podPatternOf}).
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
  const others = useOtherReleaseNames(view, isRelease && enabled);

  const selected = useMemo(() => {
    if (view.workload) {
      return { workloads: [view.workload], byName: false };
    }
    if (!clusterName) {
      return { workloads: [], byName: false };
    }
    return releaseWorkloadsOf(read.workloads, {
      clusterName,
      namespace: view.workloadNamespace,
      releaseName: view.podPrefix,
      otherReleaseNames: others.names,
    });
  }, [
    view.workload,
    view.workloadNamespace,
    view.podPrefix,
    clusterName,
    read.workloads,
    others.names,
  ]);

  const ownersEnabled =
    enabled && Boolean(clusterName) && selected.workloads.length > 0;
  const scope = `cluster_id="${sanitizePromQLValue(clusterName ?? '')}",namespace="${sanitizePromQLValue(view.workloadNamespace)}"`;
  const podOwners = useMimirQuery({
    installationName,
    query: `${KubePodOwner.name}{${scope}}`,
    enabled: ownersEnabled,
    refetchInterval: APP_REFRESH_MS,
  });
  const replicaSetOwners = useMimirQuery({
    installationName,
    query: `${KubeReplicasetOwner.name}{${scope},owner_kind="Deployment"}`,
    enabled: ownersEnabled,
    refetchInterval: APP_REFRESH_MS,
  });
  const ownersLoading =
    ownersEnabled && (podOwners.isLoading || replicaSetOwners.isLoading);

  const podPattern = useMemo(() => {
    if (ownersLoading) {
      return undefined;
    }
    // Where the owner series could not be read, the names say.
    const owners =
      podOwners.error || replicaSetOwners.error
        ? undefined
        : ownersOf(podOwners.data, replicaSetOwners.data);
    return podPatternOf(selected.workloads, owners);
  }, [
    ownersLoading,
    selected.workloads,
    podOwners.data,
    podOwners.error,
    replicaSetOwners.data,
    replicaSetOwners.error,
  ]);

  const releaseLoading =
    Boolean(clustersByInstallation) && (read.isLoading || others.isLoading);
  return {
    workloads: selected.workloads,
    podPattern,
    byName: selected.byName,
    isLoading: releaseLoading || ownersLoading,
    error: view.workload ? null : (read.errors[0] ?? null),
  };
}
