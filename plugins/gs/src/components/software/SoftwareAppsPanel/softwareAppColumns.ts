import type { SortDescriptor } from '@backstage/ui';
import { semverCompareSort } from '@giantswarm/backstage-plugin-ui-react';
import type { DeploymentData } from '../../deployments/DeploymentsDataProvider';
import { DEPLOYMENT_KIND_LABELS } from '../../deployments/utils/kindLabels';
import { ClusterTypes } from '../../clusters/utils';
import { toSentenceCase } from '../../utils/helpers';

/**
 * A row of the shell's Apps list: one workload of the legacy Deployments
 * list (an App, a HelmRelease, or a Deployment, StatefulSet or DaemonSet
 * read from Mimir), keyed across environments.
 */
export type SoftwareAppRow = DeploymentData & { id: string };

/** The columns of the Apps list, Name first and always shown. */
export const SOFTWARE_APP_COLUMNS = [
  'name',
  'status',
  'environment',
  'cluster',
  'clusterType',
  'namespace',
  'kind',
  'component',
  'chart',
  'source',
  'version',
  'replicas',
  'updated',
] as const;

export type SoftwareAppColumn = (typeof SOFTWARE_APP_COLUMNS)[number];

export const SOFTWARE_APP_COLUMN_LABELS: Record<SoftwareAppColumn, string> = {
  name: 'Name',
  status: 'Status',
  environment: 'Environment',
  cluster: 'Cluster',
  clusterType: 'Cluster type',
  namespace: 'Namespace',
  kind: 'Kind',
  component: 'Component',
  chart: 'Chart',
  source: 'Source',
  version: 'Version',
  replicas: 'Replicas',
  updated: 'Updated',
};

/**
 * What a person sees before choosing columns: the legacy list's default
 * columns but Component (the catalog's, empty for most apps), so they fit a
 * laptop's width.
 */
export const DEFAULT_SOFTWARE_APP_COLUMNS: readonly SoftwareAppColumn[] = [
  'status',
  'environment',
  'cluster',
  'namespace',
  'kind',
  'version',
  'updated',
];

/**
 * The columns shown from what a person saved, always in the list's own
 * order (the store sorts what it saves): the default until they chose, the
 * name alone when they unchecked every other column, and only ids this list
 * knows, so a renamed column falls away.
 */
export function visibleAppColumnsOf(
  saved: readonly string[],
  defaults: readonly SoftwareAppColumn[] = DEFAULT_SOFTWARE_APP_COLUMNS,
  offered: readonly SoftwareAppColumn[] = SOFTWARE_APP_COLUMNS,
): SoftwareAppColumn[] {
  const known = offered.filter(id => saved.includes(id));
  if (known.length === 0) {
    return [...defaults];
  }
  return known.filter(id => id !== 'name');
}

/**
 * The aggregated states (`getAggregatedStatus`, and `suspended` for a
 * workload scaled to zero), in the order the Status filter lists them.
 */
export const APP_STATUS_ORDER: readonly string[] = [
  'successful',
  'pending',
  'failed',
  'suspended',
];

/**
 * How Status sorts, ascending: what needs a look first. Failed, Pending,
 * Suspended, then Successful; descending reverses it. These are every state a
 * row can have: `getAggregatedStatus` gives an App or a HelmRelease
 * successful, pending or failed, and a workload Mimir reports is suspended
 * when scaled to zero. Any other value sorts after Successful, its ties by
 * name; a row without a state (an App or a HelmRelease that reports none
 * yet) goes last either way, as an empty cell does in every column.
 */
export const APP_STATUS_SORT_RANK: Readonly<Record<string, number>> = {
  failed: 0,
  pending: 1,
  suspended: 2,
  successful: 3,
};

/** Where a state no rank names sorts: after Successful. */
const UNRANKED_STATUS = Object.keys(APP_STATUS_SORT_RANK).length;

/** How an app's state reads: "Successful", "Pending", "Failed", "Suspended". */
export function appStatusLabel(status: string): string {
  return toSentenceCase(status.replace(/-/g, ' '));
}

/** How a kind reads: "App", "HelmRelease", "Deployment". */
export function appKindLabel(kind: string): string {
  return DEPLOYMENT_KIND_LABELS[kind] ?? kind;
}

