import {
  App,
  HelmRelease,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import {
  softwareAppAiPrompt,
  summaryOf,
  viewOfResource,
  viewOfWorkload,
} from './softwareAppView';

const workloadClusterApp = new App(
  {
    apiVersion: 'application.giantswarm.io/v1alpha1',
    kind: 'App',
    metadata: {
      name: 'thyme-juniper-ingress-nginx',
      namespace: 'org-bramble-heather',
      labels: { 'giantswarm.io/cluster': 'thyme-juniper' },
    },
    spec: {
      name: 'ingress-nginx',
      namespace: 'kube-system',
      version: '4.11.0',
      catalog: 'giantswarm',
      kubeConfig: {
        inCluster: false,
        secret: {
          name: 'thyme-juniper-kubeconfig',
          namespace: 'org-bramble-heather',
        },
      },
    },
    status: { version: '4.10.0', release: { status: 'deployed' } },
  } as any,
  'meadow',
);

const failedRelease = new HelmRelease(
  {
    apiVersion: 'helm.toolkit.fluxcd.io/v2',
    kind: 'HelmRelease',
    metadata: { name: 'grafana-agent', namespace: 'monitoring' },
    spec: {
      targetNamespace: 'monitoring',
      chart: {
        spec: {
          chart: 'grafana-agent',
          sourceRef: { kind: 'HelmRepository', name: 'grafana' },
        },
      },
    },
    status: {
      conditions: [{ type: 'Ready', status: 'False', reason: 'UpgradeFailed' }],
    },
  } as any,
  'meadow',
);

const workload: MimirWorkload = {
  installationName: 'meadow',
  kind: 'deployment',
  name: 'payments-api',
  namespace: 'payments',
  clusterName: 'thyme-juniper',
  desiredReplicas: 2,
  readyReplicas: 2,
  createdTimestamp: undefined,
  kubeLabels: {},
  rawMetrics: [],
};

describe('summaryOf', () => {
  it('says what the app is and where it runs', () => {
    expect(summaryOf(viewOfResource(workloadClusterApp))).toBe(
      'App from giantswarm-catalog, on workload cluster thyme-juniper in meadow.',
    );
    expect(summaryOf(viewOfResource(failedRelease))).toBe(
      'HelmRelease from HelmRepository grafana, on the management cluster of meadow.',
    );
    expect(summaryOf(viewOfWorkload(workload))).toBe(
      'Deployment on workload cluster thyme-juniper in meadow, known from metrics only.',
    );
  });
});

describe('softwareAppAiPrompt', () => {
  it('names the resource, where it installs to, and its source, to inspect', () => {
    const prompt = softwareAppAiPrompt(viewOfResource(workloadClusterApp));
    expect(prompt.troubleshoot).toBe(false);
    expect(prompt.title).toBe('App thyme-juniper-ingress-nginx');
    expect(prompt.message).toContain(
      "an App resource named 'thyme-juniper-ingress-nginx' in namespace 'org-bramble-heather' on the management cluster of installation 'meadow'",
    );
    expect(prompt.message).toContain(
      "installs to namespace 'kube-system' on workload cluster 'thyme-juniper' of installation 'meadow'",
    );
    expect(prompt.message).toContain(
      "comes from the app catalog 'giantswarm-catalog'",
    );
    expect(prompt.message).toContain('show me basic details');
  });

  it('troubleshoots a failed app', () => {
    const prompt = softwareAppAiPrompt(viewOfResource(failedRelease));
    expect(prompt.troubleshoot).toBe(true);
    expect(prompt.message).toContain("comes from HelmRepository 'grafana'");
    expect(prompt.message).toContain('help me troubleshoot it');
  });

  it('troubleshoots where fewer replicas are ready than desired', () => {
    const prompt = softwareAppAiPrompt(viewOfResource(workloadClusterApp), {
      desired: 3,
      ready: 1,
    });
    expect(prompt.troubleshoot).toBe(true);
    expect(prompt.message).toContain('1 of 3 replicas are ready');
  });

  it('names a workload alone by its cluster and says no resource installs it', () => {
    const prompt = softwareAppAiPrompt(viewOfWorkload(workload));
    expect(prompt.title).toBe('Deployment payments-api');
    expect(prompt.message).toContain(
      "Deployment named 'payments-api' in namespace 'payments' on workload cluster 'thyme-juniper' of installation 'meadow'",
    );
    expect(prompt.message).toContain('No App or HelmRelease installs it');
  });
});
