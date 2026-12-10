import {
  getHelmReleaseName,
  getHelmReleaseNamespace,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { organizationNameOfNamespace } from '@giantswarm/backstage-plugin-gs-common';
import type { ClusterPageTarget } from '@giantswarm/backstage-plugin-gs-react';
import type { ClusterLoadingStatus } from './useCurrentCluster';
import { getClusterOrganization, isManagementCluster } from '../utils';

/**
 * The cluster a cluster page reads, as the actions of other plugins on the
 * page read it with gs-react's `useClusterPageTarget`; `undefined` while it
 * loads or where it is not found.
 */
export function clusterPageTargetOf({
  installationName,
  cluster,
  isDeleting,
}: Pick<ClusterLoadingStatus, 'installationName' | 'cluster' | 'isDeleting'>):
  ClusterPageTarget | undefined {
  if (!cluster) {
    return undefined;
  }
  const namespace = cluster.getNamespace() ?? '';
  const helmReleaseName = getHelmReleaseName(cluster);
  const helmReleaseNamespace = getHelmReleaseNamespace(cluster);
  return {
    installationName,
    name: cluster.getName(),
    namespace,
    organization:
      getClusterOrganization(cluster) ??
      organizationNameOfNamespace(namespace) ??
      '',
    isManagementCluster: isManagementCluster(cluster),
    isDeleting,
    helmRelease:
      helmReleaseName && helmReleaseNamespace
        ? { name: helmReleaseName, namespace: helmReleaseNamespace }
        : undefined,
  };
}
