// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- fixture MCP servers are muster's.
import type { FixtureMcpServer } from '@giantswarm/backstage-plugin-muster';

// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the fixture cluster-manager answers its tools.
import {
  CLUSTER_MANAGER_SERVER,
  CLUSTER_MANAGER_TOOLS,
} from '@giantswarm/backstage-plugin-cluster-manager';
import {
  FIXTURE_POOL_ACCELERATORS,
  modelHostingFixtureState,
  type ModelHostingFixtureState,
} from '../modelHostingFixtureState';
import {
  clusterCreationFixtureState,
  type ClusterCreationFixtureState,
} from '../clusterCreationFixtureState';
import {
  clusterDeletionFixtureState,
  type ClusterDeletionFixtureState,
} from '../clusterDeletionFixtureState';
import { asJson, text } from './jsonTools';

/**
 * `create_node_pool`'s schema as cluster-manager declares it, so the Add GPU
 * node pool form offers its accelerators, zones and model cache.
 */
const CREATE_NODE_POOL_SCHEMA = {
  type: 'object',
  properties: {
    cluster: { type: 'string' },
    namespace: { type: 'string' },
    name: { type: 'string', pattern: '^[a-z0-9][-a-z0-9]{3,18}[a-z0-9]$' },
    accelerator: {
      type: 'string',
      description:
        'Accelerator from the curated list; picks the EC2 instance family',
      enum: [...FIXTURE_POOL_ACCELERATORS],
      default: FIXTURE_POOL_ACCELERATORS[0],
    },
    sizes: { type: 'array', items: { type: 'string' } },
    maxGpus: { type: 'number', minimum: 1, default: 4 },
    chartVersion: { type: 'string' },
    zones: { type: 'array', items: { type: 'string' } },
    cache: { type: 'boolean', default: false },
    serving: { type: 'boolean', default: true },
    dryRun: { type: 'boolean', default: false },
    mode: { type: 'string', enum: ['apply', 'commit'] },
  },
  required: ['cluster', 'name'],
};

/**
 * How long creating and deleting a cluster's calls take: `list_releases`, a
 * dry run and a write.
 */
const CREATE_CLUSTER_MS = { releases: 1000, dryRun: 1000, write: 2000 };

/**
 * cluster-manager's tools in fixture mode, on `state` (the shared one by
 * default): the GPU clusters of the data set with their pools and model
 * cache, and the pools a person adds and removes, kept in memory until the
 * page reloads; and the releases and `create_cluster` of creating a cluster
 * (`creation`, see `ClusterCreationFixtureState`) and `delete_cluster`
 * (`deletion`, see `ClusterDeletionFixtureState`), which answer after
 * `createMs`, as real ones take a while.
 */
export function clusterManagerFixtureServer(
  state: () => ModelHostingFixtureState = modelHostingFixtureState,
  creation: () => ClusterCreationFixtureState = clusterCreationFixtureState,
  createMs = CREATE_CLUSTER_MS,
  deletion: () => ClusterDeletionFixtureState = clusterDeletionFixtureState,
): FixtureMcpServer {
  const tools: FixtureMcpServer['tools'] = {
    [CLUSTER_MANAGER_TOOLS.getInfo]: () => state().clusterManagerInfo(),
    [CLUSTER_MANAGER_TOOLS.listClusters]: (_, { installation }) =>
      state().listClusters(installation),
    [CLUSTER_MANAGER_TOOLS.listReleases]: (_, { installation }) =>
      creation().listReleases(installation),
    [CLUSTER_MANAGER_TOOLS.createCluster]: (args, { installation }) =>
      creation().createCluster(installation, args),
    [CLUSTER_MANAGER_TOOLS.deleteCluster]: (args, { installation }) =>
      deletion().deleteCluster(installation, args),
    [CLUSTER_MANAGER_TOOLS.listNodePools]: (args, { installation }) =>
      state().listNodePools(installation, {
        cluster: text(args, 'cluster'),
        ...(args.namespace !== undefined && {
          namespace: text(args, 'namespace'),
        }),
      }),
    [CLUSTER_MANAGER_TOOLS.createNodePool]: (args, { installation }) =>
      state().createNodePool(installation, args),
    [CLUSTER_MANAGER_TOOLS.deleteNodePool]: (args, { installation }) =>
      state().deleteNodePool(installation, args),
    [CLUSTER_MANAGER_TOOLS.removeModelCache]: (args, { installation }) =>
      state().removeModelCache(installation, args),
  };
  const answers = asJson(tools);
  const createCluster = answers[CLUSTER_MANAGER_TOOLS.createCluster];
  const listReleases = answers[CLUSTER_MANAGER_TOOLS.listReleases];
  const deleteCluster = answers[CLUSTER_MANAGER_TOOLS.deleteCluster];
  const after = (ms: number) =>
    new Promise(resolve => {
      setTimeout(resolve, ms);
    });
  return {
    server: CLUSTER_MANAGER_SERVER,
    tools: {
      ...answers,
      [CLUSTER_MANAGER_TOOLS.listReleases]: async (args, context) => {
        await after(createMs.releases);
        return listReleases(args, context);
      },
      [CLUSTER_MANAGER_TOOLS.createCluster]: async (args, context) => {
        await after(args.dryRun ? createMs.dryRun : createMs.write);
        return createCluster(args, context);
      },
      [CLUSTER_MANAGER_TOOLS.deleteCluster]: async (args, context) => {
        await after(args.dryRun ? createMs.dryRun : createMs.write);
        return deleteCluster(args, context);
      },
    },
    inputSchemas: {
      [CLUSTER_MANAGER_TOOLS.createNodePool]: CREATE_NODE_POOL_SCHEMA,
    },
  };
}

/** cluster-manager's tools in fixture mode. */
export const clusterManager: FixtureMcpServer = clusterManagerFixtureServer();
