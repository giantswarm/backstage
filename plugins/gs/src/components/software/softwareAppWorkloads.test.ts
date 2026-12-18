import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import {
  podNamePattern,
  podPatternOf,
  promqlRegexName,
  releaseWorkloadsOf,
} from './softwareAppWorkloads';

const anchored = (pattern: string) =>
  // As PromQL reads it: the string's escapes undone, the regex anchored.
  new RegExp(`^(?:${pattern.replace(/\\\\/g, '\\')})$`);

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

describe('podPatternOf', () => {
  it('takes a Deployment’s own pods, not a sibling’s named after it', () => {
    const pattern = anchored(podPatternOf([workload('checkout')])!);
    expect(pattern.test('checkout-7d9f8c6b5-x7k2p')).toBe(true);
    expect(pattern.test('checkout-worker-7d9f8c6b5-x7k2p')).toBe(false);
    expect(pattern.test('checkout-worker-x7k2p')).toBe(false);
  });

  it('takes a StatefulSet’s pods by ordinal and a DaemonSet’s by suffix', () => {
    const statefulSet = anchored(
      podPatternOf([workload('redis', { kind: 'statefulset' })])!,
    );
    expect(statefulSet.test('redis-0')).toBe(true);
    expect(statefulSet.test('redis-replicas-0')).toBe(false);
    const daemonSet = anchored(
      podPatternOf([workload('agent', { kind: 'daemonset' })])!,
    );
    expect(daemonSet.test('agent-q9m4d')).toBe(true);
    expect(daemonSet.test('agent-exporter-q9m4d')).toBe(false);
  });

  it('is undefined without workloads, and escapes dots', () => {
    expect(podPatternOf([])).toBeUndefined();
    expect(promqlRegexName('a.b')).toBe('a\\\\.b');
    expect(anchored(podPatternOf([workload('a.b')])!).test('aXb-1-abcde')).toBe(
      false,
    );
  });
});

describe('releaseWorkloadsOf', () => {
  const where = {
    clusterName: 'thyme-juniper',
    namespace: 'shop',
    releaseName: 'kyverno',
  };

  it('takes the workloads labelled with the release as their instance', () => {
    const ours = workload('kyverno-admission-controller', {
      kubeLabels: { 'app.kubernetes.io/instance': 'kyverno' },
    });
    const theirs = workload('kyverno-policies-reporter', {
      kubeLabels: { 'app.kubernetes.io/instance': 'kyverno-policies' },
    });
    expect(releaseWorkloadsOf([ours, theirs], where)).toEqual({
      workloads: [ours],
      byName: false,
    });
  });

  it('falls back to the release’s name without that label', () => {
    const named = [
      workload('kyverno'),
      workload('kyverno-cleanup'),
      workload('kyvernoish'),
      workload('kyverno', { namespace: 'other' }),
      workload('kyverno', { clusterName: 'other' }),
    ];
    expect(
      releaseWorkloadsOf(named, where).workloads.map(
        w => `${w.name}/${w.namespace}`,
      ),
    ).toEqual(['kyverno/shop', 'kyverno-cleanup/shop']);
    expect(releaseWorkloadsOf(named, where).byName).toBe(true);
  });

  it('leaves a workload to another release with a longer name it is named after', () => {
    const shop = [
      workload('checkout'),
      workload('checkout-worker'),
      workload('checkout-worker-metrics'),
      workload('checkout-cron'),
    ];
    const names = (releaseName: string, otherReleaseNames: string[]) =>
      releaseWorkloadsOf(shop, {
        ...where,
        releaseName,
        otherReleaseNames,
      }).workloads.map(w => w.name);
    expect(names('checkout', ['checkout-worker'])).toEqual([
      'checkout',
      'checkout-cron',
    ]);
    expect(names('checkout-worker', ['checkout'])).toEqual([
      'checkout-worker',
      'checkout-worker-metrics',
    ]);
    // Without a checkout-worker release, checkout takes it.
    expect(names('checkout', [])).toEqual([
      'checkout',
      'checkout-worker',
      'checkout-worker-metrics',
      'checkout-cron',
    ]);
  });

  it('keeps to the instance label where a workload has one, whatever its name', () => {
    const labelled = workload('checkout-worker', {
      kubeLabels: { 'app.kubernetes.io/instance': 'checkout' },
    });
    expect(
      releaseWorkloadsOf([labelled], {
        ...where,
        releaseName: 'checkout',
        otherReleaseNames: ['checkout-worker'],
      }),
    ).toEqual({ workloads: [labelled], byName: false });
  });
});

