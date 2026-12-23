import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import {
  podNamePattern,
  podOwnersQuery,
  podSelectionOf,
  promqlRegexName,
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

describe('podNamePattern, without owner series', () => {
  it('takes a Deployment’s own pods, not a sibling’s named after it', () => {
    const pattern = anchored(
      podNamePattern({ kind: 'deployment', name: 'checkout' }),
    );
    expect(pattern.test('checkout-7d9f8c6b5-x7k2p')).toBe(true);
    expect(pattern.test('checkout-worker-7d9f8c6b5-x7k2p')).toBe(false);
    expect(pattern.test('checkout-worker-x7k2p')).toBe(false);
  });

  it('takes a StatefulSet’s pods by ordinal and a DaemonSet’s by suffix', () => {
    const statefulSet = anchored(
      podNamePattern({ kind: 'statefulset', name: 'redis' }),
    );
    expect(statefulSet.test('redis-0')).toBe(true);
    expect(statefulSet.test('redis-replicas-0')).toBe(false);
    const daemonSet = anchored(
      podNamePattern({ kind: 'daemonset', name: 'agent' }),
    );
    expect(daemonSet.test('agent-q9m4d')).toBe(true);
    expect(daemonSet.test('agent-exporter-q9m4d')).toBe(false);
  });

  it('escapes dots', () => {
    expect(promqlRegexName('a.b')).toBe('a\\\\.b');
    expect(
      anchored(podNamePattern({ kind: 'daemonset', name: 'a.b' })).test(
        'aXb-bcdfg',
      ),
    ).toBe(false);
  });
});

describe('podNamePattern of long names', () => {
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

describe('podSelectionOf', () => {
  const where = { clusterName: 'thyme-juniper', namespace: 'shop' };

  it('is undefined without workloads', () => {
    expect(podSelectionOf([], { ...where, owners: [] })).toBeUndefined();
  });

  it('joins on the pods’ owners where kube_pod_owner reports them', () => {
    const selection = podSelectionOf(
      [workload('checkout'), workload('redis', { kind: 'statefulset' })],
      {
        ...where,
        owners: [
          { ownerKind: 'ReplicaSet', ownerName: 'checkout-7d9f8c6b5' },
          { ownerKind: 'ReplicaSet', ownerName: 'checkout-worker-5c4b6d7f9' },
          { ownerKind: 'StatefulSet', ownerName: 'redis' },
        ],
      },
    );
    expect(selection).toEqual({
      owned:
        'max by (namespace, pod) (kube_pod_owner{cluster_id="thyme-juniper",namespace="shop",owner_kind="ReplicaSet",owner_name=~"checkout-[bcdfghjklmnpqrstvwxz2456789]{1,10}"} or kube_pod_owner{cluster_id="thyme-juniper",namespace="shop",owner_kind="StatefulSet",owner_name=~"redis"})',
    });
    // A sibling's ReplicaSet is not the Deployment's.
    const replicaSets = anchored(
      'checkout-[bcdfghjklmnpqrstvwxz2456789]{1,10}',
    );
    expect(replicaSets.test('checkout-7d9f8c6b5')).toBe(true);
    expect(replicaSets.test('checkout-worker-5c4b6d7f9')).toBe(false);
  });

  it('asks about a DaemonSet of 300 pods in a query that does not name them', () => {
    const pods = Array.from(
      { length: 300 },
      (_, i) => `node-exporter-${String(i).padStart(5, 'b')}`,
    );
    const selection = podSelectionOf(
      [workload('node-exporter', { kind: 'daemonset' })],
      {
        ...where,
        // kube_pod_owner counted by owner: one sample for its 300 pods.
        owners: [{ ownerKind: 'DaemonSet', ownerName: 'node-exporter' }],
      },
    )!;
    expect(selection.named).toBeUndefined();
    expect(selection.owned).not.toContain(pods[0]);
    expect(selection.owned!.length).toBeLessThan(200);
    expect(podOwnersQuery('thyme-juniper', 'shop')).toBe(
      'count by (owner_kind, owner_name) (kube_pod_owner{cluster_id="thyme-juniper",namespace="shop",owner_kind=~"ReplicaSet|StatefulSet|DaemonSet"})',
    );
  });

  it('falls back to the names where kube_pod_owner says nothing of a workload, as where only kube_replicaset_owner is collected', () => {
    // No pod owners at all: kube_pod_owner is not collected or dropped,
    // whatever kube_replicaset_owner says of the Deployment's ReplicaSets.
    expect(
      podSelectionOf([workload('checkout')], { ...where, owners: [] }),
    ).toEqual({
      named: podNamePattern({ kind: 'deployment', name: 'checkout' }),
    });
    // Owners that could not be read.
    expect(
      podSelectionOf([workload('checkout')], { ...where, owners: undefined }),
    ).toEqual({
      named: podNamePattern({ kind: 'deployment', name: 'checkout' }),
    });
    // One workload with owners, one without: both, either side of `or`.
    const both = podSelectionOf(
      [workload('checkout'), workload('orders', { kind: 'daemonset' })],
      {
        ...where,
        owners: [{ ownerKind: 'ReplicaSet', ownerName: 'checkout-7d9f8c6b5' }],
      },
    )!;
    expect(both.owned).toContain('owner_name=~"checkout-');
    expect(both.named).toBe(
      podNamePattern({ kind: 'daemonset', name: 'orders' }),
    );
  });
});
