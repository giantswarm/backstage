/**
 * cluster-manager's tool contract, as the portal calls it through muster.
 *
 * cluster-manager is the Agent Platform's write surface for GPU node pools: it
 * composes the pool's release of the gpu-node-pool chart (a Flux `HelmRelease`
 * and its `OCIRepository` in the cluster's `org-` namespace), detects the GPU
 * operator and the serving layer on the cluster and composes them where absent,
 * registers the serving cluster as a `kserve` backend with model-manager, and
 * writes everything as the caller. It speaks MCP only; the portal reaches it as
 * the signed-in person through the installation's muster, where its tools
 * appear as `x_cluster-manager_<tool>`. The shapes here mirror `internal/tools`
 * and `internal/api/mcp.go` of giantswarm/cluster-manager — the portal composes
 * nothing of its own.
 */

// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- cluster-manager is reached and signed in to through muster.
import {
  musterSignInRequiredOf,
  toolErrorDetails,
} from '@giantswarm/backstage-plugin-muster';
import { countNoun } from '@giantswarm/backstage-plugin-ui-react';

// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- cluster-manager is reached and signed in to through muster.
import { looksNotConnected } from '@giantswarm/backstage-plugin-muster';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the managers' commit answer is muster's plumbing.
import type { GitOpsCommit } from '@giantswarm/backstage-plugin-muster';

/** The MCPServer name muster registers cluster-manager under. */
export const CLUSTER_MANAGER_SERVER = 'cluster-manager';

/** The tools this plugin calls, by their cluster-manager name. */
export const CLUSTER_MANAGER_TOOLS = {
  getInfo: 'get_info',
  listClusters: 'list_clusters',
  listReleases: 'list_releases',
  createCluster: 'create_cluster',
  deleteCluster: 'delete_cluster',
  listNodePools: 'list_node_pools',
  createNodePool: 'create_node_pool',
  deleteNodePool: 'delete_node_pool',
  removeModelCache: 'remove_model_cache',
} as const;

/** Whether this installation's cluster-manager lists a tool (`get_info.tools`). */
export function offersTool(
  info: Pick<ClusterManagerInfo, 'tools'> | undefined,
  tool: ClusterManagerTool,
): boolean {
  return info?.tools.includes(tool) ?? false;
}

/**
 * Whether this installation's cluster-manager takes mode `commit` for a tool:
 * offered at all (`modes.commit`) and, where it names them, for this tool.
 */
export function offersCommit(
  info: Pick<ClusterManagerInfo, 'modes'> | undefined,
  tool: ClusterManagerTool,
): boolean {
  if (!info?.modes.commit) {
    return false;
  }
  return info.modes.commitTools?.includes(tool) ?? true;
}

export type ClusterManagerTool =
  (typeof CLUSTER_MANAGER_TOOLS)[keyof typeof CLUSTER_MANAGER_TOOLS];

/** `x_<server>_<tool>`: how muster exposes an aggregated server's tool. */
export function clusterManagerToolName(tool: ClusterManagerTool): string {
  return `x_${CLUSTER_MANAGER_SERVER}_${tool}`;
}

/** A write's mode: land the objects live, or open a pull request. */
export type WriteMode = 'apply' | 'commit';

/**
 * Whether the installation serves the Cluster API (`cluster.x-k8s.io`), as
 * `get_info` and `list_clusters` report it from cluster-manager 0.4.1 on. On
 * an installation without it `list_clusters` answers no clusters and `note`
 * says why; the writes refuse naming the cluster and the group.
 */
export type ClusterApiStatus = {
  group: string;
  version: string;
  state: 'served' | 'absent' | 'unknown' | '';
  note?: string;
};

/**
 * What the place a cluster-manager runs on is called: "installation" on the
 * classic portal's pages (the Clusters page's Create / Delete cluster), as on
 * main; "environment" in the agent platform's own sections (the GPU node-pool
 * and agent writes).
 */
export type PlaceNoun = 'installation' | 'environment';

/**
 * The line to show where the Cluster API is not served — the tool's own note,
 * or one naming the group when the tool reports the state without it.
 * `undefined` where it is served, or for a cluster-manager that predates the
 * report.
 */
export function clusterApiNote(
  status: ClusterApiStatus | undefined,
  placeNoun: PlaceNoun = 'installation',
): string | undefined {
  if (!status || status.state === 'served' || status.state === '') {
    return undefined;
  }
  return (
    status.note ||
    `the Cluster API (${status.group}) is not served on this ${placeNoun}`
  );
}

/** `get_info`: the version, the write modes offered and the tool names. */
export type ClusterManagerInfo = {
  version: string;
  /** `commitTools`: the tools that take mode `commit` (cluster-manager 0.25+). */
  modes: { apply: boolean; commit: boolean; commitTools?: string[] };
  tools: string[];
  clusterApi?: ClusterApiStatus;
};

/**
 * Who provides a component on a cluster: `chart` — the platform's own release,
 * `cluster-manager` — a release cluster-manager composed, `manual` — by hand.
 */
export type ComponentProvider = 'chart' | 'cluster-manager' | 'manual' | '';

export type ComponentStatus = 'present' | 'absent' | 'unknown' | '';

/** The GPU operator or the serving layer on a cluster, as detected. */
export type ClusterComponent = {
  status: ComponentStatus;
  provider?: ComponentProvider;
  /** The objects the verdict rests on. */
  evidence?: string[];
  /** Why the status is unknown. */
  reason?: string;
};

/** A HelmRelease of the gpu-node-pool chart on a cluster. */
export type PoolRelease = {
  name: string;
  namespace: string;
  chartVersion: string;
  ready: boolean | null;
};

