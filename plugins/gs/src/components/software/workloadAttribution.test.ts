import { App } from '@giantswarm/backstage-plugin-kubernetes-react';
import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import { releaseRefOfResource } from './releaseRefs';
import { attributeWorkloads, type ReleaseRef } from './workloadAttribution';

const workload = (
  name: string,
  extra: Partial<MimirWorkload> = {},
): MimirWorkload => ({
  installationName: 'meadow',
  kind: 'deployment',
  name,
  namespace: 'shop',
  clusterName: 'thyme-juniper',
  desiredReplicas: 1,
  readyReplicas: 1,
  createdTimestamp: undefined,
  kubeLabels: {},
  rawMetrics: [],
  ...extra,
});

const release = (
  releaseName: string,
  extra: Partial<ReleaseRef> = {},
): ReleaseRef => ({
  key: `meadow/helmrelease/org-shop/${releaseName}`,
  installationName: 'meadow',
  kind: 'HelmRelease',
  name: releaseName,
  namespace: 'org-shop',
  clusterName: 'thyme-juniper',
  workloadNamespace: 'shop',
  releaseName,
  ...extra,
});

/** Each release's workloads by name, and the unclaimed ones. */
function attribute(releases: ReleaseRef[], workloads: MimirWorkload[]) {
  const { byRelease, claimedBy, unclaimed } = attributeWorkloads(
    releases,
    workloads,
  );
  return {
    own: Object.fromEntries(
      releases.map(r => [
        r.name,
        (byRelease.get(r.key) ?? []).map(w => w.name),
      ]),
    ),
    by: Object.fromEntries(releases.map(r => [r.name, claimedBy.get(r.key)])),
    unclaimed: unclaimed.map(w => w.name),
  };
}

