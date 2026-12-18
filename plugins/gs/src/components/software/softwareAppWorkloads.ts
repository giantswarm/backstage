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

/**
 * Which pod or ReplicaSet owns which, as kube-state-metrics reports it
 * (`kube_pod_owner`, `kube_replicaset_owner`), in one namespace.
 */
export type WorkloadOwners = {
  pods: { pod: string; ownerKind: string; ownerName: string }[];
  replicaSets: { replicaSet: string; ownerKind: string; ownerName: string }[];
};

const OWNER_KINDS: Record<string, string> = {
  statefulset: 'StatefulSet',
  daemonset: 'DaemonSet',
};

/**
 * The names of a workload's pods by its owner relation: a Deployment's
 * through the ReplicaSets it owns, a StatefulSet's or a DaemonSet's
 * directly. Undefined where the series do not say: no ReplicaSet owned by
 * the Deployment, no pod owned by the StatefulSet or the DaemonSet.
 */
function ownedPods(
  { kind, name }: WorkloadRef,
  owners: WorkloadOwners,
): string[] | undefined {
  if (kind === 'deployment') {
    const replicaSets = new Set(
      owners.replicaSets
        .filter(rs => rs.ownerKind === 'Deployment' && rs.ownerName === name)
        .map(rs => rs.replicaSet),
    );
    if (replicaSets.size === 0) {
      return undefined;
    }
    return owners.pods
      .filter(
        pod => pod.ownerKind === 'ReplicaSet' && replicaSets.has(pod.ownerName),
      )
      .map(pod => pod.pod);
  }
  const pods = owners.pods
    .filter(
      pod => pod.ownerKind === OWNER_KINDS[kind] && pod.ownerName === name,
    )
    .map(pod => pod.pod);
  return pods.length > 0 ? pods : undefined;
}

/**
 * A PromQL regex for the pods of these workloads, or undefined where there
 * are none to ask about: the pods their owner series name, else those
 * their names say ({@link podNamePattern}).
 */
export function podPatternOf(
  workloads: readonly WorkloadRef[],
  owners?: WorkloadOwners,
): string | undefined {
  const alternatives = new Set<string>();
  for (const workload of workloads) {
    const pods = owners ? ownedPods(workload, owners) : undefined;
    if (pods) {
      pods.forEach(pod => alternatives.add(promqlRegexName(pod)));
    } else {
      alternatives.add(podNamePattern(workload));
    }
  }
  if (alternatives.size === 0) {
    return undefined;
  }
  return [...alternatives].sort().join('|');
}

/** A workload a release claims by its name: `<release>` or `<release>-…`. */
function namedAfter(workloadName: string, releaseName: string): boolean {
  return (
    workloadName === releaseName || workloadName.startsWith(`${releaseName}-`)
  );
}

/** The workloads a release installed, and how they were told apart. */
export type ReleaseWorkloads = {
  workloads: MimirWorkload[];
  /**
   * Whether a workload in the release's namespace has no instance label,
   * so its release was told by its name ({@link releaseWorkloadsOf}).
   */
  byName: boolean;
};

/**
 * The workloads a Helm release installed, among those Mimir reports on its
 * cluster, in the release's namespace: those labelled with the release as
 * their instance. Where kube-state-metrics does not report that label (it
 * reports none by default, without `--metric-labels-allowlist`), a
 * workload named after the release (`<release>` or `<release>-…`), unless
 * another release in that cluster and namespace claims it by a longer
 * name: `checkout` does not take `checkout-worker` where a
 * `checkout-worker` release exists.
 */
export function releaseWorkloadsOf(
  workloads: readonly MimirWorkload[],
  {
    clusterName,
    namespace,
    releaseName,
    otherReleaseNames = [],
  }: {
    clusterName: string;
    namespace: string;
    releaseName: string;
    /** The other Apps' and HelmReleases' releases in that cluster and namespace. */
    otherReleaseNames?: readonly string[];
  },
): ReleaseWorkloads {
  let byName = false;
  const own = workloads.filter(workload => {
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
    byName = true;
    if (!namedAfter(workload.name, releaseName)) {
      return false;
    }
    // The longest release name it is named after claims it.
    return !otherReleaseNames.some(
      other =>
        other.length >= releaseName.length &&
        other !== releaseName &&
        namedAfter(workload.name, other),
    );
  });
  return { workloads: own, byName };
}
