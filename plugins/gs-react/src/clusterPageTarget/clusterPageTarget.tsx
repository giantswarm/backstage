import { createContext, useContext } from 'react';

/** The cluster a cluster page shows, as an action other plugins attach needs it. */
export type ClusterPageTarget = {
  installationName: string;
  name: string;
  namespace: string;
  /** The organization the cluster belongs to: its label, else its `org-` namespace. */
  organization: string;
  /** The installation's own cluster. */
  isManagementCluster: boolean;
  /** Deletion was requested and the cluster is not gone yet. */
  isDeleting: boolean;
  /** The Flux HelmRelease whose chart rendered the cluster; absent for an App-based one. */
  helmRelease?: { name: string; namespace: string };
};

/**
 * The cluster of the cluster page, which gs provides around the
 * `clusterActions` attachments of `page:gs/clusters`.
 *
 * @public
 */
export const ClusterPageTargetContext = createContext<
  ClusterPageTarget | undefined
>(undefined);

/**
 * The cluster of the page a `clusterActions` attachment of `page:gs/clusters`
 * renders on; `undefined` while it loads, where it is not found, and outside
 * a cluster page. Plain fields rather than the resource, so the contributing
 * plugin depends on no more of gs than this.
 *
 * @public
 */
export function useClusterPageTarget(): ClusterPageTarget | undefined {
  return useContext(ClusterPageTargetContext);
}
