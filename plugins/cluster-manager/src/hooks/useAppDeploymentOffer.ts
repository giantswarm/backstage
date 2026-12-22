import { useCallback, useMemo } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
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
import { ClusterManagerNotConnectedError } from '../lib/clusterManager';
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
  /**
   * The installations that could not be read, so whether they deploy the
   * chart is unknown: not offered, and named with the reason.
   */
  failures: UnreadableInstallation[];
};

/**
 * An installation whose muster, cluster-manager or chart read failed for
 * another reason than the allow list or a sign-in.
 */
export type UnreadableInstallation = { installation: string; message: string };

/** One chart of the entity and where it can be deployed. */
export type ChartOffer = AppDeploymentOffer & { chart: DeployableChart };

/**
 * An installation whose cluster-manager the person is not signed in to (or
 * not connected to otherwise): whether it deploys a chart is unknown until
 * they are, since its allow list is read with their sign-in.
 */
export type ClusterManagerSignInNeeded = {
  installation: string;
  message: string;
  /** muster asked for the person's sign-in, rather than some other refusal. */
  signInRequired: boolean;
};

export type AppDeploymentOffers = {
  /** Each chart of the entity, in its order, with where it is deployed. */
  charts: ChartOffer[];
  /** The installations that may deploy a chart once the person signs in. */
  needsSignIn: ClusterManagerSignInNeeded[];
  /**
   * A chart is deployed somewhere, or may be: once the person signs in, or
   * in an installation that could not be read. The Deploy button shows, and
   * the flow opens on its steps. False only once every installation answered
   * that it deploys none.
   */
  mayDeploy: boolean;
  /** Still asking muster and cluster-manager. */
  isLoading: boolean;
  /** The person signed in to an installation's cluster-manager: ask it again. */
  refresh: (installation: string) => void;
  /** Reads the installations that could not be read again. */
  retry: () => void;
};

const EMPTY_OFFER: AppDeploymentOffer = {
  installations: [],
  versions: undefined,
  failures: [],
};

/** A chart's offer among `offers`, or none for a chart they do not name. */
export function chartOfferOf(
  offers: AppDeploymentOffers,
  chart: DeployableChart | undefined,
): AppDeploymentOffer {
  return offers.charts.find(o => o.chart.url === chart?.url) ?? EMPTY_OFFER;
}

/**
 * Where each of an entity's charts can be deployed: the installations whose
 * muster registers a cluster-manager with the app deployment tools
 * (`get_info`), and whose cluster-manager reads the chart, its registry on
 * the allow list (`list_chart_versions`, refused otherwise). An installation
 * whose cluster-manager the person is not signed in to is named in
 * `needsSignIn`: its allow list cannot be read without them. One that could
 * not be read at any of these is in each chart's `failures`, never taken for
 * one that deploys nothing.
 */
export function useAppDeploymentOffers(
  charts: DeployableChart[],
): AppDeploymentOffers {
  const musterApi = useMusterPluginApi();
  const queryClient = useQueryClient();
  const { installations, isLoading: isLoadingInstallations } =
    useInstallations();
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
  const pairs = charts.flatMap(chart =>
    deploying.map(installation => ({ chart, installation })),
  );
  const probes = useQueries({
    queries: pairs.map(({ chart, installation }) => ({
      queryKey: musterChartVersionsQueryKey(installation, chart.url, false),
      meta: NOT_PERSISTED,
      enabled: Boolean(musterApi),
      queryFn: () =>
        new ClusterManagerClient(musterApi!, installation).listChartVersions(
          chart.url,
        ),
      staleTime: 5 * 60_000,
      retry: false,
    })),
  });

  const needsSignIn: ClusterManagerSignInNeeded[] = [];
  const noteSignIn = (installation: string, error: unknown) => {
    if (
      error instanceof ClusterManagerNotConnectedError &&
      !needsSignIn.some(n => n.installation === installation)
    ) {
      needsSignIn.push({
        installation,
        message: error.message,
        signInRequired: error.signInRequired,
      });
    }
  };
  availability.available.forEach((installation, index) =>
    noteSignIn(installation, infos[index]?.error),
  );
  pairs.forEach(({ installation }, index) =>
    noteSignIn(installation, probes[index]?.error),
  );

  // What failed before any chart was read: the installation's muster (its
  // server list, or one the portal cannot reach), or `get_info`.
  const unreadable: UnreadableInstallation[] = names.flatMap(installation => {
    if (
      availability.presenceOf(installation) === 'unknown' &&
      availability.failedOf(installation)
    ) {
      return [
        {
          installation,
          message:
            availability.errorOf(installation)?.message ??
            'The portal cannot reach its muster.',
        },
      ];
    }
    const info = infos[availability.available.indexOf(installation)];
    return info?.error &&
      !info.data &&
      !(info.error instanceof ClusterManagerNotConnectedError)
      ? [{ installation, message: info.error.message }]
      : [];
  });

  const chartOffers: ChartOffer[] = charts.map(chart => {
    const answers = pairs.flatMap((pair, index) =>
      pair.chart.url === chart.url
        ? [{ installation: pair.installation, probe: probes[index] }]
        : [],
    );
    const accepting = answers.filter(a => a.probe?.data);
    return {
      chart,
      installations: accepting.map(a => a.installation),
      versions: accepting[0]?.probe.data,
      failures: [
        ...unreadable,
        ...answers.flatMap(({ installation, probe }) => {
          const failure = probe?.error;
          return failure &&
            !probe.data &&
            !isRegistryNotAllowed(failure) &&
            !(failure instanceof ClusterManagerNotConnectedError)
            ? [{ installation, message: (failure as Error).message }]
            : [];
        }),
      ],
    };
  });

  const refresh = useCallback(
    (installation: string) => {
      void queryClient.invalidateQueries({
        queryKey: musterClusterManagerInfoQueryKey(installation),
      });
      for (const chart of charts) {
        for (const prereleases of [false, true]) {
          void queryClient.invalidateQueries({
            queryKey: musterChartVersionsQueryKey(
              installation,
              chart.url,
              prereleases,
            ),
          });
        }
      }
    },
    [queryClient, charts],
  );

  const retry = () => {
    void availability.recheck();
    new Set(
      chartOffers.flatMap(o => o.failures.map(f => f.installation)),
    ).forEach(refresh);
  };

  return {
    charts: chartOffers,
    needsSignIn,
    mayDeploy:
      chartOffers.some(
        o => o.installations.length > 0 || o.failures.length > 0,
      ) || needsSignIn.length > 0,
    isLoading:
      Boolean(musterApi) &&
      charts.length > 0 &&
      (isLoadingInstallations ||
        availability.isLoading ||
        infos.some(query => isAwaitingData(query)) ||
        probes.some(query => isAwaitingData(query))),
    refresh,
    retry,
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
