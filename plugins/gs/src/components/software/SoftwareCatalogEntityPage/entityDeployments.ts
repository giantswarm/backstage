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
 * The chart of the names a row of the Apps list deploys, if any: an App or
 * a HelmRelease by its chart's name; a workload only Mimir reports, which
 * has no chart, by its name or its `app.kubernetes.io/name` label, the rule
 * that gives it its Component. An App or a HelmRelease whose chart could
 * not be read (its OCIRepository was not) matches none.
 */
export function matchedChart(
  row: DeploymentData,
  names: ReadonlySet<string>,
): string | undefined {
  if (row.chartName) {
    return names.has(row.chartName) ? row.chartName : undefined;
  }
  if (RELEASE_KINDS.has(row.kind)) {
    return undefined;
  }
  if (names.has(row.name)) {
    return row.name;
  }
  const label = row.kubeLabels?.['app.kubernetes.io/name'];
  return label !== undefined && names.has(label) ? label : undefined;
}

/** Whether a row of the Apps list deploys one of the charts. */
export function deploysChart(
  row: DeploymentData,
  names: ReadonlySet<string>,
): boolean {
  return matchedChart(row, names) !== undefined;
}

/**
 * The rows that deploy one of the charts, in their order, each with the
 * chart it deploys: a workload only Mimir reports gets the chart it was
 * matched to, so the tab's Chart column and filter name it. The Apps list's
 * rows are left as they are.
 */
export function entityDeploymentRows<T extends DeploymentData>(
  rows: readonly T[],
  names: readonly string[],
): T[] {
  const wanted = new Set(names);
  return rows.flatMap(row => {
    const chart = matchedChart(row, wanted);
    if (chart === undefined) {
      return [];
    }
    return [row.chartName === chart ? row : { ...row, chartName: chart }];
  });
}

/** "the chart loki", "one of the charts loki, grafana-agent or redis". */
export function chartsPhrase(names: readonly string[]): string {
  if (names.length === 1) {
    return `the chart ${names[0]}`;
  }
  const head = names.slice(0, -1).join(', ');
  return `one of the charts ${head} or ${names[names.length - 1]}`;
}
