import { KubePodOwner } from '@giantswarm/backstage-plugin-gs-common';
import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import type { PodSelection } from '../hooks/podSelection';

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
 * Kubernetes' limits for a generated name (`k8s.io/apiserver`'s
 * `SimpleNameGenerator`): the base (`generateName`) is cut to
 * `MaxGeneratedNameLength`, 63 less the 5 random characters it adds.
 */
const MAX_GENERATED_NAME_LENGTH = 58;
const RANDOM_LENGTH = 5;
/** The longest pod template hash (`rand.SafeEncodeString` of a 32-bit FNV hash). */
const MAX_HASH_LENGTH = 10;

/**
 * Where its owner series are missing, the names of a workload's pods, as
 * its controller names them; exact, so `checkout` does not take the pods
 * of `checkout-worker`:
 *
 * - A Deployment's through its ReplicaSet: `generateName` is
 *   `<name>-<template hash>-`, cut to 58 characters, then 5 random ones.
 *   From a name of 47 characters the hash, and the `-` after it, may be
 *   cut short; from 57 the hash is gone, from 58 the name itself is cut.
 * - A DaemonSet's: `<name>-`, cut the same way, then 5 random ones.
 * - A StatefulSet's: `<name>-<ordinal>`, not generated.
 */
export function podNamePattern({ kind, name }: WorkloadRef): string {
  const random = `${SAFE}{${RANDOM_LENGTH}}`;
  if (kind === 'statefulset') {
    return `${promqlRegexName(name)}-[0-9]+`;
  }
  // The base is cut within the name: no `-` of its own is left.
  if (name.length >= MAX_GENERATED_NAME_LENGTH) {
    return `${promqlRegexName(name.slice(0, MAX_GENERATED_NAME_LENGTH))}${random}`;
  }
  const own = promqlRegexName(name);
  if (kind !== 'deployment') {
    return `${own}-${random}`;
  }
  // What is left of the 58 characters after `<name>-`, for the hash and
  // the `-` after it.
  const room = MAX_GENERATED_NAME_LENGTH - name.length - 1;
  if (room > MAX_HASH_LENGTH) {
    return `${own}-${SAFE}{1,${MAX_HASH_LENGTH}}-${random}`;
  }
  // The whole hash and its `-` where they fit, else the hash cut to the
  // room left, without the `-`.
  const alternatives = [`${SAFE}{${room}}`];
  if (room > 1) {
    alternatives.unshift(`${SAFE}{1,${room - 1}}-`);
  }
  return `${own}-(?:${alternatives.join('|')})${random}`;
}

/** A pod owner kube-state-metrics reports (`kube_pod_owner`), with its pods. */
export type PodOwner = { ownerKind: string; ownerName: string };

const OWNER_KINDS: Record<string, string> = {
  deployment: 'ReplicaSet',
  statefulset: 'StatefulSet',
  daemonset: 'DaemonSet',
};

/**
 * The name of the owner of a workload's pods, as a regex: a StatefulSet or
 * a DaemonSet owns its pods, a Deployment's ReplicaSets do, each named
 * `<deployment>-<pod template hash>` (the deployment controller's name,
 * never cut), the hash in the safe alphabet and without a `-`, so a
 * sibling's ReplicaSets (`checkout-worker-…`) do not match.
 */
function ownerNamePattern({ kind, name }: WorkloadRef): string {
  const own = promqlRegexName(name);
  return kind === 'deployment' ? `${own}-${SAFE}{1,${MAX_HASH_LENGTH}}` : own;
}

/** Whether the owners reported own pods of the workload. */
function hasOwnedPods(workload: WorkloadRef, owners: readonly PodOwner[]) {
  const ownerKind = OWNER_KINDS[workload.kind];
  // As PromQL reads the pattern: the string's escapes undone, anchored.
  const pattern = new RegExp(
    `^(?:${ownerNamePattern(workload).replace(/\\\\/g, '\\')})$`,
  );
  return owners.some(
    owner => owner.ownerKind === ownerKind && pattern.test(owner.ownerName),
  );
}

/**
 * The pods of these workloads for a query ({@link PodSelection}), or
 * undefined for no workloads. A workload whose pods' owners
 * kube-state-metrics reports (`kube_pod_owner`) has its pods selected by
 * that relation, a join in the query; one without, as where
 * `kube_pod_owner` is not collected or dropped, by their names
 * ({@link podNamePattern}). The query grows with the workloads, not their
 * pods.
 */
export function podSelectionOf(
  workloads: readonly WorkloadRef[],
  {
    clusterName,
    namespace,
    owners,
  }: {
    clusterName: string;
    namespace: string;
    /** The pod owners in that namespace; undefined where they could not be read. */
    owners: readonly PodOwner[] | undefined;
  },
): PodSelection | undefined {
  if (workloads.length === 0) {
    return undefined;
  }
  const byOwner = new Map<string, Set<string>>();
  const named = new Set<string>();
  for (const workload of workloads) {
    if (owners && hasOwnedPods(workload, owners)) {
      const ownerKind = OWNER_KINDS[workload.kind];
      byOwner.set(
        ownerKind,
        (byOwner.get(ownerKind) ?? new Set()).add(ownerNamePattern(workload)),
      );
    } else {
      named.add(podNamePattern(workload));
    }
  }
  const scope = `cluster_id="${clusterName}",namespace="${namespace}"`;
  const ownedBy = [...byOwner.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([ownerKind, names]) =>
        `${KubePodOwner.name}{${scope},owner_kind="${ownerKind}",owner_name=~"${[...names].sort().join('|')}"}`,
    );
  return {
    ...(ownedBy.length > 0 && {
      owned: `max by (namespace, pod) (${ownedBy.join(' or ')})`,
    }),
    ...(named.size > 0 && { named: [...named].sort().join('|') }),
  };
}

/**
 * The query for the pod owners of a namespace, one sample per owner: as
 * many as it has ReplicaSets, StatefulSets and DaemonSets, not pods.
 */
export function podOwnersQuery(clusterName: string, namespace: string) {
  return `count by (owner_kind, owner_name) (${KubePodOwner.name}{cluster_id="${clusterName}",namespace="${namespace}",owner_kind=~"ReplicaSet|StatefulSet|DaemonSet"})`;
}
