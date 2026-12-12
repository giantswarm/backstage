import { createContext, useContext, type ReactNode } from 'react';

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

const NO_PROVIDER = Symbol('no ClusterPageTargetProvider');

const ClusterPageTargetContext = createContext<
  ClusterPageTarget | undefined | typeof NO_PROVIDER
>(NO_PROVIDER);

/**
 * Provides the cluster of a cluster page to `useClusterPageTarget`. gs renders
 * it with the cluster it reads, on the classic cluster page and the Platform
 * section's.
 *
 * @public
 */
export function ClusterPageTargetProvider({
  value,
  children,
}: {
  /** `undefined` while the cluster loads or where it is not found. */
  value: ClusterPageTarget | undefined;
  children: ReactNode;
}) {
  return (
    <ClusterPageTargetContext.Provider value={value}>
      {children}
    </ClusterPageTargetContext.Provider>
  );
}

/**
 * The cluster of the cluster page a component renders on: a
 * `clusterActions` attachment of `page:gs/clusters`, or the ⋮ menu of the
 * Platform section's cluster page; `undefined` while it loads or where it is
 * not found. Plain fields rather than the resource, so the contributing
 * plugin depends on no more of gs than this. Throws outside a cluster page.
 *
 * @public
 */
export function useClusterPageTarget(): ClusterPageTarget | undefined {
  const value = useContext(ClusterPageTargetContext);
  if (value === NO_PROVIDER) {
    throw new Error(
      'useClusterPageTarget is used outside a cluster page (no ClusterPageTargetProvider)',
    );
  }
  return value;
}
