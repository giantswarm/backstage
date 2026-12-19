import {
  Annotations,
  Constants,
  Labels,
} from '@giantswarm/backstage-plugin-gs-common';
import { ClusterStatuses } from './ClusterStatus';
import { toSentenceCase } from '../utils/helpers';
import {
  AWSCluster,
  AzureASOManagedCluster,
  AzureCluster,
  Cluster,
  KubeObjectInterface,
  ProviderCluster,
  VCDCluster,
  VSphereCluster,
} from '@giantswarm/backstage-plugin-kubernetes-react';

export const ClusterTypes = {
  Management: 'management',
  Workload: 'workload',
} as const;

function isImported(cluster: Cluster) {
  return getClusterAppName(cluster) === Constants.CAPI_IMPORTER_APP_NAME;
}

/** Deletion was requested and the object is not gone yet. */
export function isMarkedForDeletion(object: KubeObjectInterface): boolean {
  return object.metadata?.deletionTimestamp !== undefined;
}

export function isClusterDeleting(cluster: Cluster): boolean {
  return isMarkedForDeletion(cluster.jsonData);
}

/** How often a page re-reads a cluster being deleted, and what it shows of it. */
export const DELETING_CLUSTER_REFRESH_MS = 10_000;

/** How often a page re-reads a live cluster, to notice a deletion that starts. */
export const LIVE_CLUSTER_REFRESH_MS = 60_000;

function isCreating(cluster: Cluster) {
  const controlPlaneInitializedCondition =
    cluster.findControlPlaneInitializedCondition();

  if (!controlPlaneInitializedCondition) {
    return true;
  }

  return controlPlaneInitializedCondition.status === 'False';
}

function hasClusterAppLabel(cluster: Cluster) {
  return Boolean(
    getClusterAppName(cluster)?.startsWith(Constants.CLUSTER_APP_NAME_PREFIX),
  );
}

export function getClusterDescription(cluster: Cluster) {
  return cluster.getAnnotations()?.[Annotations.annotationClusterDescription];
}

export function getClusterAppName(cluster: Cluster) {
  return cluster.getLabels()?.[Labels.labelApp];
}

export function getClusterAppVersion(cluster: Cluster) {
  return cluster.getLabels()?.[Labels.labelAppVersion];
}

export function getClusterReleaseVersion(cluster: Cluster) {
  return cluster.getLabels()?.[Labels.labelReleaseVersion];
}

export function getClusterOrganization(cluster: Cluster) {
  return cluster.getLabels()?.[Labels.labelOrganization];
}

export function getClusterServicePriority(cluster: Cluster) {
  return cluster.getLabels()?.[Labels.labelServicePriority];
}

export function getClusterCreationTimestamp(cluster: Cluster) {
  return isImported(cluster)
    ? cluster.getAnnotations()?.[
        Annotations.annotationImportedClusterCreationTimestamp
      ]
    : cluster.getCreatedTimestamp();
}

export function isManagementCluster(cluster: Cluster) {
  return (
    cluster.getNamespace() === Constants.MANAGEMENT_CLUSTER_NAMESPACE &&
    cluster.getName() === cluster.cluster &&
    hasClusterAppLabel(cluster)
  );
}

export function calculateClusterType(cluster: Cluster) {
  return isManagementCluster(cluster)
    ? ClusterTypes.Management
    : ClusterTypes.Workload;
}

export function calculateClusterStatus(cluster: Cluster) {
  if (isClusterDeleting(cluster)) {
    return ClusterStatuses.Deleting;
  }

  if (isCreating(cluster)) {
    return ClusterStatuses.Creating;
  }

  return ClusterStatuses.Ready;
}

export function calculateClusterLabels(cluster: Cluster) {
  const labels = cluster.getLabels();
  if (!labels) {
    return undefined;
  }

  return Object.entries(labels).map(([key, value]) => {
    return value === '' ? key : `${key}: ${value}`;
  });
}

export const ClusterProviders = {
  AWS: 'aws',
  Azure: 'azure',
  VSphere: 'vsphere',
  VCD: 'vcd',
} as const;

export function calculateClusterProvider(cluster: Cluster) {
  const clusterAppName = getClusterAppName(cluster);

  switch (clusterAppName) {
    case 'cluster-aws':
      return ClusterProviders.AWS;
    case 'cluster-azure':
    case 'cluster-aks':
      return ClusterProviders.Azure;
    case 'cluster-vsphere':
      return ClusterProviders.VSphere;
    case 'cluster-cloud-director':
      return ClusterProviders.VCD;
    default:
      return undefined;
  }
}

