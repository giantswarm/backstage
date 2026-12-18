import type { MimirWorkload } from '../hooks/useMimirWorkloads';

/** The label Helm sets on what a release installs: the release's name. */
export const INSTANCE_LABEL = 'app.kubernetes.io/instance';

/** An App or a HelmRelease, as far as telling its workloads apart needs. */
export type ReleaseRef = {
  /** Its identity: `<installation>/<kind>/<namespace>/<name>`. */
  key: string;
  kind: string;
  name: string;
  namespace: string;
  /** The cluster it installs to, as Mimir names it. */
  clusterName: string | undefined;
  /** The namespace its workloads run in. */
  workloadNamespace: string;
  /** Its Helm release's name. */
  releaseName: string;
  /** Its chart's name, which a chart may name its workload after. */
  chartName?: string;
};

/** {@link ReleaseRef.key} of an App or a HelmRelease. */
export function releaseKey({
  installationName,
  kind,
  namespace,
  name,
}: {
  installationName: string;
  kind: string;
  namespace: string;
  name: string;
}): string {
  return `${installationName}/${kind.toLowerCase()}/${namespace}/${name}`;
}

/** How a workload was told to belong to its release. */
export type ClaimedBy = 'owner' | 'instance' | 'name';

export type WorkloadAttribution = {
  /** Each release's workloads, by {@link ReleaseRef.key}. */
  byRelease: Map<string, MimirWorkload[]>;
  /** How each release's workloads were told apart, at the weakest. */
  claimedBy: Map<string, ClaimedBy>;
  /** The workloads no release claims: apps of their own. */
  unclaimed: MimirWorkload[];
};

const where = (clusterName: string | undefined, namespace: string) =>
  `${clusterName}/${namespace}`;

/**
 * The names a release claims a workload by, without labels: its release's
 * name, as `<release>` or `<release>-…`, and its chart's, exactly, as
 * charts that name their workload after `.Chart.Name` do. The length of the
 * name it matched, or 0.
 */
function nameMatch(workload: string, release: ReleaseRef): number {
  let best = 0;
  const { releaseName, chartName } = release;
  if (
    releaseName &&
    (workload === releaseName || workload.startsWith(`${releaseName}-`))
  ) {
    best = releaseName.length;
  }
  if (chartName && workload === chartName) {
    best = Math.max(best, chartName.length);
  }
  return best;
}

/**
 * Which App or HelmRelease installed which workload, the one rule the Apps
 * list and an app's page share, among the releases that install into the
 * workload's cluster and namespace:
 *
 * 1. The owner relation: the HelmRelease helm-controller's labels name
 *    (`helm.toolkit.fluxcd.io/name` and `/namespace`, read into
 *    `fluxOwner`), where kube-state-metrics reports them.
 * 2. The instance label Helm sets, `app.kubernetes.io/instance`: the
 *    release of that name. A workload labelled for a release none of them
 *    is stays unclaimed.
 * 3. Without either label (kube-state-metrics reports none by default,
 *    without `--metric-labels-allowlist`), its name: `<release>`,
 *    `<release>-…` or exactly the chart's name. The longest name it
 *    matches claims it, so release `checkout` does not take the Deployment
 *    of a release `checkout-worker`.
 *
 * A workload is claimed by one release at most, or none.
 */
export function attributeWorkloads(
  releases: readonly ReleaseRef[],
  workloads: readonly MimirWorkload[],
): WorkloadAttribution {
  const releasesWhere = new Map<string, ReleaseRef[]>();
  for (const release of releases) {
    const at = where(release.clusterName, release.workloadNamespace);
    releasesWhere.set(at, [...(releasesWhere.get(at) ?? []), release]);
  }
  const byRelease = new Map<string, MimirWorkload[]>();
  const claimedBy = new Map<string, ClaimedBy>();
  const unclaimed: MimirWorkload[] = [];
  const claim = (
    release: ReleaseRef,
    workload: MimirWorkload,
    by: ClaimedBy,
  ) => {
    byRelease.set(release.key, [
      ...(byRelease.get(release.key) ?? []),
      workload,
    ]);
    // The weakest way any of its workloads was told.
    const before = claimedBy.get(release.key);
    if (!before || by === 'name' || (by === 'instance' && before === 'owner')) {
      claimedBy.set(release.key, by);
    }
  };
  for (const workload of workloads) {
    const candidates =
      releasesWhere.get(where(workload.clusterName, workload.namespace)) ?? [];
    const labels = workload.kubeLabels;
    const { fluxOwner } = workload;
    if (fluxOwner) {
      const owner = candidates.find(
        release =>
          release.kind.toLowerCase() === 'helmrelease' &&
          release.name === fluxOwner.name &&
          release.namespace === (fluxOwner.namespace ?? release.namespace),
      );
      if (owner) {
        claim(owner, workload, 'owner');
        continue;
      }
    }
    const instance = labels[INSTANCE_LABEL];
    if (instance) {
      const release = candidates.find(r => r.releaseName === instance);
      if (release) {
        claim(release, workload, 'instance');
      } else {
        unclaimed.push(workload);
      }
      continue;
    }
    let best: ReleaseRef | undefined;
    let bestLength = 0;
    for (const release of candidates) {
      const length = nameMatch(workload.name, release);
      if (length > bestLength) {
        best = release;
        bestLength = length;
      }
    }
    if (best) {
      claim(best, workload, 'name');
    } else {
      unclaimed.push(workload);
    }
  }
  return { byRelease, claimedBy, unclaimed };
}