describe('podNamePattern', () => {
  // The pod names Kubernetes generates: `generateName` cut to 58
  // characters, then 5 random ones.
  const generated = (base: string, random = 'x7k2p') =>
    `${base.slice(0, 58)}${random}`;
  const name = (length: number) =>
    `svc-${'a'.repeat(length - 8)}-api`.slice(0, length);

  it.each([20, 46, 47, 48, 50, 55, 56, 57, 58, 63])(
    'takes the pods of a Deployment named with %i characters, and no sibling’s',
    length => {
      const deployment = name(length);
      const pattern = anchored(
        podNamePattern({ kind: 'deployment', name: deployment }),
      );
      for (const hash of ['7d9f8c6b5', '5c4b6d7f9b', '6']) {
        expect(pattern.test(generated(`${deployment}-${hash}-`))).toBe(true);
      }
      // A sibling's pods differ until so little of the hash is left that
      // the names cannot tell them apart; there the owner series do.
      expect(pattern.test(generated(`${deployment}-worker-7d9f8c6b5-`))).toBe(
        length >= 56,
      );
    },
  );

  it.each([20, 56, 57, 58, 63])(
    'takes the pods of a DaemonSet named with %i characters',
    length => {
      const daemonSet = name(length);
      const pattern = anchored(
        podNamePattern({ kind: 'daemonset', name: daemonSet }),
      );
      expect(pattern.test(generated(`${daemonSet}-`))).toBe(true);
      expect(pattern.test(generated(`${daemonSet}-exporter-`))).toBe(
        length >= 57,
      );
    },
  );
});

describe('podPatternOf with owner series', () => {
  const owners = {
    replicaSets: [
      {
        replicaSet: 'checkout-7d9f8c6b5',
        ownerKind: 'Deployment',
        ownerName: 'checkout',
      },
      {
        replicaSet: 'checkout-worker-5c4b6d7f9',
        ownerKind: 'Deployment',
        ownerName: 'checkout-worker',
      },
    ],
    pods: [
      {
        pod: 'checkout-7d9f8c6b5-x7k2p',
        ownerKind: 'ReplicaSet',
        ownerName: 'checkout-7d9f8c6b5',
      },
      {
        pod: 'checkout-worker-5c4b6d7f9-q9m4d',
        ownerKind: 'ReplicaSet',
        ownerName: 'checkout-worker-5c4b6d7f9',
      },
      { pod: 'redis-0', ownerKind: 'StatefulSet', ownerName: 'redis' },
    ],
  };

  it('takes the pods their owners name, exactly', () => {
    expect(podPatternOf([workload('checkout')], owners)).toBe(
      'checkout-7d9f8c6b5-x7k2p',
    );
    expect(
      podPatternOf([workload('redis', { kind: 'statefulset' })], owners),
    ).toBe('redis-0');
  });

  it('falls back to the name pattern where a workload has no owner series', () => {
    expect(podPatternOf([workload('orders')], owners)).toBe(
      podNamePattern({ kind: 'deployment', name: 'orders' }),
    );
  });

  it('asks about no pod for a Deployment whose ReplicaSets have none', () => {
    expect(
      podPatternOf([workload('checkout')], { ...owners, pods: [] }),
    ).toBeUndefined();
  });
});
