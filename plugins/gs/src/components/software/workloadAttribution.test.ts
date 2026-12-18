import type { MimirWorkload } from '../hooks/useMimirWorkloads';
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
      fluxOwner: { name: 'payments', namespace: 'org-shop' },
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
});