/** A step's state in the managers' vocabulary (`list_node_pools` `steps[]`). */
export type LifecycleStepState = 'pending' | 'inProgress' | 'done' | 'failed';

/** `list_node_pools` `steps[]`: `release`, `machinePool`, `nodes`. */
export type PoolLifecycleStep = {
  name: string;
  state: LifecycleStepState;
  /** RFC3339: the condition's lastTransitionTime or the object's creation. */
  since?: string;
  finishedAt?: string;
  message?: string;
};

/** `list_node_pools` `phase`. */
export type PoolPhase =
  'creating' | 'ready' | 'scaling' | 'removing' | 'failed';

/** A HelmRelease's Ready condition as `list_clusters` `readiness` reports it. */
export type ReleaseReadiness = {
  name: string;
  namespace?: string;
  ready: boolean;
  reason?: string;
  message?: string;
  since?: string;
  deletedAt?: string;
};

/** `list_clusters` `gpuOperator.readiness` (cluster-manager 0.8+). */
export type GpuOperatorReadiness = {
  release: ReleaseReadiness | null;
  clusterPolicy: { name: string; state: string } | null;
  operands: {
    name: string;
    namespace: string;
    desired: number;
    ready: number;
  }[];
  /** Why `operands` is empty although a ClusterPolicy exists (scale-to-zero). */
  operandsMessage?: string;
  operandsError?: string;
};

/**
 * `list_clusters` `serving.readiness` (cluster-manager 0.8+). `backend.registered`
 * is `true` or `false` when the ConfigMap was read and absent, with `error`,
 * when it could not be read — never a bare `false` for a failed read.
 */
export type ServingReadiness = {
  release: ReleaseReadiness | null;
  children: ReleaseReadiness[];
  controllers: {
    name: string;
    namespace?: string;
    available: number;
    replicas: number;
  }[];
  configs: { count: number } | null;
  backend: {
    registered?: boolean;
    namespace?: string;
    name?: string;
    error?: string;
  };
  presets: { count: number } | null;
  modelsGateway: {
    name: string;
    namespace?: string;
    ready: boolean;
    reason?: string;
  } | null;
  /**
   * The model cache as cluster-manager's slice release states it: whether
   * the predictors mount a claim and which (cluster-manager 0.15+); null
   * where the slice is not cluster-manager's.
   */
  cache?: SliceCache | null;
  /**
   * The `hf-cache*` claims of the serving namespace, each with its zone and
   * — from cluster-manager 0.17 on — its size, tier, price and since when
   * (giantswarm/backstage#2493); null when the cluster cannot be read.
   */
  cacheClaims?: CacheClaim[] | null;
};

/** The slice release's model cache setting, from its values. */
export type SliceCache = {
  enabled: boolean;
  /** The claim the predictors mount (its name); absent with the cache off. */
  claim?: string;
};

/**
 * Whether the cluster keeps a model cache the person cannot switch off pool
 * by pool: cluster-manager's slice release runs with the cache on, so every
 * pool of the cluster serves from it, and `create_node_pool {cache: false}`
 * is refused — the way to serve without it is to remove the cache
 * (giantswarm/cluster-manager#83).
 */
export function cacheKeptByCluster(
  cluster: Pick<ManagedCluster, 'serving'> | undefined,
): boolean {
  return (
    cluster?.serving.provider === 'cluster-manager' &&
    cluster.serving.readiness?.cache?.enabled === true
  );
}

/** The claim the cluster's slice mounts, as `list_clusters` read it; `undefined` while it does not exist yet. */
export function mountedClaimOf(
  cluster: Pick<ManagedCluster, 'serving'> | undefined,
): CacheClaim | undefined {
  const claims = cluster?.serving.readiness?.cacheClaims ?? [];
  return (
    claims.find(claim => claim.mounted) ??
    claims.find(
      claim => claim.name === cluster?.serving.readiness?.cache?.claim,
    )
  );
}

/** The GPU operator on a cluster; `readiness` from cluster-manager 0.8 on. */
export type GpuOperatorComponent = ClusterComponent & {
  readiness?: GpuOperatorReadiness;
};

/** The serving layer on a cluster; `readiness` from cluster-manager 0.8 on. */
export type ServingComponent = ClusterComponent & {
  readiness?: ServingReadiness;
};

/** The git repository and path owning a cluster (Flux provenance). */
/**
 * `list_clusters`' `commitTarget`: where commit mode writes the cluster's
 * releases, from the Flux Kustomization whose inventory lists the cluster's
 * HelmRelease or App — the same reading `delete_cluster` decides by. `null`
 * on the cluster where no Kustomization applies it.
 */
export type CommitTarget = {
  /** owner/name; empty with `note`. */
  repository: string;
  branch?: string;
  /** The directory the releases go to; empty with `note`. */
  path: string;
  /** namespace/name of the Kustomization that applies them. */
  kustomization?: string;
  prune?: boolean;
  /** Why the provenance could not be read: the rest is then empty. */
  note?: string;
};

/** `list_clusters`: one cluster of the installation. */
export type ManagedCluster = {
  name: string;
  namespace: string;
  organization: string;
  releaseVersion: string;
  /** The installation's own cluster (its management cluster). */
  ownCluster: boolean;
  gpuOperator: GpuOperatorComponent;
  serving: ServingComponent;
  poolReleases: PoolRelease[];
  /**
   * The availability zones of the cluster's node subnets — what a pool may
   * be pinned to (cluster-manager 0.16+; giantswarm/cluster-manager#79);
   * absent from an older one, empty with `zonesNote` when unreadable.
   */
  zones?: string[];
  zonesNote?: string;
  /** Null when no git repository owns the cluster. */
  commitTarget: CommitTarget | null;
};

