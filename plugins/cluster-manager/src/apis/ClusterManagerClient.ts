import type {
  MusterApi,
  MusterCallOptions,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  MusterInputNotAcceptedError,
  portalSessionError,
  PortalSessionEndedError,
} from '@giantswarm/backstage-plugin-muster-react';

import {
  CLUSTER_MANAGER_TOOLS,
  DEFAULT_ACCELERATORS,
  classifyClusterManagerError,
  clusterManagerToolName,
  type ClusterManagerInfo,
  type ClusterManagerTool,
  type CreateNodePoolInput,
  type DeleteNodePoolInput,
  type RemoveModelCacheInput,
  type ClusterApiStatus,
  type ClusterReleasesResult,
  type ClusterWriteResult,
  type CreateClusterInput,
  type DeleteClusterInput,
  type ManagedCluster,
  type ManagedClustersResult,
  type NodePoolWriteResult,
  type NodePoolsResult,
  type WriteMode,
  type CreateNodePoolSchema,
} from '../lib/clusterManager';
import type {
  AppWriteResult,
  ChartDefaultValues,
  ChartValuesSchema,
  ChartVersions,
  DeployAppInput,
} from '../lib/appDeployments';

export type WriteOptions = {
  dryRun?: boolean;
  mode?: WriteMode;
};

/** `list_clusters`' answer, as the client reads it. */
export type ListClustersAnswer = {
  clusters?: ManagedCluster[] | null;
  clusterApi?: ClusterApiStatus;
};

/**
 * cluster-manager's tools on one installation, called as the signed-in person.
 *
 * The seam is the muster plugin's own client: `musterApi.callTool()` sends the
 * person's token for the installation's muster and muster runs the tool with
 * the person's own grant for the server — so the HelmRelease a create writes
 * names the person, not a ServiceAccount. No cluster-manager URL, no REST
 * client, no proxy route: the portal knows cluster-manager only as
 * `x_cluster-manager_<tool>` in muster.
 */
export class ClusterManagerClient {
  constructor(
    private readonly musterApi: MusterApi,
    readonly installation: string,
  ) {}

  private async call<T>(
    tool: ClusterManagerTool,
    args: Record<string, unknown>,
    options?: MusterCallOptions,
  ): Promise<T> {
    let result: unknown;
    try {
      result = await this.musterApi.callTool(
        clusterManagerToolName(tool),
        args,
        this.installation,
        ...(options ? [options] : []),
      );
    } catch (error) {
      // The person withheld muster's approval: the caller says so, not
      // muster's answer to the retry.
      if (error instanceof MusterInputNotAcceptedError) {
        throw error;
      }
      // The portal refusing the session token is said as that, never in its
      // words: nothing reached muster (`lib/portalSession.ts`).
      const ended = portalSessionError(error);
      throw ended instanceof PortalSessionEndedError
        ? ended
        : classifyClusterManagerError(error);
    }
    if (typeof result === 'string') {
      try {
        return JSON.parse(result) as T;
      } catch {
        throw new Error(
          `cluster-manager's ${tool} answered text, not JSON: ${result}`,
        );
      }
    }
    return result as T;
  }

  /** The version, the write modes offered (apply, commit) and the tool names. */
  getInfo(): Promise<ClusterManagerInfo> {
    return this.call<ClusterManagerInfo>(CLUSTER_MANAGER_TOOLS.getInfo, {});
  }

  /**
   * The installation's clusters with the marks the tool reports, and whether
   * the Cluster API is served at all (none listed where it is not).
   */
  async listClusters(): Promise<ManagedClustersResult> {
    const result = await this.call<ListClustersAnswer>(
      CLUSTER_MANAGER_TOOLS.listClusters,
      {},
    );
    return { clusters: result.clusters ?? [], clusterApi: result.clusterApi };
  }

  /**
   * `list_releases`: the installation's releases newest first per provider
   * line, `offered` where `create_cluster` creates a cluster of one, and the
   * provider lines it offers.
   */
  async listReleases(): Promise<ClusterReleasesResult> {
    const result = await this.call<Partial<ClusterReleasesResult>>(
      CLUSTER_MANAGER_TOOLS.listReleases,
      {},
    );
    return {
      providers: result.providers ?? [],
      releases: result.releases ?? [],
      ...(result.note && { note: result.note }),
    };
  }

