import {
  fixtureClusterDeletionOf,
  fixtureClusterNamespaceOf,
  fixtureClusterRemovalCommitted,
  fixtureDataSet,
  onFixtureScenarioReset,
  recordFixtureClusterRemovalCommitted,
  requestFixtureClusterDeletion,
  type FixtureCluster,
  type FixtureDataSet,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';

import { FIXTURE_USER } from './fixtureIdentity';
import {
  clusterRefusal,
  modelHostingFixtureState,
  type GpuClusterContents,
  fixtureCommitTargetOf,
  type ModelHostingFixtureState,
} from './modelHostingFixtureState';

/**
 * The default apps of a cluster on AWS, as the cluster release installs
 * them: a HelmRelease each, `<cluster>-<app>` in the organization's
 * namespace, which the uninstall removes with the cluster.
 */
const DEFAULT_APPS = [
  'aws-ebs-csi-driver',
  'aws-pod-identity-webhook',
  'capi-node-labeler',
  'cert-exporter',
  'cert-manager',
  'cilium',
  'cilium-crossplane-resources',
  'cilium-servicemonitors',
  'cloud-provider-aws',
  'cluster-autoscaler',
  'coredns',
  'etcd-k8s-res-count-exporter',
  'external-dns',
  'irsa-servicemonitors',
  'k8s-audit-metrics',
  'k8s-dns-node-cache',
  'karpenter',
  'karpenter-crossplane-resources',
  'metrics-server',
  'net-exporter',
  'network-policies',
  'node-exporter',
  'observability-bundle',
  'observability-policies',
  'prometheus-blackbox-exporter',
  'security-bundle',
  'teleport-kube-agent',
  'vertical-pod-autoscaler',
  'vertical-pod-autoscaler-crd',
];

const HELM = 'helm.toolkit.fluxcd.io/v2';
const OCI = 'source.toolkit.fluxcd.io/v1';
const SERVING = 'serving.kserve.io/v1alpha1';

/**
 * The default app whose install was still running when the cluster went:
 * what the uninstall leaves in the organization's namespace, which the second
 * pass (**Finish removal**) removes.
 */
const LEFTOVER_APP = 'security-bundle';

/**
 * A HelmRelease installing into a cluster deployed directly through its
 * kubeconfig Secret that someone else made (no cluster-manager or Helm
 * `managed-by` label): the second pass leaves it, with cluster-manager's one
 * warning of `delete_cluster`.
 */
const OTHER_OWNERS_APP = 'log-shipper';

/**
 * One object of `delete_cluster`'s answer. The answer's shapes are written
 * out here, as JSON, rather than imported from the cluster-manager and muster
 * plugins, which this plugin does not import.
 */
type FixtureObjectAction = {
  apiVersion: string;
  kind: string;
  name: string;
  namespace: string;
  action: string;
};

/** The removal pull request of `delete_cluster`'s answer in mode `commit`. */
type FixtureCommit = {
  repository: string;
  base: string;
  directory: string;
  kustomization: string;
  prune: boolean;
  branch: string;
  files: { path: string; action: string }[];
  liveSteps: string[];
  pullRequest?: string;
  number?: number;
  author?: string;
};

/** `delete_cluster`'s answer, as cluster-manager gives it. */
export type FixtureClusterWriteResult = {
  cluster: string;
  namespace: string;
  pool: string;
  mode: 'apply' | 'commit';
  dryRun: boolean;
  objects: FixtureObjectAction[];
  withCluster?: string[];
  models?: string[];
  warnings?: string[];
  nextStep?: string;
  commit?: FixtureCommit;
};

/** `delete_cluster`'s arguments, as the portal sends them. */
type DeleteClusterArgs = {
  organization?: unknown;
  name?: unknown;
  mode?: unknown;
  dryRun?: unknown;
};

/**
 * cluster-manager's `delete_cluster` in fixture mode, on the page's data set:
 * a cluster `create_cluster` made (`createdByClusterManager`, the GPU
 * clusters) is removed in two passes, as the real one does. The first pass
 * deletes its backend registration, HelmRelease, OCIRepository and values
 * ConfigMap and purges what is served on it, naming the releases that go with
 * it (its default apps, GPU pools, operator and serving slice) and its models;
 * the fixture Kubernetes API then serves the cluster as being deleted. While
 * the uninstall runs (`FIXTURE_CLUSTER_UNINSTALL_MS`), a call changes nothing
 * new and says what it waits for; once it has run, one default app whose
 * install was still running is left (`LEFTOVER_APP`), which the second pass
 * removes, and then nothing of the cluster is left (`notFound.nothingLeft`).
 * A cluster deployed directly also has another owner's release
 * (`OTHER_OWNERS_APP`), which every later pass leaves and names in its
 * warnings, as cluster-manager does: its removal never reaches nothing left.
 * A cluster in git (`gitOpsRepository`) is refused in mode `apply`; mode
 * `commit` opens its removal pull request, taken as merged, after which the
 * live step deletes it. A cluster deployed directly is refused in mode
 * `commit`. Any other cluster is refused with cluster-manager's reason.
 */
export class ClusterDeletionFixtureState {
  private pullRequests = 400;
  /** The clusters whose leftover the second pass removed: `installation/name`. */
  private readonly leftoversRemoved = new Set<string>();

  constructor(
    private readonly data: FixtureDataSet,
    private readonly hosting: () => ModelHostingFixtureState = modelHostingFixtureState,
    private readonly now: () => number = Date.now,
  ) {}

  deleteCluster(
    installation: string,
    args: DeleteClusterArgs,
  ): FixtureClusterWriteResult {
    const organization = String(args.organization ?? '');
    const name = String(args.name ?? '');
    const mode = args.mode === 'commit' ? 'commit' : 'apply';
    const dryRun = args.dryRun === true;
    const namespace = `org-${organization}`;

    if (name === installation) {
      throw clusterRefusal(
        `cluster ${name} is the installation's own cluster (its management cluster): delete_cluster never removes it`,
      );
    }
    const cluster = this.data.clusters.find(
      c =>
        c.installation === installation &&
        c.name === name &&
        fixtureClusterNamespaceOf(c) === namespace,
    );
    const deletion = fixtureClusterDeletionOf(installation, name, this.now());
    const key = `${installation}/${name}`;
    const othersLeft =
      cluster?.createdByClusterManager && !cluster.gitOpsRepository
        ? [
            `HelmRelease ${namespace}/${name}-${OTHER_OWNERS_APP} was not created by cluster-manager and is left: remove it by the means that created it`,
          ]
        : undefined;
    if (
      cluster?.createdByClusterManager &&
      deletion?.state === 'gone' &&
      (!this.leftoversRemoved.has(key) || othersLeft)
    ) {
      // The uninstall has run and left a default app whose install was
      // still running: the second pass removes it. Another owner's release
      // is left, and named, on every call.
      if (mode === 'commit') {
        throw clusterRefusal(
          `cluster ${name} is not in any repository: what is left of it is removed in mode apply`,
        );
      }
      const objects = this.leftoversRemoved.has(key)
        ? []
        : [
            {
              apiVersion: HELM,
              kind: 'HelmRelease',
              name: `${name}-${LEFTOVER_APP}`,
              namespace,
              action: dryRun ? 'would-delete' : 'delete',
            },
          ];
      if (!dryRun) {
        this.leftoversRemoved.add(key);
      }
      return {
        cluster: name,
        namespace,
        pool: '',
        mode,
        dryRun,
        objects,
        withCluster: [],
        models: [],
        ...(othersLeft && { warnings: othersLeft }),
      };
    }
    if (!cluster || deletion?.state === 'gone') {
      throw clusterRefusal(
        `cluster ${namespace}/${name} not found (nothing of it is left)`,
        { notFound: { cluster: name, namespace, nothingLeft: true } },
      );
    }
    if (!cluster.createdByClusterManager) {
      throw clusterRefusal(
        cluster.state === 'deleting'
          ? `cluster ${namespace}/${name} is being removed: helm-controller's uninstall is still running — re-run delete_cluster with the same arguments once list_clusters no longer lists it`
          : `cluster ${namespace}/${name} has no HelmRelease ${namespace}/${name}: it was not created by create_cluster — delete it the way it was made`,
      );
    }

    const contents = this.hosting().gpuClusterContents(installation, name);
    const result: FixtureClusterWriteResult = {
      cluster: name,
      namespace,
      pool: '',
      mode,
      dryRun,
      objects: [],
      withCluster: withClusterOf(cluster, namespace, contents),
      models: contents?.models ?? [],
    };
    const action = (verb: string) => (dryRun ? `would-${verb}` : verb);

    // As cluster-manager decides it: a release a Flux Kustomization applies
    // from git is removed in git, one deployed directly is deleted live.
    const found = fixtureCommitTargetOf({ ...cluster, installation });
    if (mode === 'commit' && found?.note) {
      throw clusterRefusal(
        `cluster ${namespace}/${name}: ${found.note}: commit mode writes into the repository that owns the cluster — call again once Flux has applied that Kustomization and you may read it`,
      );
    }
    // A Kustomization that is gone applies the cluster no more: it is
    // deleted live, as one deployed directly.
    const target = found?.note ? null : found;
    if (mode === 'commit' && !target) {
      throw clusterRefusal(
        `cluster ${name} is not in ${this.repositoryOf(installation, organization) ?? 'any repository'} (no kustomization.yaml for it): it was landed in mode apply — remove it with mode apply`,
      );
    }
    // Once its removal pull request was opened, it is taken as merged into a
    // repository whose Kustomization does not prune: the live step deletes.
    const merged = fixtureClusterRemovalCommitted(installation, name);
    if (
      mode === 'apply' &&
      target &&
      !merged &&
      deletion?.state !== 'deleting'
    ) {
      throw clusterRefusal(
        `HelmRelease ${namespace}/${name} is in git: Flux Kustomization ${target.kustomization} applies it, so a live delete would be undone — remove the cluster from that repository (mode commit), and after the merge, where the Kustomization does not prune, with mode apply`,
      );
    }

    if (mode === 'commit' && target) {
      const repository = target.repository;
      result.objects = contents?.backend
        ? [
            {
              apiVersion: 'v1',
              kind: 'ConfigMap',
              ...contents.backend,
              action: action('delete'),
            },
          ]
        : [];
      result.commit = this.commit(installation, organization, name, {
        repository,
        kustomization: target.kustomization!,
        dryRun,
      });
      if (!dryRun) {
        recordFixtureClusterRemovalCommitted(installation, name);
      }
      return result;
    }

    if (deletion?.state === 'deleting') {
      // The first pass ran: only the release is left, held by
      // helm-controller's finalizer until the uninstall has run.
      result.objects = [
        {
          apiVersion: HELM,
          kind: 'HelmRelease',
          name,
          namespace,
          action: action('delete'),
        },
      ];
      result.models = [];
      result.nextStep = `helm-controller uninstalls the cluster — a small one is gone in about five minutes, list_clusters lists it until then —; re-run delete_cluster with the same arguments afterwards: it removes what the uninstall left in ${namespace} (a default app whose install was still running)`;
      return result;
    }

    result.objects = firstPassObjects(name, namespace, contents).map(
      object => ({ ...object, action: action('delete') }),
    );
    result.nextStep = `helm-controller uninstalls the cluster — a small one is gone in about five minutes, list_clusters lists it until then —; re-run delete_cluster with the same arguments afterwards: it removes what the uninstall left in ${namespace} (a default app whose install was still running)`;
    if (!dryRun) {
      requestFixtureClusterDeletion(installation, name, this.now());
    }
    return result;
  }

  /** The GitOps repository an organization's clusters are applied from, if any. */
  private repositoryOf(
    installation: string,
    organization: string,
  ): string | undefined {
    const repository = this.data.clusters.find(
      c =>
        c.installation === installation &&
        c.organization === organization &&
        c.kind === 'workload' &&
        c.gitOpsRepository,
    )?.gitOpsRepository;
    return repository ? `example/${repository}` : undefined;
  }

  private commit(
    installation: string,
    organization: string,
    name: string,
    {
      repository,
      kustomization,
      dryRun,
    }: { repository: string; kustomization: string; dryRun: boolean },
  ): FixtureCommit {
    const directory = `management-clusters/${installation}/organizations/${organization}/workload-clusters/${name}`;
    const commit: FixtureCommit = {
      repository,
      base: 'main',
      directory,
      kustomization,
      prune: true,
      branch: `cluster-manager/remove-cluster-${name}`,
      files: [
        { path: `${directory}/configmap.yaml`, action: 'delete' },
        { path: `${directory}/helmrelease.yaml`, action: 'delete' },
        { path: `${directory}/kustomization.yaml`, action: 'delete' },
        { path: `${directory}/ocirepository.yaml`, action: 'delete' },
      ],
      liveSteps: [
        `Flux prunes Kustomization ${kustomization}: the merge removes the cluster's Kustomization ${installation}-clusters-${name}, which removes the cluster's release, and its uninstall the cluster; then delete_cluster {organization: ${organization}, name: ${name}, mode: apply} removes what the uninstall left`,
      ],
    };
    if (dryRun) {
      return commit;
    }
    this.pullRequests += 1;
    return {
      ...commit,
      pullRequest: `https://github.com/${repository}/pull/${this.pullRequests}`,
      number: this.pullRequests,
      author: FIXTURE_USER.email,
    };
  }
}

/**
 * The releases that go with the cluster's own, by `<namespace>/<name>`: its
 * default apps and what cluster-manager added to it, sorted as
 * cluster-manager sorts them.
 */
function withClusterOf(
  cluster: FixtureCluster,
  namespace: string,
  contents: GpuClusterContents | undefined,
): string[] {
  return [
    ...DEFAULT_APPS.map(app => `${cluster.name}-${app}`),
    ...(contents?.releases ?? []),
  ]
    .map(release => `${namespace}/${release}`)
    .sort();
}

/**
 * What the first pass deletes: the backend registration, the cluster's
 * HelmRelease, OCIRepository and values ConfigMap, then the served models and
 * the serving presets on the cluster.
 */
function firstPassObjects(
  name: string,
  namespace: string,
  contents: GpuClusterContents | undefined,
): Omit<FixtureObjectAction, 'action'>[] {
  return [
    ...(contents?.backend
      ? [{ apiVersion: 'v1', kind: 'ConfigMap', ...contents.backend }]
      : []),
    { apiVersion: HELM, kind: 'HelmRelease', name, namespace },
    { apiVersion: OCI, kind: 'OCIRepository', name, namespace },
    { apiVersion: 'v1', kind: 'ConfigMap', name: `${name}-values`, namespace },
    ...(contents?.models ?? []).map(model => ({
      apiVersion: SERVING,
      kind: 'LLMInferenceService',
      name: model,
      namespace: contents!.servingNamespace,
    })),
    ...(contents?.presets ?? []).map(preset => ({
      apiVersion: SERVING,
      kind: 'LLMInferenceServiceConfig',
      name: preset,
      namespace: contents!.servingNamespace,
    })),
  ];
}

let shared: ClusterDeletionFixtureState | undefined;
onFixtureScenarioReset(() => {
  shared = undefined;
});

/** The state every fixture handler of deleting a cluster shares, from the page's data set. */
export function clusterDeletionFixtureState(): ClusterDeletionFixtureState {
  shared ??= new ClusterDeletionFixtureState(fixtureDataSet());
  return shared;
}