/** `list_clusters`: the installation's clusters, and whether the Cluster API is served. */
export type ManagedClustersResult = {
  clusters: ManagedCluster[];
  clusterApi?: ClusterApiStatus;
};

/** `list_node_pools`: one MachinePool of a cluster. */
export type NodePool = {
  name: string;
  namespace: string;
  /** The pool's Kubernetes version. */
  version: string;
  /** The control plane's Kubernetes version; no verdict is drawn. */
  controlPlaneVersion: string;
  replicas: number;
  readyReplicas: number;
  instanceTypes: string[];
  accelerator?: string;
  /** The HelmRelease owning the pool; null for a pool created by other means. */
  ownerRelease: { name: string; namespace: string } | null;
  /** The pool's lifecycle (cluster-manager 0.8+); absent on an older one. */
  phase?: PoolPhase;
  steps?: PoolLifecycleStep[];
  /** `delete_node_pool` is under way: the teardown's objects still present. */
  deleting?: boolean | null;
  pending?: ObjectAction[];
};

export type NodePoolsResult = {
  cluster: string;
  namespace: string;
  controlPlaneVersion: string;
  nodePools: NodePool[];
};

/** What a write would do, or did, to one object. */
export type ObjectAction = {
  apiVersion: string;
  kind: string;
  name: string;
  namespace: string;
  action:
    | 'would-create'
    | 'would-update'
    | 'would-delete'
    | 'create'
    | 'update'
    | 'delete'
    | 'created'
    | 'updated'
    | 'deleted'
    | 'unchanged'
    | typeof PENDING_ACTION
    | string;
  changes?: string[];
};

/** The action of an object a partial apply did not reach (cluster-manager 0.7.4+). */
export const PENDING_ACTION = 'pending';

/**
 * One instance size of the pool as composed: the node as the cloud lists it
 * and what it leaves a predictor after the kubelet's reservations and the
 * fleet's daemonsets (cluster-manager 0.6.0+, giantswarm/agent-platform#502).
 */
export type InstanceShape = {
  /** `<family>.<size>` (g6.xlarge). */
  instanceType: string;
  /** The size within the family (xlarge). */
  size: string;
  vcpu: number;
  memoryGiB: number;
  gpus: number;
  /** The memory of one GPU. */
  gpuMemoryGiB: number;
  usableVcpu: number;
  usableMemoryGiB: number;
  /** The node's on-demand list price per hour (giantswarm/cluster-manager#44); absent with `priceNote`. */
  pricePerHourUSD?: number;
  /** Where the price was read (`AWS EC2 on-demand Linux list price, EU (Frankfurt) (eu-central-1)`). */
  priceSource?: string;
  /** The day the price list was read (`2026-09-17`). */
  priceAsOf?: string;
  /** Why no price is listed (the size is not offered in the region, the list unreadable). */
  priceNote?: string;
};

/** One serving preset placed against the pool's sizes. */
export type PresetSizeFit = {
  preset: string;
  /** The preset's name for people (`Qwen3 8B FP8`; giantswarm/cluster-manager#44). */
  displayName?: string;
  /** The model the preset serves (`Qwen/Qwen3-8B-FP8`). */
  model?: string;
  /** The predictor's requests as the preset writes them (`unset` for none). */
  cpu: string;
  memory: string;
  gpus: number;
  /** Weights plus overhead. */
  gpuMemoryGiB: number;
  /** The smallest of the pool's sizes that hosts the preset; empty with `reason` when none does. */
  size?: string;
  reason?: string;
};

/** The serving presets published on the cluster, judged against the pool's sizes. */
export type PresetFit = {
  /**
   * `published` — the ConfigMaps a serving slice publishes on the cluster;
   * `chart` — the presets the connectivity chart the slice would resolve
   * ships, answered before the slice exists (giantswarm/cluster-manager#44).
   * Absent with `note`, and from an older cluster-manager.
   */
  origin?: 'published' | 'chart';
  /** Where the presets were read (`3 preset ConfigMap(s) in model-serving on wc1`). */
  source?: string;
  /** Why nothing was judged: no presets published yet, or not readable as the person. */
  note?: string;
  presets?: PresetSizeFit[];
};

/** A rendered Kubernetes object, as cluster-manager returns it. */
export type Manifest = {
  apiVersion?: string;
  kind?: string;
  metadata?: { name?: string; namespace?: string; [key: string]: unknown };
  [key: string]: unknown;
};

/** The kserve backend registered with model-manager for the serving cluster. */
export type BackendRegistration = {
  kind: string;
  namespace: string;
  name: string;
  target: string;
};

/** What a claim's volume is billed per month at AWS's list prices. */
export type ClaimPrice = {
  monthlyUSD: number;
  /** `AWS EBS gp3 list price, EU (Frankfurt) (eu-central-1)`. */
  source: string;
  /** The day the price list was read. */
  asOf: string;
};

/** A volume's provisioned tier, from its StorageClass parameters. */
export type VolumeTier = {
  type?: string;
  iops?: number;
  throughputMiBps?: number;
};

/**
 * A model cache claim of the serving namespace as cluster-manager reads it —
 * a gp3 volume that outlives every pool and is billed every month it exists
 * (cluster-manager 0.17+ names what for; giantswarm/backstage#2493).
 */
