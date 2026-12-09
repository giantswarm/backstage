import type { ManagedCluster, WriteMode } from '../../lib/clusterManager';
import { COMMIT_NOT_OFFERED } from '../../lib/clusterWrites';

/**
 * How a cluster is deleted, decided by what it is: by a pull request where
 * Flux applies it from git, directly where nothing does. Where neither is
 * possible, `reason` says why.
 */
export type DeleteMode =
  | { mode: 'commit'; repository: string }
  | { mode: 'apply' }
  | { mode?: undefined; reason: string };

/**
 * The delete mode of a cluster from its `list_clusters` entry: its
 * `commitTarget` is read from the Flux Kustomization whose inventory lists
 * the cluster's HelmRelease, as `delete_cluster` decides it — a release in
 * git is removed in git (mode `commit`), any other deleted live (mode
 * `apply`). A cluster `list_clusters` no longer lists has only leftovers,
 * which go in mode `apply`.
 */
export function deleteModeOf(
  cluster: Pick<ManagedCluster, 'commitTarget'> | undefined,
  commitOffered: boolean,
): DeleteMode {
  const target = cluster?.commitTarget;
  if (!target) {
    return { mode: 'apply' };
  }
  if (target.note) {
    return {
      reason: `cluster-manager cannot tell whether the cluster is managed through GitOps: ${target.note}`,
    };
  }
  if (!commitOffered) {
    return {
      reason: `The cluster is managed through GitOps in ${target.repository}, so it is removed by a pull request. ${COMMIT_NOT_OFFERED}`,
    };
  }
  return { mode: 'commit', repository: target.repository };
}

/** The other mode, which the dialog does not ask cluster-manager about. */
export function otherMode(mode: WriteMode): WriteMode {
  return mode === 'commit' ? 'apply' : 'commit';
}
