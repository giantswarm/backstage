import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import {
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
    expect(releaseWorkloadsOf([ours, theirs], where)).toEqual([ours]);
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
      releaseWorkloadsOf(named, where).map(w => `${w.name}/${w.namespace}`),
    ).toEqual(['kyverno/shop', 'kyverno-cleanup/shop']);
  });
});