export type CacheClaim = {
  namespace: string;
  name: string;
  /** `Pending` until a volume is bound, `Bound`, `Lost`. */
  phase?: string;
  /** The bound volume's name. */
  volume?: string;
  /** The zone the bound volume's node affinity names. */
  zone?: string;
  /** Why the claim could not be read as the person. */
  error?: string;
  /** The volume's size (`100Gi`) — what the claim is billed for. */
  capacity?: string;
  capacityGiB?: number;
  storageClass?: string;
  /** What the class provisions; absent with `tierNote` saying why it is not known. */
  tier?: VolumeTier;
  tierNote?: string;
  /** `Delete`: the volume goes with the claim; `Retain`: it stays, and is billed, until deleted by hand. */
  reclaimPolicy?: string;
  /** RFC3339: since when the claim stands. */
  created?: string;
  /** The monthly list price in the cluster's region; absent with `priceNote`. */
  price?: ClaimPrice;
  priceNote?: string;
  /** The claim the cluster's slice release mounts. */
  mounted?: boolean;
};

/**
 * `create_node_pool`'s word on the model cache of the slice it composed:
 * whether the predictors mount a claim, which, and what follows
 * (cluster-manager 0.15+, giantswarm/cluster-manager#65, #71).
 */
export type CacheSetting = {
  enabled: boolean;
  /** `namespace/name` of the claim the predictors mount; absent with the cache off. */
  claim?: string;
  /** Whether that claim exists already, or the connectivity chart creates it with the slice (cluster-manager 0.17+). */
  exists?: boolean;
  /** RFC3339: since when the claim stands, when it exists. */
  since?: string;
  /** The claim's size and tier — as read, or the chart's defaults — and its monthly list price; `priceNote` why there is none. */
  capacity?: string;
  tier?: string;
  monthlyPriceUSD?: number;
  priceSource?: string;
  priceAsOf?: string;
  priceNote?: string;
  note: string;
};

/** `create_node_pool` and `delete_node_pool`: the write, dry or real. */
export type NodePoolWriteResult = {
  cluster: string;
  namespace: string;
  pool: string;
  mode: WriteMode;
  dryRun: boolean;
  chartVersion?: string;
  kubernetesVersion?: string;
  controlPlaneVersion?: string;
  machineImage?: string;
  objects: ObjectAction[];
  /** The rendered manifests (a dry run, or an apply that reports them). */
  manifests?: Manifest[];
  gpuOperator?: ClusterComponent;
  operatorRow?: string;
  backend?: BackendRegistration;
  /** A delete that takes the cluster's operator release and backend with it. */
  lastPool?: boolean;
  /** The pool's sizes as composed (a create), smallest first. */
  sizes?: InstanceShape[];
  /** The cluster's serving presets against the sizes. */
  presetFit?: PresetFit;
  /** Presets the accelerator could serve but no size of the pool hosts, naming the size that would. */
  warnings?: string[];
  /**
   * The zones the pool's nodes are pinned to — the person's, or the model
   * cache's — and `zonesNote`, whose the pin is and what it means
   * (cluster-manager 0.12+, giantswarm/cluster-manager#59, #65, #79).
   */
  zones?: string[];
  zonesNote?: string;
  /** The model cache of the slice composed; absent when none was. */
  cache?: CacheSetting;
  cacheClaim?: CacheClaim | null;
  cacheClaims?: CacheClaim[] | null;
  /** `remove_model_cache`: the claims removed (or, dry-run, that would be), with their price. */
  removedClaims?: CacheClaim[] | null;
  /**
   * An apply that stopped writing to answer within the caller's deadline: the
   * objects it did not reach carry action `pending`; `nextStep` says to re-run
   * with the same arguments, the pending objects are written first.
   */
  partial?: boolean;
  nextStep?: string;
  /** The pull request of a write in mode `commit`. */
  commit?: ClusterManagerCommit;
};

/** A write in mode `commit`: the repository owning the organization. */
export type ClusterManagerCommit = GitOpsCommit;

/** `list_releases`: one Release CR of the installation. */
export type ClusterRelease = {
  /** `<provider>-<version>`. */
  name: string;
  provider: string;
  version: string;
  state: 'active' | 'deprecated' | 'wip' | 'preview' | string;
  date?: string;
  kubernetesVersion?: string;
  clusterChart?: string;
  releaseChart: {
    url: string;
    version: string;
    /** Whether the registry lists the tag; null when it cannot be read. */
    published: boolean | null;
    note?: string;
  };
  /** Whether `create_cluster` creates a cluster of it; `note` says why not. */
  offered: boolean;
  note?: string;
};

/** `list_releases`: the provider lines `create_cluster` offers, and the releases newest first per line. */
export type ClusterReleasesResult = {
  providers: string[];
  releases: ClusterRelease[];
  /** Why the installation offers what it does, where cluster-manager says. */
  note?: string;
};

/**
 * The provider lines a cluster can be created on: those with at least one
 * release `create_cluster` creates. `list_releases` names every line the
 * installation has Release CRs for, offered or not.
 */
export function offeredProviders(result: ClusterReleasesResult): string[] {
  return result.providers.filter(provider =>
    result.releases.some(
      release => release.provider === provider && release.offered,
    ),
  );
}

/**
 * Why no provider line can be used, in cluster-manager's words: the result's
 * note, else the notes of its releases, each once.
 */
export function noProviderReasons(result: ClusterReleasesResult): string[] {
  if (result.note) {
    return [result.note];
  }
  return [
    ...new Set(
      result.releases.flatMap(release => (release.note ? [release.note] : [])),
    ),
  ];
}

/** What the Create cluster dialog sends to `create_cluster`; the tool fills every default. */
export type CreateClusterInput = {
  organization: string;
  name: string;
  provider: string;
  release?: string;
  identity?: string;
  description?: string;
  values?: Record<string, unknown>;
};

export type DeleteClusterInput = {
  organization: string;
  name: string;
};

/** `create_cluster` and `delete_cluster`: the write's answer. */
export type ClusterWriteResult = NodePoolWriteResult & {
  /** The release a created cluster runs. */
  release?: string;
  /** The releases that go with a deleted cluster. */
  withCluster?: string[];
  /** The models served on a deleted cluster, or `modelsNote` why they cannot be told. */
  models?: string[];
  modelsNote?: string;
};

