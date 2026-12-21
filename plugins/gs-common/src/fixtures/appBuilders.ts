import type { BuilderContext, FixtureShows } from './builders';
import { DAY } from './builders';
import {
  fixtureClusterNamespaceOf,
  GPU_CLUSTER_DESCRIPTION,
  type FixtureCluster,
} from './clusterBuilders';
import { fitName, MAX_NAME_LENGTH } from './names';

/**
 * Where an app comes from, as the Software section's Apps list (and the
 * classic Deployments list) reads it:
 * - `app`: an App (`application.giantswarm.io`) from an app catalog;
 * - `helmRepository`: a Flux HelmRelease whose chart is in a HelmRepository;
 * - `ociRepository`: a Flux HelmRelease whose chart is an OCIRepository;
 * - `workload`: a Deployment, StatefulSet or DaemonSet that only Mimir
 *   reports (kube-state-metrics), with no App or HelmRelease of its own.
 */
export type FixtureAppSource =
  'app' | 'helmRepository' | 'ociRepository' | 'workload';

/**
 * An app's state as its resource reports it: an App's release status, a
 * HelmRelease's conditions, or a workload's ready replicas.
 */
export type FixtureAppState =
  | 'deployed'
  | 'pending-upgrade'
  | 'failed'
  | 'reconciling'
  | 'scaled-down'
  /** A HelmRelease Flux gave up on: `Stalled=True`. */
  | 'stalled'
  /** A HelmRelease whose failed upgrade was rolled back: `Remediated=True`. */
  | 'remediated';

export type FixtureWorkloadKind = 'deployment' | 'statefulset' | 'daemonset';

/**
 * What an app's pods use against what they request: within it (the
 * default), past it, or with no request or limit set at all.
 */
export type FixtureAppUsage = 'within-request' | 'over-request' | 'no-request';

/**
 * One app of an installation: an App, a HelmRelease (with its chart's
 * source) or a workload alone, on the management cluster or a workload
 * cluster. An App or HelmRelease with a `workload` has it in Mimir too, so
 * the list shows its replicas.
 */
export type FixtureApp = FixtureShows & {
  installation: string;
  name: string;
  source: FixtureAppSource;
  /** The App's or HelmRelease's namespace; a workload's own. */
  namespace: string;
  /** Where its workload runs. */
  targetNamespace: string;
  /** The cluster it runs on: the management cluster or a workload cluster. */
  cluster: string;
  /** The namespace of that cluster's objects, where a workload cluster's App lives. */
  clusterNamespace: string;
  onManagementCluster: boolean;
  chart: string;
  /** The catalog (App), HelmRepository or OCIRepository the chart is from. */
  sourceName: string;
  /** The version it runs; empty for a workload without a version label. */
  version: string;
  /** The version last tried, where an upgrade did not go through. */
  attemptedVersion: string;
  state: FixtureAppState;
  updatedAt: string;
  labels: Record<string, string>;
  /** Its workload as Mimir reports it. */
  workload?: { kind: FixtureWorkloadKind; desired: number; ready: number };
  /**
   * The Flux Kustomization that applies its App or HelmRelease: the
   * management cluster's own, so its page shows GitOps delivery.
   */
  gitOps?: string;
  /**
   * Its Helm release's name, which its workload is named after: the chart's
   * for an App and most HelmReleases; for a HelmRelease that sets no
   * `releaseName`, `<targetNamespace>-<name>`, as Flux names it.
   */
  releaseName: string;
  /** What its pods use against their requests. */
  usage?: FixtureAppUsage;
  /**
   * The name its chart gives its workload where that is not the release's,
   * as a chart's `fullnameOverride` does: Helm's instance label still names
   * the release.
   */
  workloadName?: string;
  /** A HelmRelease without `spec.releaseName`. */
  noReleaseName?: boolean;
  /**
   * Its chart's OCIRepository is not served, as when it was deleted: the
   * page cannot read the chart or its auto-upgrade.
   */
  sourceMissing?: boolean;
};

export type FixtureAppSettings = {
  /**
   * Per installation with a management cluster: how many apps, the base
   * set's fourteen repeated with a number where there are more.
   */
  apps?: { count?: number; nameLength?: number };
};

type Template = Omit<
  FixtureApp,
  | 'installation'
  | 'cluster'
  | 'clusterNamespace'
  | 'namespace'
  | 'targetNamespace'
  | 'updatedAt'
  | 'onManagementCluster'
  | 'gitOps'
  | 'releaseName'
> & {
  where: 'management' | 'workload';
  /** Applied by the management cluster's Flux Kustomization. */
  gitOps?: boolean;
  /** The namespace, on the management cluster or in the cluster's organization. */
  namespace?: string;
  targetNamespace: string;
  daysAgo: number;
};

