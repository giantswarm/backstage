import { useMemo } from 'react';
import { useMimirQuery } from '@giantswarm/backstage-plugin-gs-react';
import {
  type MimirWorkload,
  useMimirWorkloads,
} from '../hooks/useMimirWorkloads';
import type { PodSelection } from '../hooks/podSelection';
import { APP_REFRESH_MS } from './SoftwareAppPage/useSoftwareAppRead';
import { releaseRefOf } from './releaseRefs';
import type { SoftwareAppView } from './softwareAppView';
import {
  podOwnersQuery,
  podSelectionOf,
  type PodOwner,
} from './softwareAppWorkloads';
import { useInstallationReleases } from './useInstallationReleases';
import { attributeWorkloads } from './workloadAttribution';

export type SoftwareAppWorkloads = {
  /** The app's workloads: a workload alone itself, a release's own. */
  workloads: MimirWorkload[];
  /** Their pods, for a query; undefined while there are none. */
  pods: PodSelection | undefined;
  /**
   * Whether a release's workloads were told apart by their names, as
   * kube-state-metrics reports no label that says.
   */
  byName: boolean;
  /**
   * Why the other Apps and HelmReleases of its environment could not be
   * listed: then only workloads certainly its own are, the ones labelled
   * for it or named exactly after its release or chart, and some of its
   * own may be missing.
   */
  releasesErrors: Error[];
  isLoading: boolean;
  error: Error | null;
};

/**
 * The workloads of the app a page shows, and their pods: a workload alone
 * is its own; an App's or a HelmRelease's are the ones
 * {@link attributeWorkloads} gives it among its installation's Apps and
 * HelmReleases, the Apps list's rule, read again every
 * {@link APP_REFRESH_MS}. Where those could not all be listed, a release
 * takes only the workloads named exactly after it, not `<release>-…`,
 * which another release it does not know of may have installed. Their pods are selected by their owners where
 * kube-state-metrics reports them, else by their names
 * ({@link podSelectionOf}).
 */
export function useSoftwareAppWorkloads(
  view: SoftwareAppView,
  { enabled = true }: { enabled?: boolean } = {},
): SoftwareAppWorkloads {
  const { installationName, clusterName } = view.data;
  const { resource } = view;
  const isRelease = Boolean(resource);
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
  const installation = useInstallationReleases(
    installationName,
    isRelease && enabled,
  );

  const selected = useMemo(() => {
    if (view.workload) {
      return { workloads: [view.workload], byName: false };
    }
    if (!resource || !clusterName) {
      return { workloads: [], byName: false };
    }
    // Itself as the list reads it, with its chart's name from its
    // OCIRepository, once read; until then as the page read it.
    const own = releaseRefOf(resource, view.data);
    const self =
      installation.releases.find(release => release.key === own.key) ?? own;
    const others = installation.releases.filter(
      release => release.key !== own.key,
    );
    const { byRelease, claimedBy } = attributeWorkloads(
      [self, ...others],
      read.workloads,
      { byPrefix: installation.errors.length === 0 },
    );
    return {
      workloads: byRelease.get(self.key) ?? [],
      byName: claimedBy.get(self.key) === 'name',
    };
  }, [
    view.workload,
    view.data,
    resource,
    clusterName,
    installation.releases,
    installation.errors.length,
    read.workloads,
  ]);

  const ownersEnabled =
    enabled && Boolean(clusterName) && selected.workloads.length > 0;
  const owners = useMimirQuery({
    installationName,
    query: podOwnersQuery(clusterName ?? '', view.workloadNamespace),
    enabled: ownersEnabled,
    refetchInterval: APP_REFRESH_MS,
  });
  const ownersLoading = ownersEnabled && owners.isLoading;

  const pods = useMemo(() => {
    if (ownersLoading || !clusterName) {
      return undefined;
    }
    // Where the owners could not be read, the names say.
    const podOwners: PodOwner[] | undefined = owners.error
      ? undefined
      : (owners.data?.data?.result ?? []).map(({ metric }) => ({
          ownerKind: metric.owner_kind ?? '',
          ownerName: metric.owner_name ?? '',
        }));
    return podSelectionOf(selected.workloads, {
      clusterName,
      namespace: view.workloadNamespace,
      owners: podOwners,
    });
  }, [
    ownersLoading,
    clusterName,
    view.workloadNamespace,
    selected.workloads,
    owners.data,
    owners.error,
  ]);

  const releaseLoading =
    Boolean(clustersByInstallation) &&
    (read.isLoading || installation.isLoading);
  return {
    workloads: selected.workloads,
    pods,
    byName: selected.byName,
    releasesErrors: view.workload ? [] : installation.errors,
    isLoading: releaseLoading || ownersLoading,
    error: view.workload ? null : (read.errors[0] ?? null),
  };
}