/**
 * A cluster name `create_cluster` takes: a DNS label of at most 20 characters
 * starting with a letter.
 */
export const CLUSTER_NAME_PATTERN = /^[a-z]([-a-z0-9]{0,18}[a-z0-9])?$/;

export function isValidClusterName(name: string): boolean {
  return CLUSTER_NAME_PATTERN.test(name);
}

/** What the dialog sends to `create_node_pool`; the tool fills every default. */
export type CreateNodePoolInput = {
  cluster: string;
  namespace?: string;
  name: string;
  accelerator?: string;
  sizes?: string[];
  maxGpus?: number;
  chartVersion?: string;
  /** The zones the nodes may launch in, any combination of the cluster's — every zone by default (the form's choice travels as such). */
  zones?: string[];
  /** Whether the pool's serving slice keeps a model cache claim: off until asked for (the form always says). */
  cache?: boolean;
};

export type DeleteNodePoolInput = {
  cluster: string;
  namespace?: string;
  name: string;
};

/** What the Remove cache dialog sends to `remove_model_cache`: every claim of the cluster, or the one named. */
export type RemoveModelCacheInput = {
  cluster: string;
  namespace?: string;
  claim?: string;
};

/**
 * The curated accelerators as the shipped `create_node_pool` schema enumerates
 * them — the fallback when the tool's schema cannot be read from muster.
 */
export const DEFAULT_ACCELERATORS: readonly string[] = [
  'nvidia-l4',
  'nvidia-a10g',
  'nvidia-t4',
  'nvidia-l40s',
];

/**
 * What an installation's `create_node_pool` takes, from its schema as muster
 * describes the tool: the curated accelerators, and the arguments it
 * declares — empty when the schema could not be read, so nothing is offered
 * that an older cluster-manager does not take.
 */
export type CreateNodePoolSchema = {
  accelerators: string[];
  arguments: string[];
};

/** The `zones` argument of `create_node_pool` (cluster-manager 0.13+). */
export const ZONES_ARGUMENT = 'zones';
/** The `cache` argument of `create_node_pool` (cluster-manager 0.15+). */
export const CACHE_ARGUMENT = 'cache';

/** Whether the installation's `create_node_pool` declares the argument. */
export function offersArgument(
  schema: CreateNodePoolSchema | undefined,
  argument: string,
): boolean {
  return schema?.arguments.includes(argument) ?? false;
}

/** The chart's pool-name pattern: five to twenty of `[a-z0-9-]`. */
export const POOL_NAME_PATTERN = /^[a-z0-9][-a-z0-9]{3,18}[a-z0-9]$/;

export function isValidPoolName(name: string): boolean {
  return POOL_NAME_PATTERN.test(name);
}

/** The zones named against the model cache: the claim at fault, its zone, the zones named and the ways out. */
export type CacheZoneRefusal = {
  claim?: CacheClaim;
  claimZone?: string;
  zones: string[];
  remedies: string[];
};

/** Several claims to choose from and none chosen for the person: the claims and the ways out. */
export type CacheClaimsRefusal = {
  claims: CacheClaim[];
  remedies: string[];
};

/**
 * `cache: false` while the cluster's slice runs with the cache on: the claim
 * the slice mounts (as read, when it exists), its name and the ways out —
 * leave the cache on, or remove it (giantswarm/cluster-manager#83).
 */
export type CacheOnRefusal = {
  claim?: CacheClaim;
  claimName: string;
  remedies: string[];
};

/**
 * A structured refusal of cluster-manager's, answered as a second text block
 * next to the message. `delete_node_pool` (cluster-manager 0.8.1+): the nodes
 * the pool still runs, the models served on the cluster to unload first
 * (none: something else holds the nodes), and the hint that explains the
 * wait. `create_node_pool` (0.15+): the zones named against the model cache
 * (`cacheZone`), or several claims and none chosen (`cacheClaims`), each with
 * the ways out.
 */
export type Refusal = {
  nodes: string[];
  models: string[];
  hint: string;
  cacheZone?: CacheZoneRefusal;
  cacheClaims?: CacheClaimsRefusal;
  cacheOn?: CacheOnRefusal;
};

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function cacheClaimOf(value: unknown): CacheClaim | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const claim = value as Record<string, unknown>;
  if (typeof claim.name !== 'string') {
    return undefined;
  }
  return {
    namespace: optionalString(claim.namespace) ?? '',
    name: claim.name,
    phase: optionalString(claim.phase),
    volume: optionalString(claim.volume),
    zone: optionalString(claim.zone),
    error: optionalString(claim.error),
    capacity: optionalString(claim.capacity),
    capacityGiB: optionalNumber(claim.capacityGiB),
    storageClass: optionalString(claim.storageClass),
    tier: tierOf(claim.tier),
    tierNote: optionalString(claim.tierNote),
    reclaimPolicy: optionalString(claim.reclaimPolicy),
    created: optionalString(claim.created),
    price: priceOf(claim.price),
    priceNote: optionalString(claim.priceNote),
    mounted: claim.mounted === true ? true : undefined,
  };
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function tierOf(value: unknown): VolumeTier | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const tier = value as Record<string, unknown>;
  return {
    type: optionalString(tier.type),
    iops: optionalNumber(tier.iops),
    throughputMiBps: optionalNumber(tier.throughputMiBps),
  };
}

function priceOf(value: unknown): ClaimPrice | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const price = value as Record<string, unknown>;
  const monthlyUSD = optionalNumber(price.monthlyUSD);
  return monthlyUSD === undefined
    ? undefined
    : {
        monthlyUSD,
        source: optionalString(price.source) ?? '',
        asOf: optionalString(price.asOf) ?? '',
      };
}

