import { KubeNamespaceCreated } from '../mimirMetrics';
import { fixtureClusterNamespaceOf } from './clusterBuilders';
import type { FixtureDataSet } from './dataSet';
import type { FixtureCounterSeries } from './gatewayUsage';
import { FIXTURE_PLATFORM_NAMESPACE } from './modelBuilders';

/**
 * kube-state-metrics' `kube_namespace_created` of one installation, as Mimir
 * holds it: one series for each namespace the cluster has now (the
 * platform's, each organization's two, every namespace an agent, a model or
 * a cluster of the data set is in), at its creation time. A removed
 * organization's namespace ({@link FixtureDataSet.removedNamespaces}) has
 * none: the cluster no longer has it.
 */
export function namespaceSeriesOf(
  data: FixtureDataSet,
  installation: string,
): FixtureCounterSeries[] {
  const namespaces = new Set<string>([FIXTURE_PLATFORM_NAMESPACE]);
  const mine = <T extends { installation: string }>(items: readonly T[]) =>
    items.filter(item => item.installation === installation);
  for (const organization of mine(data.organizations)) {
    if (organization.namespace) {
      namespaces.add(organization.namespace);
    }
  }
  for (const { namespace } of [...mine(data.agents), ...mine(data.models)]) {
    namespaces.add(namespace);
  }
  for (const cluster of mine(data.clusters)) {
    namespaces.add(fixtureClusterNamespaceOf(cluster));
  }
  for (const removed of mine(data.removedNamespaces)) {
    namespaces.delete(removed.namespace);
  }
  // Created before the gateway's history starts, and there since.
  const created = Math.floor(data.now / 1000) - 400 * 86400;
  const since = (created + 1) * 1000;
  return [...namespaces].map(namespace => ({
    labels: { __name__: KubeNamespaceCreated.name, namespace },
    points: [
      [since, created],
      [data.now, created],
    ],
  }));
}

const built = new WeakMap<
  FixtureDataSet,
  Map<string, FixtureCounterSeries[]>
>();

/** {@link namespaceSeriesOf}, built once per data set and installation. */
export function namespaceSeries(
  data: FixtureDataSet,
  installation: string,
): FixtureCounterSeries[] {
  let byInstallation = built.get(data);
  if (!byInstallation) {
    byInstallation = new Map();
    built.set(data, byInstallation);
  }
  let series = byInstallation.get(installation);
  if (!series) {
    series = namespaceSeriesOf(data, installation);
    byInstallation.set(installation, series);
  }
  return series;
}
