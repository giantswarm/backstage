import {
  App,
  HelmRelease,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  collectDeploymentData,
  type DeploymentData,
} from '../deployments/DeploymentsDataProvider/utils';
import { workloadToDeploymentData } from '../deployments/DeploymentsDataProvider/mimirUtils';
import { getWorkloadNamespace } from '../deployments/utils/getWorkloadIdentifiers';
import { softwarePodPrefix } from './releaseNames';
import { SOFTWARE_STATUS_OPTIONS } from './softwareStatus';
import { ClusterTypes } from '../clusters/utils';
import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import { appKindLabel } from './SoftwareAppsPanel/softwareAppColumns';

/**
 * An app as its page shows it, whatever it was read from: what the Apps list
 * shows of it (`DeploymentData`), and the App or HelmRelease, or the
 * workload, it was read from.
 */
export type SoftwareAppView = {
  data: DeploymentData;
  resource?: App | HelmRelease;
  workload?: MimirWorkload;
  /** The prefix of its pods' names, which its metrics are read by. */
  podPrefix: string;
  /** The namespace its pods run in. */
  workloadNamespace: string;
  /** Whether it runs on the installation's management cluster. */
  onManagementCluster: boolean;
};

/** The view of an App or a HelmRelease. */
export function viewOfResource(resource: App | HelmRelease): SoftwareAppView {
  const data = collectDeploymentData({
    deployment: resource,
    catalogEntitiesMap: {},
    statusOptions: SOFTWARE_STATUS_OPTIONS,
  });
  return {
    data,
    resource,
    podPrefix: softwarePodPrefix(resource),
    workloadNamespace: getWorkloadNamespace(resource),
    onManagementCluster: data.clusterType === ClusterTypes.Management,
  };
}

/** The view of a workload only Mimir reports. */
export function viewOfWorkload(workload: MimirWorkload): SoftwareAppView {
  const data = workloadToDeploymentData(workload);
  return {
    data,
    workload,
    podPrefix: workload.name,
    workloadNamespace: workload.namespace,
    onManagementCluster: data.clusterType === ClusterTypes.Management,
  };
}

/** "the management cluster of meadow", "workload cluster thyme-juniper in meadow". */
export function placeOf(view: SoftwareAppView): string {
  const { installationName, clusterName } = view.data;
  if (view.onManagementCluster) {
    return `the management cluster of ${installationName}`;
  }
  return clusterName
    ? `workload cluster ${clusterName} in ${installationName}`
    : `a cluster in ${installationName}`;
}

/** One sentence on what the app is: its kind, where it is from and where it runs. */
export function summaryOf(view: SoftwareAppView): string {
  const { kind, sourceKind, sourceName } = view.data;
  const place = placeOf(view);
  if (kind === 'app') {
    return sourceName
      ? `App from ${sourceName}, on ${place}.`
      : `App on ${place}.`;
  }
  if (kind === 'helmrelease') {
    return sourceKind && sourceName
      ? `HelmRelease from ${sourceKind} ${sourceName}, on ${place}.`
      : `HelmRelease on ${place}.`;
  }
  return `${appKindLabel(kind)} on ${place}, known from metrics only.`;
}

/** "an App", "a HelmRelease". */
function articleOf(word: string): string {
  return /^[AEIOU]/.test(word) ? 'an' : 'a';
}

/**
 * The first message of a session about the app, and whether it is to
 * troubleshoot it: it names the app's resource, or its workload, with its
 * kind, environment, cluster and namespace, and where its chart is from, so
 * the agent finds it. Troubleshooting where the app failed, or where its
 * workloads have fewer replicas ready than desired.
 */
export function softwareAppAiPrompt(
  view: SoftwareAppView,
  replicas?: { desired: number; ready: number },
): { troubleshoot: boolean; message: string; title: string } {
  const { data } = view;
  const kindLabel = appKindLabel(data.kind);
  const cluster = data.clusterName ?? data.installationName;
  const clusterPhrase = view.onManagementCluster
    ? `the management cluster '${cluster}'`
    : `workload cluster '${cluster}' of installation '${data.installationName}'`;
  const notReady = replicas ? replicas.ready < replicas.desired : false;
  const troubleshoot = data.status === 'failed' || notReady;
  const ask = troubleshoot
    ? 'Please help me troubleshoot it.'
    : 'Please show me basic details, so that I can ask further questions about it.';

  let about: string;
  if (view.resource) {
    const source =
      data.sourceKind && data.sourceName
        ? ` Its chart${data.chartName ? ` '${data.chartName}'` : ''} comes from ${data.sourceKind === 'AppCatalog' ? 'the app catalog' : data.sourceKind} '${data.sourceName}'.`
        : '';
    about =
      `There is ${articleOf(kindLabel)} ${kindLabel} resource named '${data.name}' in namespace '${data.namespace}' on the management cluster of installation '${data.installationName}'.` +
      ` It installs to namespace '${view.workloadNamespace}' on ${clusterPhrase}.${source}`;
  } else {
    about =
      `There is ${articleOf(kindLabel)} ${kindLabel} named '${data.name}' in namespace '${data.namespace}' on ${clusterPhrase}.` +
      ' No App or HelmRelease installs it; the portal knows it from metrics only.';
  }
  if (notReady && replicas) {
    about += ` ${replicas.ready} of ${replicas.desired} replicas are ready.`;
  }
  return {
    troubleshoot,
    message: `${about}\n\n${ask}`,
    title: `${kindLabel} ${data.name}`,
  };
}