function cacheOnOf(value: unknown): CacheOnRefusal | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const block = value as Record<string, unknown>;
  return {
    claim: cacheClaimOf(block.claim),
    claimName: optionalString(block.claimName) ?? '',
    remedies: strings(block.remedies),
  };
}

function cacheZoneOf(value: unknown): CacheZoneRefusal | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const block = value as Record<string, unknown>;
  return {
    claim: cacheClaimOf(block.claim),
    claimZone: optionalString(block.claimZone),
    zones: strings(block.zones),
    remedies: strings(block.remedies),
  };
}

function cacheClaimsOf(value: unknown): CacheClaimsRefusal | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const block = value as Record<string, unknown>;
  const claims = Array.isArray(block.claims)
    ? block.claims
        .map(cacheClaimOf)
        .filter((claim): claim is CacheClaim => Boolean(claim))
    : [];
  return { claims, remedies: strings(block.remedies) };
}

/** The `refused` block among a tool error's further text blocks, if any. */
/** The first object a further text block of a tool error carries under `key`. */
function detailBlock(
  details: string[],
  key: string,
): Record<string, unknown> | undefined {
  for (const detail of details) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(detail);
    } catch {
      continue;
    }
    const block = (parsed as Record<string, unknown> | null)?.[key];
    if (block && typeof block === 'object') {
      return block as Record<string, unknown>;
    }
  }
  return undefined;
}

export function parseRefusal(details: string[]): Refusal | undefined {
  const block = detailBlock(details, 'refused');
  if (!block) {
    return undefined;
  }
  const cacheZone = cacheZoneOf(block.cacheZone);
  const cacheClaims = cacheClaimsOf(block.cacheClaims);
  const cacheOn = cacheOnOf(block.cacheOn);
  return {
    nodes: strings(block.nodes),
    models: strings(block.models),
    hint: typeof block.hint === 'string' ? block.hint : '',
    ...(cacheZone ? { cacheZone } : {}),
    ...(cacheClaims ? { cacheClaims } : {}),
    ...(cacheOn ? { cacheOn } : {}),
  };
}

/**
 * `delete_cluster`'s not-found answer: the cluster it looked for, and
 * `nothingLeft` once nothing of it is left, the removal complete.
 */
export type NotFound = {
  cluster: string;
  namespace: string;
  nothingLeft: boolean;
};

export function parseNotFound(details: string[]): NotFound | undefined {
  const block = detailBlock(details, 'notFound');
  if (!block) {
    return undefined;
  }
  return {
    cluster: optionalString(block.cluster) ?? '',
    namespace: optionalString(block.namespace) ?? '',
    nothingLeft: block.nothingLeft === true,
  };
}

/**
 * `model-serving/hf-cache (Bound in eu-central-1b)`: a claim and where it
 * stands, as cluster-manager words it.
 */
export function describeCacheClaim(claim: CacheClaim): string {
  let where = claim.phase ?? 'not Bound';
  if (claim.error) {
    where = 'not readable as you';
  } else if (claim.phase === 'Bound' && claim.zone) {
    where = `Bound in ${claim.zone}`;
  }
  return `${claim.namespace}/${claim.name} (${where})`;
}

/** `$27.37/month` — a claim's monthly list price; `undefined` without one. */
export function describeMonthlyPrice(
  price: Pick<ClaimPrice, 'monthlyUSD'> | undefined,
): string | undefined {
  return price === undefined
    ? undefined
    : `$${price.monthlyUSD.toFixed(2)}/month`;
}

/** `100 GiB gp3 at 500 MiB/s` — a claim's size and tier as far as they are known. */
export function describeClaimSize(
  claim: Pick<CacheClaim, 'capacity' | 'capacityGiB' | 'tier'>,
): string | undefined {
  if (!claim.capacity && claim.capacityGiB === undefined) {
    return undefined;
  }
  let size =
    claim.capacityGiB !== undefined
      ? `${trimNumber(claim.capacityGiB)} GiB`
      : claim.capacity!;
  if (claim.tier?.type) {
    size += ` ${claim.tier.type}`;
    if (claim.tier.throughputMiBps) {
      size += ` at ${claim.tier.throughputMiBps} MiB/s`;
    }
  }
  return size;
}

/**
 * The fine print of a claim's price: where it was read and when
 * (`AWS EBS gp3 list price, EU (Frankfurt) (eu-central-1), as of 2026-09-19`),
 * or why there is none.
 */
export function describePriceSource(
  claim: Pick<CacheClaim, 'price' | 'priceNote' | 'tierNote'>,
): string | undefined {
  if (claim.price) {
    return claim.price.asOf
      ? `${claim.price.source}, as of ${claim.price.asOf}`
      : claim.price.source;
  }
  return claim.priceNote ?? claim.tierNote;
}

/**
 * The claim the cache block of a dry run names, as far as its figures go:
 * `100Gi gp3, 500 MiB/s, 3000 IOPS`, its price and its source, existing or
 * projected from the chart.
 */
export function describeCacheSetting(setting: CacheSetting): {
  size?: string;
  price?: string;
  source?: string;
} {
  const size = [setting.capacity, setting.tier].filter(Boolean).join(' ');
  const price =
    setting.monthlyPriceUSD === undefined
      ? undefined
      : describeMonthlyPrice({ monthlyUSD: setting.monthlyPriceUSD });
  let source: string | undefined;
  if (setting.priceSource) {
    source = setting.priceAsOf
      ? `${setting.priceSource}, as of ${setting.priceAsOf}`
      : setting.priceSource;
  } else {
    source = setting.priceNote;
  }
  return { size: size || undefined, price, source };
}

