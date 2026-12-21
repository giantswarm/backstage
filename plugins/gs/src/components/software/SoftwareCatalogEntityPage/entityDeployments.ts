import type { Entity } from '@backstage/catalog-model';
import type { DeploymentData } from '../../deployments/DeploymentsDataProvider';
import {
  getHelmChartsFromEntity,
  isEntityHelmChartTagged,
} from '../../utils/entity';

/**
 * Whether the entity's page has a Deployments tab: the classic page's
 * filter, an entity tagged `helmchart`.
 */
export function hasDeploymentsTab(entity: Entity): boolean {
  return isEntityHelmChartTagged(entity);
}

/**
 * The names of the charts the entity names in `giantswarm.io/helmcharts`,
 * each once, in the annotation's order. A chart is matched by its name
 * alone, as the classic Deployments tab and the Component column match it:
 * an App names no registry.
 */
export function entityChartNames(entity: Entity): string[] {
  const names = getHelmChartsFromEntity(entity)
    .map(chart => chart.name?.trim())
    .filter((name): name is string => Boolean(name));
  return [...new Set(names)];
}

/** The kinds of a row read from a release, whose chart its resource names. */
const RELEASE_KINDS: ReadonlySet<string> = new Set(['app', 'helmrelease']);

/**
 * Whether a row of the Apps list deploys one of the charts: an App or a
 * HelmRelease by its chart's name; a workload only Mimir reports, which
 * has no chart, by its name or its `app.kubernetes.io/name` label, the rule
 * that gives it its Component. An App or a HelmRelease whose chart could
 * not be read (its OCIRepository was not) matches none.
 */
export function deploysChart(
  row: DeploymentData,
  names: ReadonlySet<string>,
): boolean {
  if (row.chartName) {
    return names.has(row.chartName);
  }
  if (RELEASE_KINDS.has(row.kind)) {
    return false;
  }
  const label = row.kubeLabels?.['app.kubernetes.io/name'];
  return names.has(row.name) || (label !== undefined && names.has(label));
}

/** The rows that deploy one of the charts, in their order. */
export function entityDeploymentRows<T extends DeploymentData>(
  rows: readonly T[],
  names: readonly string[],
): T[] {
  const wanted = new Set(names);
  return rows.filter(row => deploysChart(row, wanted));
}

/** "the chart loki", "one of the charts loki, grafana-agent or redis". */
export function chartsPhrase(names: readonly string[]): string {
  if (names.length === 1) {
    return `the chart ${names[0]}`;
  }
  const head = names.slice(0, -1).join(', ');
  return `one of the charts ${head} or ${names[names.length - 1]}`;
}