export function formatClusterType(clusterType: 'management' | 'workload') {
  switch (clusterType) {
    case ClusterTypes.Management:
      return 'Management cluster';
    case ClusterTypes.Workload:
      return 'Workload cluster';
    default:
      return clusterType;
  }
}

export function formatClusterProvider(provider: string) {
  switch (provider) {
    case ClusterProviders.AWS:
      return 'AWS';
    case ClusterProviders.Azure:
      return 'Azure';
    case ClusterProviders.VSphere:
      return 'vSphere';
    case ClusterProviders.VCD:
      return 'Cloud Director';
    default:
      return provider;
  }
}

export function formatServicePriority(servicePriority: string) {
  return toSentenceCase(servicePriority);
}

export function findProviderClusterAppVersion(
  providerCluster: ProviderCluster,
) {
  return providerCluster.getLabels()?.[Labels.labelAppVersion];
}

export function findProviderClusterAppSourceLocation(
  providerCluster: ProviderCluster,
) {
  switch (true) {
    case providerCluster instanceof AWSCluster:
      return 'https://github.com/giantswarm/cluster-aws';
    case providerCluster instanceof AzureCluster:
      return 'https://github.com/giantswarm/cluster-azure';
    case providerCluster instanceof AzureASOManagedCluster:
      return 'https://github.com/giantswarm/cluster-aks';
    case providerCluster instanceof VSphereCluster:
      return 'https://github.com/giantswarm/cluster-vsphere';
    case providerCluster instanceof VCDCluster:
      return 'https://github.com/giantswarm/cluster-cloud-director';
    default:
      return undefined;
  }
}

export function getClusterK8sAPIUrl(cluster: Cluster) {
  const controlPlaneEndpoint = cluster.getControlPlaneEndpoint();
  if (!controlPlaneEndpoint) {
    return undefined;
  }

  const host = controlPlaneEndpoint.host;
  const port = controlPlaneEndpoint.port;

  if (!host) return undefined;

  const url = `${host}${port ? `:${port}` : ''}`;

  return url.startsWith('https://') ? url : `https://${url}`;
}

/**
 * The `kubectl gs login` command for a cluster, with the installation's base
 * domain: the management cluster's API alone, a workload cluster's with the
 * client certificate flags.
 */
export function getKubectlGsLoginCommand(
  baseDomain: string,
  clusterName: string,
  isMC: boolean,
) {
  const baseCommand = `kubectl gs login api.${baseDomain}`;

  if (isMC) {
    return baseCommand;
  }

  return `${baseCommand} \\\n  --workload-cluster ${clusterName} \\\n  --certificate-group system:masters`;
}

/**
 * The provider a cluster's releases are named and tagged by: its cluster
 * app's name without `cluster-` (`cluster-aws` → `aws`, `cluster-aks` →
 * `aks`). The Release resources are `<provider>-<version>` and the release
 * notes are tagged `<provider>/v<version>` in giantswarm/releases. Undefined
 * for a cluster app outside that naming.
 */
export function getClusterReleaseProvider(
  cluster: Cluster,
): string | undefined {
  return releaseProviderOfApp(getClusterAppName(cluster));
}

/** {@link getClusterReleaseProvider} from the cluster app's name. */
export function releaseProviderOfApp(
  clusterAppName: string | undefined,
): string | undefined {
  return clusterAppName?.match(/^cluster-([a-z][a-z0-9-]*)$/)?.[1];
}

/**
 * What the cluster pages' "Inspect with AI" button asks, the classic page and
 * the shell's alike: to troubleshoot a cluster that is not ready, to show the
 * basic details of one that is. `title` names the session in the Agent
 * Platform, where the prompt would title it badly.
 */
export function clusterAiPrompt(
  cluster: Cluster,
  installationName: string,
): { troubleshoot: boolean; message: string; title: string } {
  const name = cluster.getName();
  const namespace = cluster.getNamespace();
  const troubleshoot =
    calculateClusterStatus(cluster) !== ClusterStatuses.Ready;
  const message = troubleshoot
    ? `Please read the cluster resource named '${name}' in namespace '${namespace}' on management cluster '${installationName}' and help me troubleshoot it.`
    : `Please read the cluster resource named '${name}' in namespace '${namespace}' on management cluster '${installationName}', and show me basic details, so that I can ask further questions about it.`;
  return { troubleshoot, message, title: `Cluster ${name}` };
}
