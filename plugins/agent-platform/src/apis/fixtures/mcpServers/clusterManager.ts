import type { FixtureMcpServer } from '@giantswarm/backstage-plugin-muster-react';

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
import {
  appDeploymentFixtureState,
  NO_APP_DEPLOYMENT_INSTALLATION,
  type AppDeploymentFixtureState,
} from '../appDeploymentFixtureState';
import { asJson, text } from './jsonTools';

/** The tools of app deployments, which cluster-manager 0.41 added. */
const APP_DEPLOYMENT_TOOLS: readonly string[] = [
  CLUSTER_MANAGER_TOOLS.listChartVersions,
  CLUSTER_MANAGER_TOOLS.getChartDefaultValues,
  CLUSTER_MANAGER_TOOLS.getChartValuesSchema,
  CLUSTER_MANAGER_TOOLS.checkAppDeployment,
  CLUSTER_MANAGER_TOOLS.deployApp,
];

/** The tools an installation's cluster-manager does not have. */
function unservedOn(installation: string): readonly string[] {
  return installation === NO_APP_DEPLOYMENT_INSTALLATION
    ? APP_DEPLOYMENT_TOOLS
    : [];
}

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

/** How long a chart read takes: the registry is asked. */
const CHART_READ_MS = 600;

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
  apps: () => AppDeploymentFixtureState = appDeploymentFixtureState,
): FixtureMcpServer {
  const tools: FixtureMcpServer['tools'] = {
    [CLUSTER_MANAGER_TOOLS.getInfo]: (_, { installation }) => {
      const info = state().clusterManagerInfo();
      const unserved = unservedOn(installation);
      return {
        ...info,
        tools: info.tools?.filter(tool => !unserved.includes(tool)),
        modes: {
          ...info.modes,
          commitTools: info.modes?.commitTools?.filter(
            tool => !unserved.includes(tool),
          ),
        },
      };
    },
    [CLUSTER_MANAGER_TOOLS.listChartVersions]: args =>
      apps().listChartVersions(args),
    [CLUSTER_MANAGER_TOOLS.getChartDefaultValues]: args =>
      apps().getChartDefaultValues(args),
    [CLUSTER_MANAGER_TOOLS.getChartValuesSchema]: args =>
      apps().getChartValuesSchema(args),
    [CLUSTER_MANAGER_TOOLS.checkAppDeployment]: (args, { installation }) =>
      apps().deployApp(installation, args, true),
    [CLUSTER_MANAGER_TOOLS.deployApp]: (args, { installation }) =>
      apps().deployApp(installation, args),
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
  const chartReads = Object.fromEntries(
    [
      CLUSTER_MANAGER_TOOLS.listChartVersions,
      CLUSTER_MANAGER_TOOLS.getChartDefaultValues,
      CLUSTER_MANAGER_TOOLS.getChartValuesSchema,
    ].map((tool): [string, FixtureMcpServer['tools'][string]] => [
      tool,
      async (args, context) => {
        await after(Math.min(CHART_READ_MS, createMs.releases));
        return answers[tool](args, context);
      },
    ]),
  );
  const checkAppDeployment = answers[CLUSTER_MANAGER_TOOLS.checkAppDeployment];
  const deployApp = answers[CLUSTER_MANAGER_TOOLS.deployApp];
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
      ...chartReads,
      [CLUSTER_MANAGER_TOOLS.checkAppDeployment]: async (args, context) => {
        await after(createMs.dryRun);
        return checkAppDeployment(args, context);
      },
      [CLUSTER_MANAGER_TOOLS.deployApp]: async (args, context) => {
        await after(args.dryRun ? createMs.dryRun : createMs.write);
        return deployApp(args, context);
      },
    },
    unservedTools: unservedOn,
    // As the chart's approval settings: muster asks the person before a
    // write; the check tool, a dry run, is allowed.
    asks: [CLUSTER_MANAGER_TOOLS.deployApp, 'delete_app_deployment'],
    writeOnly: ['secretValues', 'registryUsername', 'registryPassword'],
    inputSchemas: {
      [CLUSTER_MANAGER_TOOLS.createNodePool]: CREATE_NODE_POOL_SCHEMA,
    },
  };
}

/** cluster-manager's tools in fixture mode. */
export const clusterManager: FixtureMcpServer = clusterManagerFixtureServer();
