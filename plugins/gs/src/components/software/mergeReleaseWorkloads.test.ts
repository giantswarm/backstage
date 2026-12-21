import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import type { DeploymentData } from '../deployments/DeploymentsDataProvider/utils';
import {
  mergeWorkloads,
  workloadToDeploymentData,
} from '../deployments/DeploymentsDataProvider/mimirUtils';
import { mergeReleaseWorkloads } from './mergeReleaseWorkloads';
import type { ReleaseRef } from './workloadAttribution';

const workload = (name: string, replicas = 1): MimirWorkload => ({
  installationName: 'meadow',
  kind: 'deployment',
  name,
  namespace: 'ingress',
  clusterName: 'thyme-juniper',
  desiredReplicas: replicas,
  readyReplicas: replicas,
  createdTimestamp: undefined,
  kubeLabels: {},
  rawMetrics: [],
});

// App `ingress-nginx`, whose chart names its Deployment
// `<release>-controller`; kube-state-metrics reports no instance label.
const app: DeploymentData = {
  installationName: 'meadow',
  kind: 'app',
  clusterName: 'thyme-juniper',
  name: 'ingress-nginx',
  namespace: 'org-ingress',
  targetNamespace: 'ingress',
  version: '4.11.0',
  attemptedVersion: '4.11.0',
  chartName: 'ingress-nginx',
  apiVersion: 'application.giantswarm.io/v1alpha1',
};
const ref: ReleaseRef = {
  key: 'meadow/app/org-ingress/ingress-nginx',
  installationName: 'meadow',
  kind: 'App',
  name: 'ingress-nginx',
  namespace: 'org-ingress',
  clusterName: 'thyme-juniper',
  workloadNamespace: 'ingress',
  releaseName: 'ingress-nginx',
  chartName: 'ingress-nginx',
};
const workloads = [
  workload('ingress-nginx-controller', 2),
  workload('ingress-nginx-defaultbackend'),
  workload('echo'),
];

describe('mergeReleaseWorkloads', () => {
  it('puts each workload in one row: its App’s, or its own', () => {
    const rows = mergeReleaseWorkloads([{ data: app, ref }], workloads, {});
    expect(rows.map(row => row.name)).toEqual(['ingress-nginx', 'echo']);
    expect(rows[0].replicaStatus).toEqual({ desired: 3, ready: 3 });
  });
});

describe('mergeWorkloads, the Deployments list’s', () => {
  it('keeps its own matching: by exact name only', () => {
    const rows = mergeWorkloads(
      [app],
      workloads.map(workloadToDeploymentData),
      {},
    );
    expect(rows.map(row => row.name)).toEqual([
      'ingress-nginx',
      'ingress-nginx-controller',
      'ingress-nginx-defaultbackend',
      'echo',
    ]);
    expect(rows[0].replicaStatus).toBeUndefined();
  });
});
