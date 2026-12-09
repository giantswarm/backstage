import {
  createContext,
  ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { FiltersData, useFilters } from '@giantswarm/backstage-plugin-ui-react';
import { clusterAccessStatusApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { useMutedInstallations } from '@giantswarm/backstage-plugin-gs-react';
import {
  getClusterKey,
  useControlPlanesForClusters,
  useProviderClustersForClusters,
  useProviderClusterIdentitiesForProviderClusters,
  useWorkerCapacity,
} from '../../hooks';
import {
  AppVersionFilter,
  KindFilter,
  KubernetesVersionFilter,
  LocationFilter,
  LabelFilter,
  OrganizationFilter,
  ProviderFilter,
  ReleaseVersionFilter,
  StatusFilter,
} from '../ClustersPage/filters/filters';
import {
  ClusterData,
  collectClusterAccessUpdates,
  collectClusterData,
  relatedReadFailuresOf,
  unlistedInstallationsOf,
} from './utils';
import { ClusterColumns } from '../ClustersTable/columns';
import {
  AWSClusterRoleIdentity,
  Cluster,
  isNotFoundError,
  useResources,
  useShowErrors,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { findResourceByRef } from '../../utils/findResourceByRef';

export type DefaultClusterFilters = {
  kind?: KindFilter;
  provider?: ProviderFilter;
  organization?: OrganizationFilter;
  releaseVersion?: ReleaseVersionFilter;
  kubernetesVersion?: KubernetesVersionFilter;
  appVersion?: AppVersionFilter;
  status?: StatusFilter;
  location?: LocationFilter;
  label?: LabelFilter;
};

export type ClustersData = FiltersData<DefaultClusterFilters> & {
  data: ClusterData[];
  filteredData: ClusterData[];
  isLoading: boolean;
  retry: () => void;
  visibleColumns: string[];
  setVisibleColumns: (columns: string[]) => void;
  setActiveInstallations: (installations: string[]) => void;
  /**
   * The installations whose cluster list could not be read, with why: an
   * error the page shows (not a rejection, not a 404 of an installation
   * without Cluster API). The classic page shows them through
   * `ErrorsProvider`; the shell's list names them in an alert.
   */
  unlistedInstallations: UnlistedInstallation[];
  /** Whether any installation's cluster list is still being read. */
  isReadingClusters: boolean;
  /** The installations whose cluster list was read. */
  answeredInstallations: string[];
  /**
   * Per installation, the related reads that failed there and why: the
   * control planes (Kubernetes version), the provider clusters (region, app
   * version) and their identities (account). Their columns stay empty there.
   */
  relatedReadFailures: Record<string, RelatedReadFailures>;
};

/** Which related reads failed on one installation, each with its reason. */
export type RelatedReadFailures = Partial<
  Record<'controlPlanes' | 'providerClusters' | 'identities', string>
>;

/** An installation whose clusters are not in the list, and why. */
export type UnlistedInstallation = {
  installation: string;
  reason: string;
};

const ClustersDataContext = createContext<ClustersData | undefined>(undefined);

export function useClustersData(): ClustersData {
  const value = useContext(ClustersDataContext);

  if (!value) {
    throw new Error('ClustersDataContext not available');
  }

  return value;
}

type ClustersDataProviderProps = {
  children: ReactNode;
  /**
   * The installations to read. Given, it replaces the installation picker's
   * `setActiveInstallations`, so the list reads them from its first render.
   */
  installations?: string[];
  /**
   * The columns shown, by `ClusterColumns` id. Given, it replaces
   * `setVisibleColumns`, so the related reads start with the first render.
   */
  columns?: string[];
};

export const ClustersDataProvider = ({
  children,
  installations,
  columns,
}: ClustersDataProviderProps) => {
  const [pickedInstallations, setActiveInstallations] = useState<string[]>([]);
  const activeInstallations = installations ?? pickedInstallations;
  const { filters, queryParameters, updateFilters } =
    useFilters<DefaultClusterFilters>();

  const [pickedColumns, setVisibleColumns] = useState<string[]>([]);
  const visibleColumns = columns ?? pickedColumns;

  const clusterAccessStatusApi = useApi(clusterAccessStatusApiRef);
  const muted = useMutedInstallations();

  const {
    resources: clusterResources,
    errors: clusterErrors,
    isLoading: isLoadingClusters,
    clustersData: clusterListResults,
    retry,
  } = useResources(activeInstallations, Cluster);

  const controlPlanesRequired = visibleColumns.includes(
    ClusterColumns.kubernetesVersion,
  );

  const { resources: controlPlaneResources, errors: controlPlaneErrors } =
    useControlPlanesForClusters(clusterResources, {
      enabled:
        controlPlanesRequired &&
        !isLoadingClusters &&
        clusterResources.length > 0,
    });

  const providerClustersRequired =
    visibleColumns.includes(ClusterColumns.appVersion) ||
    visibleColumns.includes(ClusterColumns.location) ||
    visibleColumns.includes(ClusterColumns.awsAccountId);

  const {
    resources: providerClusterResources,
    errors: providerClusterErrors,
    isLoading: isLoadingProviderClusters,
  } = useProviderClustersForClusters(clusterResources, {
    enabled:
      providerClustersRequired &&
      !isLoadingClusters &&
      clusterResources.length > 0,
  });

  const providerClusterIdentitiesRequired = visibleColumns.includes(
    ClusterColumns.awsAccountId,
  );

  const {
    resources: providerClusterIdentityResources,
    errors: providerClusterIdentityErrors,
  } = useProviderClusterIdentitiesForProviderClusters(
    providerClusterResources,
    {
      enabled:
        providerClusterIdentitiesRequired &&
        !isLoadingProviderClusters &&
        providerClusterResources.length > 0,
    },
  );

  const workerCapacityRequired =
    visibleColumns.includes(ClusterColumns.workerCpu) ||
    visibleColumns.includes(ClusterColumns.workerMemory);

  const { capacities: workerCapacities, errors: workerCapacityErrors } =
    // Not gated on the whole fleet's Cluster lists: the hook reads each
    // installation on its own, so the rows already shown get their figures.
    useWorkerCapacity(clusterResources, {
      enabled: workerCapacityRequired && clusterResources.length > 0,
    });

  // Only block the table while the primary cluster list has produced nothing
  // yet. Once any installation resolves, its rows render immediately and the
  // remaining (or hung, timed-out) installations resolve in the background --
  // a single unreachable MC no longer freezes the whole view. Secondary column
  // loads (control planes etc.) never gate the table.
  const isInitialClustersLoading =
    isLoadingClusters && clusterResources.length === 0;

  const errors = useMemo(() => {
    return [
      ...clusterErrors,
      ...controlPlaneErrors,
      ...providerClusterErrors,
      ...providerClusterIdentityErrors,
      ...workerCapacityErrors,
    ];
  }, [
    clusterErrors,
    controlPlaneErrors,
    providerClusterErrors,
    providerClusterIdentityErrors,
    workerCapacityErrors,
  ]);

  // A 404 (`NotFoundError`) means the installation doesn't serve the API
  // group at all — e.g. no Cluster API on a standalone installation with the
  // Clusters page enabled. That's an expected shape, rendered as an empty
  // cluster list, not an error banner.
  const displayErrors = useMemo(() => {
    return errors.filter(
      errorInfo =>
        errorInfo.type === 'incompatibility' ||
        (errorInfo.error.name !== 'RejectedError' &&
          !isNotFoundError(errorInfo)),
    );
  }, [errors]);

  useShowErrors(displayErrors);

  const unlistedInstallations = useMemo(
    () => unlistedInstallationsOf(clusterErrors),
    [clusterErrors],
  );

  const answeredInstallations = useMemo(
    () => [...new Set(clusterListResults.map(result => result.cluster))],
    [clusterListResults],
  );

  const relatedReadFailures = useMemo(
    () =>
      relatedReadFailuresOf({
        controlPlanes: controlPlaneErrors,
        providerClusters: providerClusterErrors,
        identities: providerClusterIdentityErrors,
      }),
    [controlPlaneErrors, providerClusterErrors, providerClusterIdentityErrors],
  );

  // Feed the sidebar cluster-access status: a cluster whose list resolved is
  // healthy; one whose request errored (e.g. timed out / unreachable) is
  // degraded with a reason. This surfaces "MC X isn't working" for non-auth
  // failures too (e.g. a DNS-broken MC), not just broker/auth errors.
  useEffect(() => {
    for (const update of collectClusterAccessUpdates(
      clusterListResults,
      clusterErrors,
      muted,
    )) {
      if (update.state === 'healthy') {
        clusterAccessStatusApi.recordHealthy(update.installation);
      } else {
        clusterAccessStatusApi.recordDegraded(
          update.installation,
          update.reason,
        );
      }
    }
  }, [clusterListResults, clusterErrors, clusterAccessStatusApi, muted]);

  const clustersData = useMemo(() => {
    return clusterResources.map(cluster => {
      let controlPlane = null;
      if (controlPlaneResources.length) {
        const controlPlaneRef = cluster.getControlPlaneRef();
        if (controlPlaneRef) {
          controlPlane = findResourceByRef(controlPlaneResources, {
            installationName: cluster.cluster,
            ...controlPlaneRef,
          });
        }
      }

      let providerCluster = null;
      if (providerClusterResources.length) {
        const infrastructureRef = cluster.getInfrastructureRef();
        if (infrastructureRef) {
          providerCluster = findResourceByRef(providerClusterResources, {
            installationName: cluster.cluster,
            ...infrastructureRef,
          });
        }
      }

      let awsClusterRoleIdentity: AWSClusterRoleIdentity | null = null;
      if (providerCluster && providerClusterIdentityResources.length) {
        const providerClusterIdentityRef = providerCluster.getIdentityRef();
        if (
          providerClusterIdentityRef &&
          providerClusterIdentityRef.kind === AWSClusterRoleIdentity.kind
        ) {
          awsClusterRoleIdentity = findResourceByRef(
            providerClusterIdentityResources,
            {
              installationName: providerCluster.cluster,
              ...providerClusterIdentityRef,
            },
          );
        }
      }

      return collectClusterData({
        installationName: cluster.cluster,
        cluster,
        controlPlane,
        providerCluster,
        awsClusterRoleIdentity,
        workerCapacity: workerCapacities.get(
          getClusterKey({
            installationName: cluster.cluster,
            namespace: cluster.getNamespace(),
            name: cluster.getName(),
          }),
        ),
      });
    });
  }, [
    clusterResources,
    controlPlaneResources,
    providerClusterResources,
    providerClusterIdentityResources,
    workerCapacities,
  ]);

  const contextValue: ClustersData = useMemo(() => {
    const appliedFilters = Object.values(filters).filter(filter =>
      Boolean(filter),
    );

    const filteredData = clustersData.filter(item => {
      return appliedFilters.every(filter => filter.filter(item));
    });

    return {
      data: clustersData,
      filteredData,
      isLoading: isInitialClustersLoading,
      retry,
      visibleColumns,
      setVisibleColumns,
      setActiveInstallations,
      unlistedInstallations,
      isReadingClusters: isLoadingClusters,
      answeredInstallations,
      relatedReadFailures,

      filters,
      queryParameters,
      updateFilters,
    };
  }, [
    clustersData,
    filters,
    isInitialClustersLoading,
    queryParameters,
    retry,
    unlistedInstallations,
    isLoadingClusters,
    answeredInstallations,
    relatedReadFailures,
    updateFilters,
    visibleColumns,
  ]);

  return (
    <ClustersDataContext.Provider value={contextValue}>
      {children}
    </ClustersDataContext.Provider>
  );
};