const TEAM = 'application.giantswarm.io/team';
const SERVICE_PRIORITY = 'giantswarm.io/service-priority';

/** One app of each source and state the Apps list tells apart. */
const TEMPLATES: Template[] = [
  {
    where: 'management',
    name: 'kyverno',
    source: 'app',
    namespace: 'giantswarm',
    // An App's workload is matched to it in its own namespace, as the
    // list's merge with Mimir reads it.
    targetNamespace: 'giantswarm',
    chart: 'kyverno',
    sourceName: 'giantswarm',
    version: '3.4.2',
    attemptedVersion: '3.4.2',
    state: 'deployed',
    labels: { [TEAM]: 'shield', [SERVICE_PRIORITY]: 'highest' },
    workload: { kind: 'deployment', desired: 3, ready: 3 },
    daysAgo: 12,
    shows:
      'An App on the management cluster, deployed, with its replicas and resource usage from Mimir and a Service priority chip.',
  },
  {
    where: 'workload',
    name: 'ingress-nginx',
    source: 'app',
    targetNamespace: 'kube-system',
    chart: 'ingress-nginx',
    sourceName: 'giantswarm',
    version: '3.9.1',
    attemptedVersion: '3.10.0',
    state: 'pending-upgrade',
    labels: { [TEAM]: 'cabbage' },
    daysAgo: 1,
    shows:
      'An App on a workload cluster whose upgrade is pending, with the version it last attempted, and its Component (ingress-chart) a link to its Catalog page.',
  },
  {
    where: 'workload',
    name: 'external-dns',
    source: 'app',
    targetNamespace: 'kube-system',
    chart: 'external-dns',
    sourceName: 'default',
    version: '2.48.0',
    attemptedVersion: '2.48.0',
    state: 'failed',
    labels: { [TEAM]: 'cabbage' },
    daysAgo: 3,
    shows: 'An App whose release failed, with the reason to copy.',
  },
  {
    where: 'management',
    name: 'grafana-agent',
    source: 'helmRepository',
    namespace: 'monitoring',
    targetNamespace: 'monitoring',
    chart: 'grafana-agent',
    sourceName: 'grafana',
    version: '0.44.2',
    attemptedVersion: '0.44.2',
    state: 'deployed',
    labels: { [TEAM]: 'atlas' },
    workload: { kind: 'daemonset', desired: 4, ready: 4 },
    usage: 'no-request',
    gitOps: true,
    daysAgo: 30,
    shows:
      'A HelmRelease from a HelmRepository, reconciled, with its DaemonSet from Mimir, its GitOps delivery, and no resource requests set.',
  },
  {
    where: 'management',
    name: 'cert-manager',
    source: 'ociRepository',
    namespace: 'cert-manager',
    targetNamespace: 'cert-manager',
    chart: 'cert-manager',
    sourceName: 'cert-manager',
    version: '1.16.2',
    attemptedVersion: '1.16.2',
    state: 'deployed',
    labels: {},
    workload: { kind: 'deployment', desired: 2, ready: 2 },
    sourceMissing: true,
    daysAgo: 20,
    shows:
      'A HelmRelease whose OCIRepository is gone: its page says the chart and auto-upgrade could not be read, and shows the rest.',
  },
  {
    where: 'workload',
    name: 'podinfo',
    source: 'ociRepository',
    targetNamespace: 'podinfo',
    chart: 'podinfo',
    sourceName: 'podinfo',
    version: '6.7.0',
    attemptedVersion: '6.7.1',
    state: 'failed',
    labels: {},
    daysAgo: 2,
    shows:
      'A HelmRelease of an OCIRepository chart that failed, with the version it last attempted.',
  },
  {
    where: 'workload',
    name: 'redis',
    source: 'helmRepository',
    targetNamespace: 'cache',
    chart: 'redis',
    sourceName: 'bitnami',
    version: '20.6.1',
    attemptedVersion: '20.6.1',
    state: 'reconciling',
    labels: { [TEAM]: 'honeybadger' },
    workload: { kind: 'statefulset', desired: 3, ready: 2 },
    noReleaseName: true,
    daysAgo: 0.02,
    shows:
      'A HelmRelease being reconciled, its StatefulSet not all ready; without a release name, so Flux names its release <target namespace>-<name>.',
  },
  {
    where: 'workload',
    name: 'payments-api',
    source: 'workload',
    namespace: 'payments',
    targetNamespace: 'payments',
    chart: 'payments-api',
    sourceName: '',
    version: '1.18.0',
    attemptedVersion: '1.18.0',
    state: 'deployed',
    labels: {},
    workload: { kind: 'deployment', desired: 2, ready: 2 },
    usage: 'over-request',
    daysAgo: 45,
    shows:
      'A Deployment only Mimir reports, every replica ready, using more CPU and memory than it requests, and its Component (Payments API) a link to its Catalog page.',
  },
  {
    where: 'workload',
    name: 'orders-db',
    source: 'workload',
    namespace: 'orders',
    targetNamespace: 'orders',
    chart: 'orders-db',
    sourceName: '',
    version: '',
    attemptedVersion: '',
    state: 'scaled-down',
    labels: {},
    workload: { kind: 'statefulset', desired: 0, ready: 0 },
    daysAgo: 90,
    shows: 'A StatefulSet scaled to zero, without a version: Suspended.',
  },
  {
    where: 'workload',
    name: 'checkout',
    source: 'workload',
    namespace: 'shop',
    targetNamespace: 'shop',
    chart: 'checkout',
    sourceName: '',
    version: '2.3.0',
    attemptedVersion: '2.3.0',
    state: 'failed',
    labels: {},
    workload: { kind: 'deployment', desired: 2, ready: 0 },
    daysAgo: 6,
    shows:
      'A Deployment with no replica ready: Failed, its containers in CrashLoopBackOff, restarting.',
  },
  {
    where: 'workload',
    name: 'checkout-worker',
    source: 'workload',
    namespace: 'shop',
    targetNamespace: 'shop',
    chart: 'checkout-worker',
    sourceName: '',
    version: '2.3.0',
    attemptedVersion: '2.3.0',
    state: 'deployed',
    labels: {},
    workload: { kind: 'deployment', desired: 1, ready: 1 },
    daysAgo: 6,
    shows:
      "A Deployment named like checkout's pods, all ready: neither page counts the other's pods.",
  },
  {
    where: 'workload',
    name: 'loki',
    source: 'helmRepository',
    targetNamespace: 'logging',
    chart: 'loki',
    sourceName: 'grafana',
    version: '6.24.0',
    attemptedVersion: '6.99.0',
    state: 'stalled',
    labels: { [TEAM]: 'atlas' },
    daysAgo: 0.5,
    shows:
      'A HelmRelease Flux stalled on (Stalled=True): failing, its message in a red alert with Copy error.',
  },
  {
    where: 'workload',
    name: 'blackbox-exporter',
    source: 'helmRepository',
    targetNamespace: 'monitoring',
    chart: 'prometheus-blackbox-exporter',
    sourceName: 'prometheus-community',
    version: '9.1.0',
    attemptedVersion: '9.2.0',
    state: 'remediated',
    labels: { [TEAM]: 'atlas' },
    daysAgo: 1.5,
    shows:
      'A HelmRelease whose failed upgrade was rolled back (Remediated=True): failing, the rollback and the upgrade error in red alerts with Copy error.',
  },
  {
    where: 'workload',
    name: 'shop-frontend',
    source: 'helmRepository',
    targetNamespace: 'shop',
    chart: 'shop-frontend',
    sourceName: 'giantswarm',
    version: '1.4.0',
    attemptedVersion: '1.4.0',
    state: 'deployed',
    labels: {},
    workload: { kind: 'deployment', desired: 2, ready: 2 },
    workloadName: 'storefront',
    daysAgo: 4,
    shows:
      'A HelmRelease whose chart names its Deployment storefront (fullnameOverride), not after the release: Helm’s instance label gives it to the release, and its Routes tab lists the routes to the Services storefront and storefront-legacy.',
  },
  {
    where: 'workload',
    name: 'shipping-label-renderer-batch-processor-primary-eu',
    source: 'workload',
    namespace: 'shipping',
    targetNamespace: 'shipping',
    chart: 'shipping-label-renderer',
    sourceName: '',
    version: '4.0.2',
    attemptedVersion: '4.0.2',
    state: 'deployed',
    labels: {},
    workload: { kind: 'deployment', desired: 2, ready: 2 },
    daysAgo: 9,
    shows:
      'A Deployment with a 50-character name, whose pods Kubernetes names with the template hash cut short: its resource usage still shows.',
  },
];