  /**
   * `create_cluster`: with `dryRun` the rendered manifests (and, in mode
   * `commit`, the files and the repository) and nothing written; with
   * `mode: apply` the cluster's objects landed as the person; with
   * `mode: commit` a pull request as the person.
   */
  createCluster(
    input: CreateClusterInput,
    options: WriteOptions = {},
  ): Promise<ClusterWriteResult> {
    return this.call<ClusterWriteResult>(CLUSTER_MANAGER_TOOLS.createCluster, {
      ...compact(input),
      ...writeArgs(options),
    });
  }

  /**
   * `delete_cluster`: the same call twice — the first removes the cluster's
   * release, the second, once the cluster is gone, what its uninstall left;
   * `dryRun` lists what would go, or the refusal.
   */
  deleteCluster(
    input: DeleteClusterInput,
    options: WriteOptions = {},
  ): Promise<ClusterWriteResult> {
    return this.call<ClusterWriteResult>(CLUSTER_MANAGER_TOOLS.deleteCluster, {
      ...compact(input),
      ...writeArgs(options),
    });
  }

  /** The MachinePools of one cluster, with both Kubernetes versions. */
  listNodePools(cluster: string, namespace?: string): Promise<NodePoolsResult> {
    return this.call<NodePoolsResult>(CLUSTER_MANAGER_TOOLS.listNodePools, {
      cluster,
      ...(namespace ? { namespace } : {}),
    });
  }

  /**
   * `create_node_pool`: with `dryRun` the rendered manifests and nothing
   * written; with `mode: apply` the objects landed as the person; with
   * `mode: commit` a pull request as the person (once the server offers it).
   */
  createNodePool(
    input: CreateNodePoolInput,
    options: WriteOptions = {},
  ): Promise<NodePoolWriteResult> {
    return this.call<NodePoolWriteResult>(
      CLUSTER_MANAGER_TOOLS.createNodePool,
      {
        ...compact(input),
        ...writeArgs(options),
      },
    );
  }

  /**
   * `delete_node_pool`: refused while the pool runs nodes unless `force`; the
   * refusal names them. With the cluster's last pool the operator release
   * cluster-manager created and the registered backend go too.
   */
  deleteNodePool(
    input: DeleteNodePoolInput,
    options: WriteOptions & { force?: boolean } = {},
  ): Promise<NodePoolWriteResult> {
    return this.call<NodePoolWriteResult>(
      CLUSTER_MANAGER_TOOLS.deleteNodePool,
      {
        ...compact(input),
        ...writeArgs(options),
        ...(options.force ? { force: true } : {}),
      },
    );
  }

  /**
   * `remove_model_cache`: the cluster's model cache claims deleted as the
   * person — the slice release upgraded to serve without the cache first
   * where it runs with it on — or, with `claim`, the one named; refused while
   * a pod mounts a claim to be removed, the refusal naming the models to
   * unload first (cluster-manager 0.17+, giantswarm/cluster-manager#83).
   */
  removeModelCache(
    input: RemoveModelCacheInput,
    options: WriteOptions = {},
  ): Promise<NodePoolWriteResult> {
    return this.call<NodePoolWriteResult>(
      CLUSTER_MANAGER_TOOLS.removeModelCache,
      {
        ...compact(input),
        ...writeArgs(options),
      },
    );
  }

  /**
   * `list_chart_versions`: the chart's versions newest first, the newest
   * stable one named; pre-releases only with `includePrereleases`. Refused
   * for a registry not on cluster-manager's allow list.
   */
  async listChartVersions(
    chart: string,
    includePrereleases = false,
  ): Promise<ChartVersions> {
    const result = await this.call<Partial<ChartVersions>>(
      CLUSTER_MANAGER_TOOLS.listChartVersions,
      { chart, ...(includePrereleases ? { includePrereleases: true } : {}) },
    );
    return {
      chart: result.chart ?? chart,
      versions: result.versions ?? [],
      prereleases: result.prereleases ?? includePrereleases,
      ...(result.latestStable && { latestStable: result.latestStable }),
      ...(result.ignoredTags && { ignoredTags: result.ignoredTags }),
    };
  }

  /** `get_chart_default_values`: the `values.yaml` of one exact chart version. */
  async getChartDefaultValues(
    chart: string,
    version: string,
  ): Promise<ChartDefaultValues> {
    const result = await this.call<Partial<ChartDefaultValues>>(
      CLUSTER_MANAGER_TOOLS.getChartDefaultValues,
      { chart, version },
    );
    return {
      chart: result.chart ?? chart,
      version: result.version ?? version,
      hasValues: result.hasValues ?? false,
      values: result.values ?? '',
      ...(result.note && { note: result.note }),
    };
  }