describe('attributeWorkloads', () => {
  it('gives a workload to the HelmRelease helm-controller’s labels name, first', () => {
    const labelled = workload('checkout', {
      // helm-controller's labels, as kube-state-metrics reports them on
      // the workload's labels series.
      rawMetrics: [
        {
          metricName: 'kube_deployment_labels',
          labels: {
            label_helm_toolkit_fluxcd_io_name: 'payments',
            label_helm_toolkit_fluxcd_io_namespace: 'org-shop',
          },
          value: 1,
        },
      ],
      kubeLabels: { 'app.kubernetes.io/instance': 'checkout' },
    });
    expect(
      attribute([release('checkout'), release('payments')], [labelled]).own,
    ).toEqual({ checkout: [], payments: ['checkout'] });
  });

  it('then by its instance label, whatever its name', () => {
    const labelled = workload('checkout-worker', {
      kubeLabels: { 'app.kubernetes.io/instance': 'checkout' },
    });
    const elsewhere = workload('kyverno-reporter', {
      kubeLabels: { 'app.kubernetes.io/instance': 'kyverno-policies' },
    });
    expect(
      attribute(
        [release('checkout'), release('checkout-worker')],
        [labelled, elsewhere],
      ),
    ).toEqual({
      own: { checkout: ['checkout-worker'], 'checkout-worker': [] },
      by: { checkout: 'instance', 'checkout-worker': undefined },
      unclaimed: ['kyverno-reporter'],
    });
  });

  it('without labels, to the longest release name it is named after', () => {
    const shop = [
      workload('checkout'),
      workload('checkout-worker'),
      workload('checkout-worker-metrics'),
      workload('checkout-cron'),
      workload('checkoutish'),
    ];
    expect(
      attribute([release('checkout'), release('checkout-worker')], shop),
    ).toEqual({
      own: {
        checkout: ['checkout', 'checkout-cron'],
        'checkout-worker': ['checkout-worker', 'checkout-worker-metrics'],
      },
      by: { checkout: 'name', 'checkout-worker': 'name' },
      unclaimed: ['checkoutish'],
    });
    // Without a checkout-worker release, checkout takes its workloads.
    expect(attribute([release('checkout')], shop).own).toEqual({
      checkout: [
        'checkout',
        'checkout-worker',
        'checkout-worker-metrics',
        'checkout-cron',
      ],
    });
  });

  it('gives a Deployment named after its chart to the release of another name that installs it', () => {
    // A HelmRelease with a target namespace and no release name: Flux
    // releases it as `<targetNamespace>-<name>`, and the chart names its
    // Deployment after `.Chart.Name`.
    const podinfo = release('shop-podinfo', { chartName: 'podinfo' });
    expect(
      attribute([podinfo, release('checkout')], [workload('podinfo')]),
    ).toEqual({
      own: { 'shop-podinfo': ['podinfo'], checkout: [] },
      by: { 'shop-podinfo': 'name', checkout: undefined },
      unclaimed: [],
    });
  });

  it('looks only at the releases installing into the workload’s cluster and namespace', () => {
    expect(
      attribute(
        [release('checkout', { workloadNamespace: 'other' })],
        [workload('checkout')],
      ).unclaimed,
    ).toEqual(['checkout']);
    expect(
      attribute(
        [release('checkout', { clusterName: 'other' })],
        [workload('checkout')],
      ).unclaimed,
    ).toEqual(['checkout']);
  });

  it('keeps each environment’s workloads to its own releases, where both have a cluster of the same name', () => {
    const ops = { clusterName: 'ops', workloadNamespace: 'kube-system' };
    const inMeadow = release('coredns', { ...ops });
    const inGlade = release('coredns', {
      ...ops,
      key: 'glade/helmrelease/org-shop/coredns',
      installationName: 'glade',
    });
    const at = (installationName: string) =>
      workload('coredns-workers', {
        installationName,
        clusterName: 'ops',
        namespace: 'kube-system',
      });
    const { byRelease, unclaimed } = attributeWorkloads(
      [inMeadow, inGlade],
      [at('meadow'), at('glade')],
    );
    expect(byRelease.get(inMeadow.key)?.map(w => w.installationName)).toEqual([
      'meadow',
    ]);
    expect(byRelease.get(inGlade.key)?.map(w => w.installationName)).toEqual([
      'glade',
    ]);
    expect(unclaimed).toEqual([]);
  });

  it('falls through to the name where its instance label names none of the releases', () => {
    const labelled = workload('checkout-cron', {
      kubeLabels: { 'app.kubernetes.io/instance': 'shop-checkout' },
    });
    expect(attribute([release('checkout')], [labelled])).toEqual({
      own: { checkout: ['checkout-cron'] },
      by: { checkout: 'name' },
      unclaimed: [],
    });
  });

  it('claims by an exact name only, without `byPrefix`, where some releases could not be read', () => {
    const { byRelease, unclaimed } = attributeWorkloads(
      [release('checkout', { chartName: 'checkout-chart' })],
      [
        workload('checkout'),
        workload('checkout-chart'),
        workload('checkout-worker'),
      ],
      { byPrefix: false },
    );
    expect(
      byRelease.get('meadow/helmrelease/org-shop/checkout')?.map(w => w.name),
    ).toEqual(['checkout', 'checkout-chart']);
    expect(unclaimed.map(w => w.name)).toEqual(['checkout-worker']);
  });

  it('knows an App’s release by the name app-operator gives it, not by `spec.name`', () => {
    // An App for workload cluster thyme-juniper, named after the cluster,
    // installing chart ingress-nginx: app-operator names its Chart, and so
    // the release, `ingress-internal`, and its chart names the Deployment
    // `<release>-ingress-nginx-controller`.
    const app = new App(
      {
        apiVersion: 'application.giantswarm.io/v1alpha1',
        kind: 'App',
        metadata: {
          name: 'thyme-juniper-ingress-internal',
          namespace: 'org-shop',
          labels: { 'giantswarm.io/cluster': 'thyme-juniper' },
        },
        spec: {
          name: 'ingress-nginx',
          namespace: 'ingress',
          catalog: 'giantswarm',
          version: '4.11.0',
          kubeConfig: { inCluster: false },
        },
      } as any,
      'meadow',
    );
    const ref = releaseRefOfResource(app, []);
    expect(ref).toMatchObject({
      releaseName: 'ingress-internal',
      chartName: 'ingress-nginx',
      clusterName: 'thyme-juniper',
      workloadNamespace: 'ingress',
    });
    const at = { namespace: 'ingress' };
    const { byRelease, unclaimed } = attributeWorkloads(
      [ref],
      [
        workload('ingress-internal-ingress-nginx-controller', {
          ...at,
          kubeLabels: { 'app.kubernetes.io/instance': 'ingress-internal' },
        }),
        workload('ingress-internal-ingress-nginx-defaultbackend', at),
      ],
    );
    expect(byRelease.get(ref.key)?.map(w => w.name)).toEqual([
      'ingress-internal-ingress-nginx-controller',
      'ingress-internal-ingress-nginx-defaultbackend',
    ]);
    expect(unclaimed).toEqual([]);
  });
});
