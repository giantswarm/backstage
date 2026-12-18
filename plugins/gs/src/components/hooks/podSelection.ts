/**
 * Which pods a query asks about, in PromQL, without naming the pods, so the
 * query does not grow with their number:
 *
 * - `owned`, a vector with one sample per `(namespace, pod)` the owner
 *   series name (`kube_pod_owner`), which the query joins on;
 * - `named`, a regex of pod names, for workloads without owner series.
 *
 * Both may be given; the query then asks about the pods of either.
 */
export type PodSelection = { owned?: string; named?: string };

/**
 * An expression over pod series, limited to the selected pods: `select`
 * builds it with any matchers to add (`,pod=~"…"`) after its own. Each part
 * is parenthesised, so a comparison in `select` (`… == 1`) binds first.
 */
export function selectPods(
  selection: PodSelection,
  select: (extraMatchers: string) => string,
): string {
  const parts: string[] = [];
  if (selection.named) {
    parts.push(`(${select(`,pod=~"${selection.named}"`)})`);
  }
  if (selection.owned) {
    parts.push(
      `((${select('')}) * on (namespace, pod) group_left () ${selection.owned})`,
    );
  }
  return parts.length === 1 ? parts[0] : `(${parts.join(' or ')})`;
}

/** The pods a legacy page asks about: any named `<name>-…`. */
export function podsNamedAfter(name: string): PodSelection {
  return { named: `${name}-.*` };
}
