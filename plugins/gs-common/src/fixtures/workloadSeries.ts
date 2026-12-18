import type { FixtureAppUsage } from './appBuilders';
import {
  ContainerCpuUsageSecondsTotal,
  KubePodOwner,
  KubeReplicasetOwner,
  ContainerMemoryWorkingSetBytes,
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
  KubePodContainerResourceLimits,
  KubePodContainerResourceRequests,
  KubePodContainerStatusRestartsTotal,
  KubePodContainerStatusWaitingReason,
  KubePodStatusPhase,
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

const MI = 1024 ** 2;

/** What each pod of an app requests, and its limits at twice that. */
const REQUESTS = { cpu: 0.1, memory: 128 * MI };

/**
 * A pod's name, as its workload's controller names it: a ReplicaSet's
 * hash and a suffix for a Deployment's, an ordinal for a StatefulSet's.
 */
/** A Deployment's ReplicaSet: `<name>-<pod template hash>`. */
function replicaSetNameOf(name: string) {
  return `${name}-7d9f8c6b5`;
}

/**
 * A pod's name as its controller has Kubernetes generate it: the base
 * (`<ReplicaSet>-` or `<DaemonSet>-`) cut to 58 characters, then 5 random
 * ones; a StatefulSet's `<name>-<ordinal>`.
 */
function podNameOf(kind: FixtureWorkloadKind, name: string, index: number) {
  if (kind === 'statefulset') {
    return `${name}-${index}`;
  }
  const suffix = ['x7k2p', 'q9m4d', 'b2n8w', 'h6t4z'][index % 4];
  const base =
    kind === 'deployment' ? `${replicaSetNameOf(name)}-` : `${name}-`;
  return `${base.slice(0, 58)}${suffix}`;
}

const OWNER_KINDS: Record<FixtureWorkloadKind, string> = {
  deployment: 'ReplicaSet',
  statefulset: 'StatefulSet',
  daemonset: 'DaemonSet',
};

/**
 * The series of an app's pods, as cAdvisor and kube-state-metrics report
 * them: one pod per desired replica, each running one container named after
 * the chart, with its CPU and memory use, its requests and limits, and its
 * phase. A pod past the ready ones is Pending, its container waiting in
 * CrashLoopBackOff and restarting, so the page has diagnostics to show.
 */
function podSeriesOf(
  base: Record<string, string>,
  kind: FixtureWorkloadKind,
  name: string,
  container: string,
  replicas: { desired: number; ready: number },
  since: number,
  now: number,
  usage: FixtureAppUsage = 'within-request',
): FixtureCounterSeries[] {
  const series: FixtureCounterSeries[] = [];
  const flat = (labels: Record<string, string>, value: number) => ({
    labels: { ...base, ...labels },
    points: [
      [since, value],
      [now, value],
    ] as const,
  });
  for (let index = 0; index < replicas.desired; index++) {
    const pod = podNameOf(kind, name, index);
    const ready = index < replicas.ready;
    const own = { pod, container };
    // A ready pod uses a third of its CPU request and about half its
    // memory, a little more for each next pod; a crashing one next to none.
    // Past its request, half as much again of each.
    const over = usage === 'over-request';
    const cores = ready ? (over ? 0.15 : 0.03) + 0.005 * index : 0.001;
    const memory = ready ? ((over ? 180 : 60) + 4 * index) * MI : 8 * MI;
    // Without requests or limits, its containers have no such series.
    const sized = usage !== 'no-request';
    series.push(
      {
        labels: {
          __name__: ContainerCpuUsageSecondsTotal.name,
          ...base,
          ...own,
        },
        points: [
          [since, 0],
          [now, (cores * (now - since)) / 1000],
        ],
      },
      flat({ __name__: ContainerMemoryWorkingSetBytes.name, ...own }, memory),
      flat(
        {
          __name__: KubePodOwner.name,
          pod,
          owner_kind: OWNER_KINDS[kind],
          owner_name: kind === 'deployment' ? replicaSetNameOf(name) : name,
        },
        1,
      ),
      flat(
        {
          __name__: KubePodStatusPhase.name,
          pod,
          phase: ready ? 'Running' : 'Pending',
        },
        1,
      ),
      flat(
        { __name__: KubePodContainerStatusRestartsTotal.name, ...own },
        ready ? 0 : 7 + index,
      ),
    );
    if (sized) {
      series.push(
        flat(
          {
            __name__: KubePodContainerResourceRequests.name,
            ...own,
            resource: 'cpu',
          },
          REQUESTS.cpu,
        ),
        flat(
          {
            __name__: KubePodContainerResourceRequests.name,
            ...own,
            resource: 'memory',
          },
          REQUESTS.memory,
        ),
        flat(
          {
            __name__: KubePodContainerResourceLimits.name,
            ...own,
            resource: 'cpu',
          },
          REQUESTS.cpu * 2,
        ),
        flat(
          {
            __name__: KubePodContainerResourceLimits.name,
            ...own,
            resource: 'memory',
          },
          REQUESTS.memory * 2,
        ),
      );
    }
    if (!ready) {
      series.push(
        flat(
          {
            __name__: KubePodContainerStatusWaitingReason.name,
            ...own,
            reason: 'CrashLoopBackOff',
          },
          1,
        ),
      );
    }
  }
  if (kind === 'deployment') {
    series.push(
      flat(
        {
          __name__: KubeReplicasetOwner.name,
          replicaset: replicaSetNameOf(name),
          owner_kind: 'Deployment',
          owner_name: name,
        },
        1,
      ),
    );
  }
  return series;
}

/**
 * kube-state-metrics' series of the workloads of one installation's apps, as
 * Mimir holds them: per app with a workload, its desired and ready replicas,
 * its labels (the app's name and version) and its creation time, on the
 * cluster it runs on, and the series of its pods (`podSeriesOf`). An App's or a HelmRelease's workload is named after its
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
    // A release's workload is named after the release, as its chart's
    // templates name it.
    const name = isAlone ? app.name : app.releaseName;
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
        // Helm's label for the release that installed it.
        ...(!isAlone && { label_app_kubernetes_io_instance: app.releaseName }),
      }),
      ...podSeriesOf(
        { cluster_id: app.cluster, namespace },
        kind,
        name,
        app.chart,
        { desired, ready },
        since,
        data.now,
        app.usage,
      ),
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