/** A refusal cluster-manager answered, in its own words. */
export class ClusterManagerError extends Error {
  readonly name = 'ClusterManagerError';
  /** The structured refusal, when the answer carried one. */
  readonly refused?: Refusal;
  /** The structured not-found answer, when the answer carried one. */
  readonly notFound?: NotFound;

  constructor(
    message: string,
    refused?: Refusal,
    notFound?: NotFound,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.refused = refused;
    this.notFound = notFound;
  }
}

/**
 * The person's muster session holds no connection to cluster-manager yet (the
 * frontend counterpart of gs-node's `MusterServerNotConnectedError`).
 */
export class ClusterManagerNotConnectedError extends Error {
  readonly name = 'ClusterManagerNotConnectedError';

  /**
   * muster asked for the person's sign-in to the server (its 401 with
   * `server_sign_in_required`, kept as the cause), rather than answering
   * "not connected" some other way, which a sign-in may not fix.
   */
  get signInRequired(): boolean {
    return Boolean(musterSignInRequiredOf(this.cause));
  }
}

/**
 * Classifies what a tool call threw: muster's "not connected" answers become
 * {@link ClusterManagerNotConnectedError}; everything else is cluster-manager's
 * refusal or the apiserver's answer, kept verbatim as
 * {@link ClusterManagerError}.
 */
export function classifyClusterManagerError(error: unknown): Error {
  if (
    error instanceof ClusterManagerError ||
    error instanceof ClusterManagerNotConnectedError
  ) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  if (looksNotConnected(message)) {
    return new ClusterManagerNotConnectedError(message, { cause: error });
  }
  const details = toolErrorDetails(error);
  return new ClusterManagerError(
    message,
    parseRefusal(details),
    parseNotFound(details),
    { cause: error },
  );
}

export type NodePoolWriteFailure = {
  kind: 'refused' | 'not-connected' | 'error';
  message: string;
  /** The structured refusal (the nodes and models of a delete, the model cache of a create), when the answer carried one. */
  refused?: Refusal;
  /** `delete_cluster`'s not-found answer, when the answer carried one. */
  notFound?: NotFound;
  /**
   * A `not-connected` that is muster asking for the person's sign-in
   * (`ClusterManagerNotConnectedError.signInRequired`).
   */
  signInRequired?: boolean;
};

export function classifyNodePoolWriteFailure(
  error: unknown,
): NodePoolWriteFailure {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof ClusterManagerNotConnectedError) {
    return {
      kind: 'not-connected',
      message,
      signInRequired: error.signInRequired,
    };
  }
  return {
    kind: 'refused',
    message,
    refused: error instanceof ClusterManagerError ? error.refused : undefined,
    notFound: error instanceof ClusterManagerError ? error.notFound : undefined,
  };
}

/** Whether cluster-manager answered that nothing of the cluster is left: the removal is complete. */
export function isNothingLeft(
  failure: NodePoolWriteFailure | undefined,
): boolean {
  return failure?.notFound?.nothingLeft === true;
}

/** A manifest's file name in the review: `<kind>-<name>.yaml`. */
export function manifestFilename(manifest: Manifest): string {
  const kind = (manifest.kind ?? 'object').toLowerCase();
  const name = manifest.metadata?.name ?? 'unnamed';
  return `${kind}-${name}.yaml`;
}

/** The manifests of one composed release, grouped for the review. */
export type ReleaseGroup = {
  /** The release name (the HelmRelease's), or the object's name when alone. */
  name: string;
  /** What the group is: the pool, the GPU operator, the serving slice, … */
  role: 'pool' | 'gpu-operator' | 'agent-platform' | 'backend' | 'other';
  manifests: Manifest[];
};

/**
 * Groups a dry run's manifests by the release they belong to — the pool's
 * HelmRelease with its OCIRepository and values Secret, `<cluster>-gpu-operator`
 * when composed, `<cluster>-agent-platform` when composed, the kserve backend
 * registration — so the review reads as releases, not as a flat list.
 */
export function groupManifestsByRelease(
  result: Pick<NodePoolWriteResult, 'cluster' | 'pool' | 'manifests'>,
): ReleaseGroup[] {
  const groups = new Map<string, ReleaseGroup>();
  const poolRelease = `${result.cluster}-${result.pool}`;
  for (const manifest of result.manifests ?? []) {
    const name = manifest.metadata?.name ?? 'unnamed';
    const release = name.replace(/-values$/, '');
    let role: ReleaseGroup['role'] = 'other';
    if (release === poolRelease) {
      role = 'pool';
    } else if (release === `${result.cluster}-gpu-operator`) {
      role = 'gpu-operator';
    } else if (release === `${result.cluster}-agent-platform`) {
      role = 'agent-platform';
    } else if (
      manifest.kind === 'ConfigMap' &&
      release.startsWith('model-backend-')
    ) {
      role = 'backend';
    }
    const key = role === 'other' ? name : release;
    const group = groups.get(key) ?? { name: key, role, manifests: [] };
    group.manifests.push(manifest);
    groups.set(key, group);
  }
  return Array.from(groups.values());
}

/** How a release group is titled in the review. */
export function describeReleaseGroup(group: ReleaseGroup): string {
  switch (group.role) {
    case 'pool':
      return `${group.name} — the GPU node pool`;
    case 'gpu-operator':
      return `${group.name} — the GPU operator (none detected on the cluster)`;
    case 'agent-platform':
      return `${group.name} — model serving on this cluster`;
    case 'backend':
      return `${group.name} — the serving backend registered with model-manager`;
    default:
      return group.name;
  }
}

