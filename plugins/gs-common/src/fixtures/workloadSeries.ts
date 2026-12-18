import {
  KubeDaemonsetCreated,
  KubeDaemonsetLabels,
  KubeDaemonsetStatusDesiredNumberScheduled,
  KubeDaemonsetStatusNumberReady,
  KubeDeploymentCreated,
  KubeDeploymentLabels,
  KubeDeploymentSpecReplicas,
  KubeDeploymentStatusReplicasReady,
  KubeStatefulsetCreated,
  KubeStatefulsetLabels,
  KubeStatefulsetReplicas,
  KubeStatefulsetStatusReplicasReady,
} from '../mimirMetrics';
import type { FixtureWorkloadKind } from './appBuilders';
import type { FixtureDataSet } from './dataSet';
import type { FixtureCounterSeries } from './gatewayUsage';

/** Each workload kind's kube-state-metrics series, as the Apps list reads them. */
const METRICS: Record<
  FixtureWorkloadKind,
  { desired: string; ready: string; labels: string; created: string }
> = {
  deployment: {
    desired: KubeDeploymentSpecReplicas.name,
    ready: KubeDeploymentStatusReplicasReady.name,
    labels: KubeDeploymentLabels.name,
    created: KubeDeploymentCreated.name,
  },
  statefulset: {
    desired: KubeStatefulsetReplicas.name,
    ready: KubeStatefulsetStatusReplicasReady.name,
    labels: KubeStatefulsetLabels.name,
    created: KubeStatefulsetCreated.name,
  },
  daemonset: {
    desired: KubeDaemonsetStatusDesiredNumberScheduled.name,
    ready: KubeDaemonsetStatusNumberReady.name,
    labels: KubeDaemonsetLabels.name,
    created: KubeDaemonsetCreated.name,
  },
};

/**
 * kube-state-metrics' series of the workloads of one installation's apps, as
 * Mimir holds them: per app with a workload, its desired and ready replicas,
 * its labels (the app's name and version) and its creation time, on the
 * cluster it runs on. An App's or a HelmRelease's workload is named after its
 * chart in its target namespace, so the list matches it to its app; a
 * workload alone carries the app's own name.
 */
export function workloadSeriesOf(
  data: FixtureDataSet,
  installation: string,
): FixtureCounterSeries[] {
  const series: FixtureCounterSeries[] = [];
  for (const app of data.apps) {
    if (app.installation !== installation || !app.workload) {
      continue;
    }
    const { kind, desired, ready } = app.workload;
    const metrics = METRICS[kind];
    const isAlone = app.source === 'workload';
    const name = isAlone ? app.name : app.chart;
    const namespace = isAlone ? app.namespace : app.targetNamespace;
    const labels = { cluster_id: app.cluster, namespace, [kind]: name };
    const created = Math.floor(Date.parse(app.updatedAt) / 1000);
    const since = created * 1000;
    const flat = (metric: string, value: number, extra = {}) => ({
      labels: { __name__: metric, ...labels, ...extra },
      points: [
        [since, value],
        [data.now, value],
      ] as const,
    });
    series.push(
      flat(metrics.desired, desired),
      flat(metrics.ready, ready),
      flat(metrics.created, created),
      flat(metrics.labels, 1, {
        label_app_kubernetes_io_name: app.chart,
        ...(app.version && { label_app_kubernetes_io_version: app.version }),
      }),
    );
  }
  return series;
}

const built = new WeakMap<
  FixtureDataSet,
  Map<string, FixtureCounterSeries[]>
>();

/** {@link workloadSeriesOf}, built once per data set and installation. */
export function workloadSeries(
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
    series = workloadSeriesOf(data, installation);
    byInstallation.set(installation, series);
  }
  return series;
}