  /**
   * `get_chart_values_schema`: the `values.schema.json` of one exact chart
   * version as shipped, and the chart's files it references.
   */
  async getChartValuesSchema(
    chart: string,
    version: string,
  ): Promise<ChartValuesSchema> {
    const result = await this.call<Partial<ChartValuesSchema>>(
      CLUSTER_MANAGER_TOOLS.getChartValuesSchema,
      { chart, version },
    );
    return {
      chart: result.chart ?? chart,
      version: result.version ?? version,
      hasSchema: result.hasSchema ?? false,
      compiles: result.compiles ?? false,
      ...(result.schema !== undefined && { schema: result.schema }),
      ...(result.refs && { refs: result.refs }),
      ...(result.note && { note: result.note }),
    };
  }

  /**
   * An app deployment's dry run in one mode: `check_app_deployment`, which
   * muster runs without asking, where `checkTool` says this cluster-manager
   * has it; else `deploy_app` with `dryRun`, which muster asks the person
   * for where the connector asks (`approvalPage`).
   */
  checkAppDeployment(
    input: DeployAppInput,
    mode: WriteMode,
    {
      checkTool,
      approvalPage,
    }: {
      checkTool: boolean;
      approvalPage?: MusterCallOptions['approvalPage'];
    },
  ): Promise<AppWriteResult> {
    const args = { ...compact(input), mode };
    if (checkTool) {
      return this.call<AppWriteResult>(
        CLUSTER_MANAGER_TOOLS.checkAppDeployment,
        args,
      );
    }
    return this.call<AppWriteResult>(
      CLUSTER_MANAGER_TOOLS.deployApp,
      { ...args, dryRun: true },
      { urlElicitation: true, approvalPage },
    );
  }

  /**
   * `deploy_app` as the person: the objects applied (`apply`), or the pull
   * request (`commit`). muster asks the person first where the connector
   * asks for the tool: `approvalPage` shows the request where they started
   * the call.
   */
  deployApp(
    input: DeployAppInput,
    mode: WriteMode,
    approvalPage?: MusterCallOptions['approvalPage'],
  ): Promise<AppWriteResult> {
    return this.call<AppWriteResult>(
      CLUSTER_MANAGER_TOOLS.deployApp,
      { ...compact(input), mode },
      { urlElicitation: true, approvalPage },
    );
  }

  /**
   * What this installation's `create_node_pool` takes, as muster describes
   * the tool: the curated accelerators (the `accelerator` enum, the shipped
   * list when the schema cannot be read) and the arguments it declares — so
   * the form offers only what the installation's cluster-manager takes
   * (`zones`, `cache`), and nothing at all of them when the schema cannot be
   * read.
   */
  async createNodePoolSchema(): Promise<CreateNodePoolSchema> {
    try {
      const detail = await this.musterApi.describeTool(
        clusterManagerToolName(CLUSTER_MANAGER_TOOLS.createNodePool),
        this.installation,
      );
      const schema = (detail as { inputSchema?: unknown })?.inputSchema as
        { properties?: Record<string, { enum?: unknown }> } | undefined;
      const properties = schema?.properties ?? {};
      const values = properties.accelerator?.enum;
      return {
        accelerators:
          Array.isArray(values) && values.every(v => typeof v === 'string')
            ? (values as string[])
            : [...DEFAULT_ACCELERATORS],
        arguments: Object.keys(properties),
      };
    } catch {
      // The schema is a convenience; the shipped list stands in, and no
      // argument the schema might have offered is assumed.
      return { accelerators: [...DEFAULT_ACCELERATORS], arguments: [] };
    }
  }
}

/** Only what the person set: an omitted argument keeps the tool's default. */
function compact<T extends Record<string, unknown>>(input: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(input).filter(
      ([, value]) =>
        value !== undefined &&
        value !== '' &&
        !(Array.isArray(value) && value.length === 0),
    ),
  ) as Partial<T>;
}

function writeArgs(options: WriteOptions): Record<string, unknown> {
  return {
    ...(options.dryRun ? { dryRun: true } : {}),
    mode: options.mode ?? 'apply',
  };
}