/**
 * An app's page in the Software section: an App's or a HelmRelease's by its
 * resource, a workload alone's by the cluster it runs on.
 */
export function fixtureAppPath(app: FixtureApp): string {
  if (app.source === 'workload' && app.workload) {
    return `/software/apps/${app.installation}/${app.workload.kind}/${app.cluster}/${app.namespace}/${app.name}`;
  }
  const kind = app.source === 'app' ? 'app' : 'helmrelease';
  return `/software/apps/${app.installation}/${kind}/${app.namespace}/${app.name}`;
}

/**
 * The name of an app's Helm release: an App's is its name, less the
 * workload cluster's name before it, as app-operator names it; a
 * HelmRelease without `releaseName` is released as
 * `<targetNamespace>-<name>`, as Flux names it; the others after their
 * chart. A workload alone is its own.
 */
function releaseNameOf(
  template: Template,
  resourceName: string,
  clusterPrefix: string | undefined,
): string {
  if (template.source === 'workload') {
    return resourceName;
  }
  if (template.source === 'app') {
    return clusterPrefix && resourceName.startsWith(clusterPrefix)
      ? resourceName.slice(clusterPrefix.length)
      : resourceName;
  }
  if (template.noReleaseName) {
    return `${template.targetNamespace}-${resourceName}`;
  }
  return template.chart;
}

