import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useApi } from '@backstage/core-plugin-api';
import { catalogApiRef } from '@backstage/plugin-catalog-react';
import { useInstallations } from '@giantswarm/backstage-plugin-gs-react';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';

import { ClusterManagerClient } from '../apis/ClusterManagerClient';
import {
  deployableChartsOf,
  isRegistryNotAllowed,
  offersAppDeployment,
  type ChartVersions,
  type DeployableChart,
  type DeployableEntity,
} from '../lib/appDeployments';
import {
  musterChartVersionsQueryKey,
  musterClusterManagerInfoQueryKey,
} from '../lib/queryKeys';
import {
  useClusterManagerAvailability,
  useClusterManagerClient,
} from './useClusterManager';

/** One person's view through muster: kept out of every persisted query cache. */
const NOT_PERSISTED = { persist: false } as const;

/** The catalog entity of the Deploy flow, by its reference, with the charts it deploys. */
export function useDeployableEntity(entityRef: string | undefined) {
  const catalogApi = useApi(catalogApiRef);
  const { data, error, isPending, fetchStatus } = useQuery({
    queryKey: ['catalog', 'entity', entityRef ?? ''],
    enabled: Boolean(entityRef),
    queryFn: async () => (await catalogApi.getEntityByRef(entityRef!)) ?? null,
    staleTime: 60_000,
    retry: false,
  });
  const entity = (data ?? undefined) as
    (DeployableEntity & { kind?: string }) | undefined;
  const charts = useMemo(
    () => (entity ? deployableChartsOf(entity) : []),
    [entity],
  );
  return {
    entity,
    /** Read, and the catalog has no entity of that reference. */
    notFound: data === null,
    charts,
    isLoading: Boolean(entityRef) && isAwaitingData({ isPending, fetchStatus }),
    error: (error as Error) ?? null,
  };
}

export type AppDeploymentOffer = {
  /**
   * The installations that deploy the chart: their cluster-manager has the
   * app deployment tools and takes the chart's registry.
   */
  installations: string[];
  /**
   * The versions as the first of them lists them (stable ones): registries
   * are the same for every installation, only the allow list differs.
   */
  versions: ChartVersions | undefined;
  /** Still asking muster and cluster-manager. */
  isLoading: boolean;
  /**
   * The installations whose chart read failed for another reason than the
   * allow list, with the reason: not offered, and named.
   */
  failures: { installation: string; message: string }[];
};

/**
 * Where a chart can be deployed: the installations whose muster registers a
 * cluster-manager with the app deployment tools (`get_info`), and whose
 * cluster-manager reads the chart, its registry on the allow list
 * (`list_chart_versions`, refused otherwise). No installation, no Deploy.
 */
export function useAppDeploymentOffer(
  chart: DeployableChart | undefined,
): AppDeploymentOffer {
  const musterApi = useMusterPluginApi();
  const { installations } = useInstallations();
  const names = useMemo(
    () => installations.map(installation => installation.name),
    [installations],
  );
  const availability = useClusterManagerAvailability(names);
  const infos = useQueries({
    queries: availability.available.map(installation => ({
      queryKey: musterClusterManagerInfoQueryKey(installation),
      meta: NOT_PERSISTED,
      enabled: Boolean(musterApi),
      queryFn: () =>
        new ClusterManagerClient(musterApi!, installation).getInfo(),
      staleTime: 60_000,
      retry: false,
    })),
  });
  const deploying = availability.available.filter((_, index) =>
    offersAppDeployment(infos[index]?.data),
  );
  const probes = useQueries({
    queries: deploying.map(installation => ({
      queryKey: musterChartVersionsQueryKey(
        installation,
        chart?.url ?? '',
        false,
      ),
      meta: NOT_PERSISTED,
      enabled: Boolean(musterApi && chart),
      queryFn: () =>
        new ClusterManagerClient(musterApi!, installation).listChartVersions(
          chart!.url,
        ),
      staleTime: 5 * 60_000,
      retry: false,
    })),
  });
  const accepting = deploying.filter((_, index) => probes[index]?.data);
  const signature = accepting.join('|');
  const offered = useMemo(
    () => (signature ? signature.split('|') : []),
    [signature],
  );
  const failures = deploying.flatMap((installation, index) => {
    const failure = probes[index]?.error;
    return failure && !isRegistryNotAllowed(failure)
      ? [{ installation, message: (failure as Error).message }]
      : [];
  });
  const first = deploying.findIndex((_, index) => probes[index]?.data);
  return {
    installations: offered,
    versions: first >= 0 ? probes[first].data : undefined,
    failures,
    isLoading:
      Boolean(musterApi && chart) &&
      (availability.isLoading ||
        infos.some(query => isAwaitingData(query)) ||
        probes.some(query => isAwaitingData(query))),
  };
}

/**
 * `list_chart_versions` of the chart on an installation that takes it, with
 * pre-releases when asked: the Version step's list.
 */
export function useChartVersions(
  installation: string | undefined,
  chart: DeployableChart | undefined,
  includePrereleases: boolean,
) {
  const client = useClusterManagerClient(installation);
  const { data, error, isPending, fetchStatus, refetch } = useQuery({
    queryKey: musterChartVersionsQueryKey(
      installation ?? '',
      chart?.url ?? '',
      includePrereleases,
    ),
    meta: NOT_PERSISTED,
    enabled: Boolean(client && chart),
    queryFn: () => client!.listChartVersions(chart!.url, includePrereleases),
    staleTime: 5 * 60_000,
    retry: false,
  });
  return {
    versions: data,
    isLoading:
      Boolean(client && chart) && isAwaitingData({ isPending, fetchStatus }),
    error: (error as Error) ?? null,
    retry: () => void refetch(),
  };
}
