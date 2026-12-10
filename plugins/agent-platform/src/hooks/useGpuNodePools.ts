import { useMemo } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import {
  isAwaitingData,
  type PollingQuery,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  musterPollingOptions,
  useMusterPluginApi,
} from '@giantswarm/backstage-plugin-muster-react';

// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- GPU node pools and model hosting go through cluster-manager.
import { ClusterManagerClient } from '@giantswarm/backstage-plugin-cluster-manager';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- GPU node pools and model hosting go through cluster-manager.
import {
  clusterApiNote,
  isManagedPool,
  poolNameOf,
  type CacheClaim,
  type ManagedCluster,
  type NodePool,
} from '@giantswarm/backstage-plugin-cluster-manager';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- GPU node pools and model hosting go through cluster-manager.
import { musterClustersQueryKey } from '@giantswarm/backstage-plugin-cluster-manager';
import {
  gpuNodePoolsRefetchInterval,
  isPoolDeployInProgress,
} from '../lib/poolLifecycle';

/** One GPU node pool cluster-manager owns, as a row of the pools list. */
export type GpuNodePoolRow = {
  /** `<installation>/<cluster>/<pool>`, the table's row key. */
  id: string;
  installation: string;
  cluster: ManagedCluster;
  /** The pool name as given to `create_node_pool`. */
  poolName: string;
  pool: NodePool;
};

/**
 * One model cache claim of a cluster, as a row of the Model cache card: a
 * cluster keeps its claims after its last pool is gone, so the rows come from
 * every cluster `list_clusters` names, pool or not (giantswarm/backstage#2493).
 */
export type ModelCacheRow = {
  /** `<installation>/<cluster>/<claim>`, the row key. */
  id: string;
  installation: string;
  cluster: ManagedCluster;
  claim: CacheClaim;
};

/** What one installation's `list_clusters` → `list_node_pools` fan-out yields. */
type GpuNodePoolsOfInstallation = {
  rows: GpuNodePoolRow[];
  /** The model cache claims of every cluster listed, pool or not. */
  caches: ModelCacheRow[];
  /** The tool's note where the installation does not serve the Cluster API. */
  note?: string;
  /** Whether `list_clusters` named any cluster a pool could be added to. */
  hasClusters: boolean;
};

/**
 * Every GPU node pool cluster-manager owns across the installations that have
 * it: `list_clusters`, then `list_node_pools` for each cluster with a pool
 * release. One query per installation, all through the person's session. An
 * installation without the Cluster API contributes no rows and its note.
 */
export function useGpuNodePools(installations: string[]) {
  const queryClient = useQueryClient();
  const musterApi = useMusterPluginApi();
  const queries = useQueries({
    queries: installations.map(installation => {
      const queryKey = [
        ...musterClustersQueryKey(installation),
        'pools',
      ] as const;
      return {
        queryKey,
        enabled: Boolean(musterApi),
        queryFn: async (): Promise<GpuNodePoolsOfInstallation> => {
          const client = new ClusterManagerClient(musterApi!, installation);
          const { clusters, clusterApi } = await client.listClusters();
          const withPools = clusters.filter(
            cluster => cluster.poolReleases.length > 0,
          );
          const results = await Promise.all(
            withPools.map(cluster =>
              client.listNodePools(cluster.name, cluster.namespace),
            ),
          );
          const rows = results.flatMap((result, index) => {
            const cluster = withPools[index];
            return result.nodePools.filter(isManagedPool).map(pool => ({
              id: `${installation}/${cluster.name}/${pool.name}`,
              installation,
              cluster,
              poolName: poolNameOf(pool, cluster.name),
              pool,
            }));
          });
          const caches = clusters.flatMap(cluster =>
            (cluster.serving.readiness?.cacheClaims ?? []).map(claim => ({
              id: `${installation}/${cluster.name}/${claim.name}`,
              installation,
              cluster,
              claim,
            })),
          );
          // Agent-platform scope only (the GPU panel, model hosting): its noun.
          return {
            rows,
            caches,
            note: clusterApiNote(clusterApi, 'environment'),
            hasClusters: clusters.length > 0,
          };
        },
        staleTime: 30_000,
        // 10 s while a pool of the installation is unsettled, 60 s otherwise;
        // not after muster answered that the person is not signed in.
        //
        // From a hidden tab only while a pool is being deployed: the portal
        // calls its serve intent's `load_model` from the read that shows the
        // stack ready (`useServeIntentRunner`), and the person who deployed
        // one and switched tabs expects the model to load meanwhile, not when
        // they come back (giantswarm/backstage#2446). Read per render from the
        // cache, so it stops with the read that shows the pool settled.
        ...musterPollingOptions(
          (query: PollingQuery<GpuNodePoolsOfInstallation>) =>
            gpuNodePoolsRefetchInterval(query),
          {
            inBackground: isPoolDeployInProgress(
              queryClient.getQueryData<GpuNodePoolsOfInstallation>(queryKey)
                ?.rows,
            ),
          },
        ),
        retry: false,
      };
    }),
  });

  const rows = useMemo(
    () => queries.flatMap(query => query.data?.rows ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queries.map(query => query.dataUpdatedAt).join('|')],
  );
  const caches = useMemo(
    () => queries.flatMap(query => query.data?.caches ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queries.map(query => query.dataUpdatedAt).join('|')],
  );
  const notes = queries
    .map((query, index) =>
      query.data?.note
        ? { installation: installations[index], note: query.data.note }
        : undefined,
    )
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  // Installations that answered with no cluster at all: Add GPU node pool
  // has nothing to add to there.
  const clusterless = queries
    .map((query, index) =>
      query.data && !query.data.hasClusters ? installations[index] : undefined,
    )
    .filter((entry): entry is string => Boolean(entry));
  const errors = queries
    .map((query, index) =>
      query.error
        ? { installation: installations[index], error: query.error as Error }
        : undefined,
    )
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  return {
    rows,
    caches,
    notes,
    clusterless,
    errors,
    isLoading:
      Boolean(musterApi) && queries.some(query => isAwaitingData(query)),
  };
}