/** The base set's apps per installation. */
export const FIXTURE_APPS_PER_INSTALLATION = TEMPLATES.length;

/**
 * The name of an App or a HelmRelease for a workload cluster: the cluster's
 * name, then the app's. Past {@link MAX_NAME_LENGTH} the cluster's part is
 * cut, never the app's, which tells a cluster's apps apart (and from the
 * cluster's own App, named after it); with no room left, the app's name
 * alone.
 */
export function onClusterName(cluster: string, name: string): string {
  const prefix = fitName(
    cluster,
    Math.max(0, MAX_NAME_LENGTH - name.length - 1),
  );
  return prefix ? `${prefix}-${name}` : fitName(name, MAX_NAME_LENGTH);
}

/** A name made longer, to `length`, from the words of the name itself. */
function longName(name: string, length: number): string {
  let long = name;
  while (long.length < length) {
    long = `${long}-${name}`;
  }
  return fitName(long, Math.min(length, MAX_NAME_LENGTH));
}

/**
 * The apps of each installation with a management cluster: per
 * installation one of each source and state the Apps list tells apart, on
 * its management cluster and its first ready workload cluster (outside
 * model hosting). Made from the clusters alone, drawing nothing, so adding
 * them left every other list as it was.
 */
export function buildApps(
  context: BuilderContext,
  clusters: readonly FixtureCluster[],
  settings: FixtureAppSettings = {},
): FixtureApp[] {
  const count = settings.apps?.count ?? TEMPLATES.length;
  const nameLength = settings.apps?.nameLength;
  const apps: FixtureApp[] = [];
  const managementClusters = clusters.filter(c => c.kind === 'management');
  for (const management of managementClusters) {
    const workload =
      clusters.find(
        c =>
          c.installation === management.installation &&
          c.kind === 'workload' &&
          c.state === 'ready' &&
          !c.createdByClusterManager &&
          c.description !== GPU_CLUSTER_DESCRIPTION,
      ) ?? management;
    for (let index = 0; index < count; index++) {
      const template = TEMPLATES[index % TEMPLATES.length];
      const round = Math.floor(index / TEMPLATES.length);
      const base = round === 0 ? template.name : `${template.name}-${round}`;
      const name = nameLength ? longName(base, nameLength) : base;
      const cluster = template.where === 'management' ? management : workload;
      const onManagementCluster = cluster.kind === 'management';
      const clusterNamespace = fixtureClusterNamespaceOf(cluster);
      // An App or a HelmRelease for a workload cluster lives in the
      // cluster's organization namespace on the management cluster, named
      // after the cluster, as the app platform names them.
      const namespace =
        template.namespace ??
        (onManagementCluster ? 'giantswarm' : clusterNamespace);
      const resourceName =
        template.source === 'workload' || onManagementCluster
          ? name
          : onClusterName(cluster.name, name);
      apps.push({
        installation: management.installation,
        name: resourceName,
        source: template.source,
        namespace,
        targetNamespace: template.targetNamespace,
        cluster: cluster.name,
        clusterNamespace,
        onManagementCluster,
        chart: template.chart,
        sourceName: template.sourceName,
        version: template.version,
        attemptedVersion: template.attemptedVersion,
        state: template.state,
        labels: template.labels,
        workload: template.workload,
        ...(template.gitOps &&
          management.gitOpsRepository && {
            gitOps: management.gitOpsRepository,
          }),
        ...(template.sourceMissing && { sourceMissing: true }),
        ...(template.noReleaseName && { noReleaseName: true }),
        ...(template.usage && { usage: template.usage }),
        ...(template.workloadName && { workloadName: template.workloadName }),
        releaseName: releaseNameOf(
          template,
          resourceName,
          onManagementCluster ? undefined : `${cluster.name}-`,
        ),
        updatedAt: new Date(
          context.now - Math.round(template.daysAgo * DAY),
        ).toISOString(),
        shows: template.shows,
      });
    }
  }
  return apps;
}
