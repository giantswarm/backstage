import type { DeploymentData } from '../deployments/DeploymentsDataProvider/utils';

/**
 * The kinds of an app that has a resource of its own, read from its
 * installation's management cluster: an App or a Flux HelmRelease.
 */
export const RESOURCE_APP_KINDS = ['app', 'helmrelease'] as const;

/**
 * The kinds of a workload only Mimir reports (kube-state-metrics), with no
 * App or HelmRelease of its own.
 */
export const WORKLOAD_APP_KINDS = [
  'deployment',
  'statefulset',
  'daemonset',
] as const;

export type ResourceAppKind = (typeof RESOURCE_APP_KINDS)[number];
export type WorkloadAppKind = (typeof WORKLOAD_APP_KINDS)[number];

/**
 * An App or a HelmRelease: where its resource lives, which is always the
 * installation's management cluster, whichever cluster it installs to.
 * `/software/apps/<installation>/<kind>/<namespace>/<name>`.
 */
export type ResourceAppAddress = {
  installationName: string;
  kind: ResourceAppKind;
  namespace: string;
  name: string;
};

/**
 * A workload only Mimir reports: as kube-state-metrics labels it, the
 * cluster it runs on, its namespace and its name.
 * `/software/apps/<installation>/<kind>/<cluster>/<namespace>/<name>`.
 */
export type WorkloadAppAddress = {
  installationName: string;
  kind: WorkloadAppKind;
  cluster: string;
  namespace: string;
  name: string;
};

export type SoftwareAppAddress = ResourceAppAddress | WorkloadAppAddress;

export function isResourceAppKind(kind: string): kind is ResourceAppKind {
  return (RESOURCE_APP_KINDS as readonly string[]).includes(kind);
}

export function isWorkloadAppKind(kind: string): kind is WorkloadAppKind {
  return (WORKLOAD_APP_KINDS as readonly string[]).includes(kind);
}

export function isWorkloadAppAddress(
  address: SoftwareAppAddress,
): address is WorkloadAppAddress {
  return isWorkloadAppKind(address.kind);
}

/**
 * The address of a row of the Apps list, or none where the row lacks a part
 * of it: an App or HelmRelease by its resource, a workload by its cluster.
 */
export function appAddressOf(
  row: Pick<
    DeploymentData,
    'installationName' | 'kind' | 'clusterName' | 'namespace' | 'name'
  >,
): SoftwareAppAddress | undefined {
  const { installationName, kind, namespace, name, clusterName } = row;
  if (!installationName || !namespace || !name) {
    return undefined;
  }
  if (isResourceAppKind(kind)) {
    return { installationName, kind, namespace, name };
  }
  if (isWorkloadAppKind(kind) && clusterName) {
    return { installationName, kind, cluster: clusterName, namespace, name };
  }
  return undefined;
}

/** One string per address, to start a page's state afresh for another app. */
export function appAddressKey(address: SoftwareAppAddress): string {
  return isWorkloadAppAddress(address)
    ? [
        address.installationName,
        address.kind,
        address.cluster,
        address.namespace,
        address.name,
      ].join('/')
    : [
        address.installationName,
        address.kind,
        address.namespace,
        address.name,
      ].join('/');
}