/** How the type of the cluster an app runs on reads. */
export function clusterTypeLabel(type: string): string {
  return type === ClusterTypes.Management
    ? 'Management cluster'
    : 'Workload cluster';
}

/** The catalog component an app is of: its title, else its name. */
export function componentLabel(row: DeploymentData): string | undefined {
  if (!row.entity) {
    return undefined;
  }
  return row.entity.metadata.title ?? row.entity.metadata.name;
}

/** Where the app's chart comes from: "HelmRepository default". */
export function sourceLabel(row: DeploymentData): string | undefined {
  return row.sourceKind && row.sourceName
    ? `${row.sourceKind} ${row.sourceName}`
    : undefined;
}

/** "2 of 3", read from Mimir; undefined without metrics. */
export function replicasLabel(row: DeploymentData): string | undefined {
  return row.replicaStatus
    ? `${row.replicaStatus.ready} of ${row.replicaStatus.desired}`
    : undefined;
}

/**
 * A row's key: the environment, kind, cluster, namespace and name together
 * name one workload.
 */
export function appRowKey(row: DeploymentData): string {
  return [
    row.installationName,
    row.kind,
    row.clusterName ?? '',
    row.namespace ?? '',
    row.name,
  ].join('/');
}

type SortKey = (row: SoftwareAppRow) => string | number | undefined;

/** Case-insensitive, digits by value: "app-10" after "app-9". */
function compareText(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

const SORT_KEYS: Record<SoftwareAppColumn, SortKey> = {
  name: row => row.name,
  status: row =>
    row.status
      ? (APP_STATUS_SORT_RANK[row.status] ?? UNRANKED_STATUS)
      : undefined,
  environment: row => row.installationName,
  cluster: row => row.clusterName,
  clusterType: row =>
    row.clusterType ? clusterTypeLabel(row.clusterType) : undefined,
  namespace: row => row.namespace,
  kind: row => appKindLabel(row.kind),
  component: row => componentLabel(row),
  chart: row => row.chartName,
  source: row => sourceLabel(row),
  version: row => row.version || undefined,
  replicas: row =>
    row.replicaStatus && row.replicaStatus.desired > 0
      ? row.replicaStatus.ready / row.replicaStatus.desired
      : undefined,
  updated: row => (row.updated ? Date.parse(row.updated) : undefined),
};

/**
 * The rows in the order a header asks for. Rows without the value go last
 * whichever way the column sorts; ties keep the name order, then the
 * environment's and the cluster's.
 */
export function sortSoftwareAppRows(
  rows: readonly SoftwareAppRow[],
  sort: SortDescriptor,
): SoftwareAppRow[] {
  const column = String(sort.column) as SoftwareAppColumn;
  const keyOf = SORT_KEYS[column] ?? SORT_KEYS.name;
  const direction = sort.direction === 'descending' ? -1 : 1;
  // Pre-releases before their release, as the legacy table sorts them; rows
  // without a version last either way.
  const compareVersions =
    column === 'version'
      ? semverCompareSort<SoftwareAppRow>(row => row.version || undefined, {
          descending: direction < 0,
        })
      : undefined;
  const byName = (a: SoftwareAppRow, b: SoftwareAppRow) =>
    compareText(a.name, b.name) ||
    compareText(a.installationName, b.installationName) ||
    compareText(a.clusterName ?? '', b.clusterName ?? '') ||
    compareText(a.id, b.id);
  return [...rows].sort((a, b) => {
    if (compareVersions) {
      return compareVersions(a, b) || byName(a, b);
    }
    const x = keyOf(a);
    const y = keyOf(b);
    if (x === undefined || y === undefined) {
      if (x !== y) {
        return x === undefined ? 1 : -1;
      }
      return byName(a, b);
    }
    let order: number;
    if (typeof x === 'number' && typeof y === 'number') {
      order = x - y;
    } else {
      order = compareText(String(x), String(y));
    }
    return order * direction || byName(a, b);
  });
}

export const SOFTWARE_APPS_DEFAULT_SORT: SortDescriptor = {
  column: 'name',
  direction: 'ascending',
};
