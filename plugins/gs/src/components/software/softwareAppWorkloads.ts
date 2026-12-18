import type { MimirWorkload } from '../hooks/useMimirWorkloads';

/** The label Helm sets on what a release installs: the release's name. */
const INSTANCE_LABEL = 'app.kubernetes.io/instance';

/** A workload by its kind and name, as Mimir names them. */
export type WorkloadRef = Pick<MimirWorkload, 'kind' | 'name'>;

/**
 * A Kubernetes name as a part of a PromQL regex, in a double-quoted PromQL
 * string: a dot is escaped for the regex, and its backslash for the string.
 * A name has no other character a regex reads.
 */
export function promqlRegexName(name: string): string {
  return name.replace(/\./g, '\\\\.');
}

/**
 * The characters Kubernetes draws a generated name's suffix and a pod
 * template's hash from (`k8s.io/apimachinery`'s `rand.SafeEncodeString`):
 * no vowels, no 0, 1 or 3, so a word does not pass for one.
 */
const SAFE = '[bcdfghjklmnpqrstvwxz2456789]';

/**
 * The names of a workload's pods, as its controller names them:
 * `<name>-<template hash>-<5 characters>` for a Deployment's (through its
 * ReplicaSet), `<name>-<ordinal>` for a StatefulSet's, `<name>-<5
 * characters>` for a DaemonSet's. Exact, so `checkout` does not take the
 * pods of `checkout-worker`.
 */
function podNamePattern({ kind, name }: WorkloadRef): string {
  const own = promqlRegexName(name);
  switch (kind) {
    case 'deployment':
      return `${own}-${SAFE}{1,10}-${SAFE}{5}`;
    case 'statefulset':
      return `${own}-[0-9]+`;
    default:
      return `${own}-${SAFE}{5}`;
  }
}

/**
 * A PromQL regex for the pods of these workloads, or undefined for none, in
 * which case there are no pods to ask about.
 */
export function podPatternOf(
  workloads: readonly WorkloadRef[],
): string | undefined {
  if (workloads.length === 0) {
    return undefined;
  }
  return [...new Set(workloads.map(podNamePattern))].sort().join('|');
}

/**
 * The workloads a Helm release installed, among those Mimir reports on its
 * cluster: in the release's namespace, labelled with the release as their
 * instance where kube-state-metrics reports that label, else named after
 * the release (`<release>` or `<release>-…`).
 */
export function releaseWorkloadsOf(
  workloads: readonly MimirWorkload[],
  {
    clusterName,
    namespace,
    releaseName,
  }: { clusterName: string; namespace: string; releaseName: string },
): MimirWorkload[] {
  return workloads.filter(workload => {
    if (
      workload.clusterName !== clusterName ||
      workload.namespace !== namespace
    ) {
      return false;
    }
    const instance = workload.kubeLabels[INSTANCE_LABEL];
    if (instance) {
      return instance === releaseName;
    }
    return (
      workload.name === releaseName ||
      workload.name.startsWith(`${releaseName}-`)
    );
  });
}