/** The pools cluster-manager owns: a pool with an owning HelmRelease. */
export function isManagedPool(pool: NodePool): boolean {
  return pool.ownerRelease !== null;
}

/**
 * The pool name as given to `create_node_pool`: cluster-manager names the
 * MachinePool `<cluster>-<name>`.
 */
export function poolNameOf(
  pool: Pick<NodePool, 'name'>,
  cluster: string,
): string {
  return pool.name.startsWith(`${cluster}-`)
    ? pool.name.slice(cluster.length + 1)
    : pool.name;
}

/** How a component's provider reads in a mark of the cluster list. */
const PROVIDER_LABEL: Record<string, string> = {
  chart: "the platform's release",
  'cluster-manager': 'cluster-manager',
  manual: 'by hand',
};

/** The provider of a detected component, for a mark in the cluster list. */
export function describeComponent(
  component: ClusterComponent | undefined,
  label: string,
): string {
  if (!component || !component.status || component.status === 'unknown') {
    const reason = component?.reason ? ` (${component.reason})` : '';
    return `${label}: unknown${reason}`;
  }
  if (component.status === 'absent') {
    return `${label}: absent`;
  }
  const provider = component.provider
    ? (PROVIDER_LABEL[component.provider] ?? component.provider)
    : 'present';
  return `${label}: ${provider}`;
}

/** The objects a partial apply left for the re-run. */
export function pendingObjects(
  result: Pick<NodePoolWriteResult, 'objects'>,
): ObjectAction[] {
  return result.objects.filter(object => object.action === PENDING_ACTION);
}

/** `3 CPU / 11.9 GiB usable` — what a predictor may request on a node of this size. */
export function describeUsable(shape: InstanceShape): string {
  return `${trimNumber(shape.usableVcpu)} CPU / ${trimNumber(
    shape.usableMemoryGiB,
  )} GiB usable`;
}

/** `1 × 24 GiB GPU`, `4 × 24 GiB GPUs`. */
export function describeGpus(
  shape: Pick<InstanceShape, 'gpus' | 'gpuMemoryGiB'>,
): string {
  return `${shape.gpus} × ${shape.gpuMemoryGiB} GiB GPU${shape.gpus === 1 ? '' : 's'}`;
}

/** `$1.01/h` — the node's on-demand price as cluster-manager lists it; `undefined` without one. */
export function describePrice(
  shape: Pick<InstanceShape, 'pricePerHourUSD'>,
): string | undefined {
  return shape.pricePerHourUSD === undefined
    ? undefined
    : `$${shape.pricePerHourUSD.toFixed(2)}/h`;
}

/** The cheapest of the chosen sizes that carries a price; `undefined` when none does. */
export function cheapestPriced(
  shapes: InstanceShape[],
  sizes: string[],
): InstanceShape | undefined {
  return shapes
    .filter(
      shape =>
        sizes.includes(shape.size) && shape.pricePerHourUSD !== undefined,
    )
    .sort((a, b) => a.pricePerHourUSD! - b.pricePerHourUSD!)[0];
}

/**
 * The fine print under the prices: every distinct source with its date
 * (`AWS EC2 on-demand Linux list price, EU (Frankfurt) (eu-central-1), as of 2026-09-17`).
 */
export function describePriceSources(shapes: InstanceShape[]): string[] {
  return [
    ...new Set(
      shapes
        .filter(shape => shape.priceSource)
        .map(shape =>
          shape.priceAsOf
            ? `${shape.priceSource}, as of ${shape.priceAsOf}`
            : shape.priceSource!,
        ),
    ),
  ];
}

/** The preset's name for people: `displayName`, or the preset's id from an older cluster-manager. */
export function presetLabel(
  fit: Pick<PresetSizeFit, 'preset' | 'displayName'>,
): string {
  return fit.displayName || fit.preset;
}

/** `4 CPU / 12Gi, 1 GPU, 9.6 GiB of GPU memory` — what the preset's predictor asks for. */
export function describePresetNeeds(fit: PresetSizeFit): string {
  const gpus = countNoun(fit.gpus, 'GPU');
  return `${fit.cpu} CPU / ${fit.memory}, ${gpus}, ${trimNumber(
    fit.gpuMemoryGiB,
  )} GiB of GPU memory`;
}

/** The fit of one preset by name. */
export function presetFitOf(
  fit: PresetFit | undefined,
  preset: string | undefined,
): PresetSizeFit | undefined {
  return preset
    ? fit?.presets?.find(candidate => candidate.preset === preset)
    : undefined;
}

/**
 * The sizes that host a preset: cluster-manager names the smallest, and the
 * sizes are listed smallest first, so every size from that one on hosts it.
 */
export function sizesHosting(
  shapes: InstanceShape[],
  fit: PresetSizeFit | undefined,
): string[] {
  const smallest = shapes.findIndex(shape => shape.size === fit?.size);
  return smallest < 0 ? [] : shapes.slice(smallest).map(shape => shape.size);
}

/**
 * The size cluster-manager says would host a preset none of the pool's sizes
 * does — `… — 2xlarge (8 vCPU / 32 GiB) would host it` at the end of a reason
 * or a warning.
 */
export function sizeThatWouldHost(
  text: string | undefined,
): string | undefined {
  return text?.match(/ — (\S+) \([^)]*\) would host it/)?.[1];
}

/**
 * Why Deploy is blocked: the preset the person wants to serve fits no size of
 * the pool as reviewed. Any other preset's warning stands out but does not
 * block.
 */
export function deployBlocker(
  review: Pick<NodePoolWriteResult, 'presetFit'> | undefined,
  preset: string | undefined,
): PresetSizeFit | undefined {
  const fit = presetFitOf(review?.presetFit, preset);
  return fit && !fit.size ? fit : undefined;
}

function trimNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}
