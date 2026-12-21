import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import { FiltersData, useFilters } from '@giantswarm/backstage-plugin-ui-react';
import {
  useCatalogEntitiesForDeployments,
  useMimirWorkloads,
} from '../../hooks';
import {
  AppFilter,
  KindFilter,
  LabelFilter,
  NamespaceFilter,
  StatusFilter,
  TargetClusterFilter,
  TargetClusterKindFilter,
  VersionFilter,
} from '../DeploymentsPage/filters/filters';
import {
  collectDeploymentData,
  DeploymentData,
  findShownClusters,
  incompleteInstallationsOf,
} from './utils';
import { mergeWorkloads, workloadToDeploymentData } from './mimirUtils';
import { mergeReleaseWorkloads } from '../../software/mergeReleaseWorkloads';
import { releaseRefOf } from '../../software/releaseRefs';
import { SOFTWARE_STATUS_OPTIONS } from '../../software/softwareStatus';
import {
  App,
  HelmRelease,
  isNotFoundError,
  OCIRepository,
  useResources,
  useShowErrors,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { findHelmChartName } from '../utils/findHelmChartName';
import { findTargetClusterName } from '../utils/findTargetCluster';
import { findResourceByRef } from '../../utils/findResourceByRef';
import type { UnlistedInstallation } from '../../clusters/ClustersDataProvider';
import { unlistedInstallationsOf } from '../../clusters/ClustersDataProvider/utils';

export type DefaultDeploymentFilters = {
  app?: AppFilter;
  kind?: KindFilter;
  targetCluster?: TargetClusterFilter;
  targetClusterKind?: TargetClusterKindFilter;
  version?: VersionFilter;
  namespace?: NamespaceFilter;
  status?: StatusFilter;
  label?: LabelFilter;
};

export type DeploymentsData = FiltersData<DefaultDeploymentFilters> & {
  data: DeploymentData[];
  filteredData: DeploymentData[];
  isLoading: boolean;
  retry: () => void;
  setActiveInstallations: (installations: string[]) => void;
  /**
   * The installations whose Apps or HelmReleases could not be read, with
   * why: an installation that does not serve one of the API groups is not
   * among them.
   */
  unlistedInstallations: UnlistedInstallation[];
  /**
   * The installations whose OCIRepositories could not be read, with why,
   * leaving out those already unlisted: their HelmReleases of OCI charts are
   * listed without the chart's name, and so without the workloads matched by
   * it (replicas) and the catalog's component.
   */
  incompleteInstallations: UnlistedInstallation[];
};

const DeploymentsDataContext = createContext<DeploymentsData | undefined>(
  undefined,
);

export function useDeploymentsData(): DeploymentsData {
  const value = useContext(DeploymentsDataContext);

  if (!value) {
    throw new Error('DeploymentsDataContext not available');
  }

  return value;
}

type DeploymentsDataProviderProps = {
  deploymentNames?: string[];
  initialInstallations?: string[];
  /**
   * The installations to read. Given, it replaces the installation picker's
   * `setActiveInstallations`, so the list reads them from its first render,
   * and the filters stay out of the address: the list that passes them
   * filters on its own.
   */
  installations?: string[];
  clusterName?: string;
  /**
   * `software` for the Software section's Apps list: workloads matched to
   * Apps and HelmReleases by the rule an app's page shares
   * (`attributeWorkloads`), and statuses read as its pages read them
   * (`SOFTWARE_STATUS_OPTIONS`). By default, the classic pages' own:
   * `mergeWorkloads` and the status as they always read it.
   */
  variant?: 'software';
  children: ReactNode;
};

export const DeploymentsDataProvider = ({
  deploymentNames,
  initialInstallations,
  installations,
  clusterName,
  variant,
  children,
}: DeploymentsDataProviderProps) => {
  const [pickedInstallations, setActiveInstallations] = useState<string[]>(
    initialInstallations ?? [],
  );
  const activeInstallations = installations ?? pickedInstallations;

  const { filters, queryParameters, updateFilters } =
    useFilters<DefaultDeploymentFilters>({
      persistToURL:
        deploymentNames || clusterName || installations ? false : true,
    });

  const { catalogEntitiesMap } = useCatalogEntitiesForDeployments();

  const {
    resources: appResources,
    isLoading: isLoadingApps,
    errors: appErrors,
    retry: retryApps,
  } = useResources(activeInstallations, App);

  const {
    resources: helmReleaseResources,
    isLoading: isLoadingHelmReleases,
    errors: helmReleaseErrors,
    retry: retryHelmReleases,
  } = useResources(activeInstallations, HelmRelease);

  const {
    resources: ociRepositoryResources,
    isLoading: isLoadingOCIRepositories,
    errors: ociRepositoryErrors,
    retry: retryOCIRepositories,
  } = useResources(activeInstallations, OCIRepository);

  // The Mimir workload queries are scoped to the clusters this page shows:
  // the one cluster of a cluster's own deployments tab, otherwise each
  // installation's management cluster and the target clusters of its Apps and
  // HelmReleases, known once those lists have loaded (`undefined` until then).
  const clustersByInstallation = useMemo(() => {
    if (clusterName) {
      return Object.fromEntries(
        activeInstallations.map(installationName => [
          installationName,
          [clusterName],
        ]),
      );
    }
    if (isLoadingApps || isLoadingHelmReleases) {
      return undefined;
    }
    return findShownClusters(activeInstallations, [
      ...appResources,
      ...helmReleaseResources,
    ]);
  }, [
    activeInstallations,
    clusterName,
    isLoadingApps,
    isLoadingHelmReleases,
    appResources,
    helmReleaseResources,
  ]);

  const { workloads: mimirWorkloads, isLoading: isLoadingMimirWorkloads } =
    useMimirWorkloads({ clustersByInstallation });

  const isLoading =
    isLoadingApps ||
    isLoadingHelmReleases ||
    isLoadingOCIRepositories ||
    isLoadingMimirWorkloads;

  // A 404 (`NotFoundError`) means the resource's API group isn't served by
  // that installation — e.g. no app-platform or no kustomize-controller on a
  // standalone installation. That's an expected shape, rendered as an empty
  // resource set, not an error banner. Genuine failures are still reported.
  const errors = useMemo(() => {
    return [...appErrors, ...helmReleaseErrors, ...ociRepositoryErrors].filter(
      errorInfo => !isNotFoundError(errorInfo),
    );
  }, [appErrors, helmReleaseErrors, ociRepositoryErrors]);
  useShowErrors(errors);

  const unlistedInstallations = useMemo(
    () => unlistedInstallationsOf([...appErrors, ...helmReleaseErrors]),
    [appErrors, helmReleaseErrors],
  );
  const incompleteInstallations = useMemo(
    () => incompleteInstallationsOf(ociRepositoryErrors, unlistedInstallations),
    [ociRepositoryErrors, unlistedInstallations],
  );

  const retry = useCallback(() => {
    retryApps();
    retryHelmReleases();
    retryOCIRepositories();
  }, [retryApps, retryHelmReleases, retryOCIRepositories]);

  const deploymentsData: DeploymentData[] = useMemo(() => {
    if (isLoading) {
      return [];
    }

    const resources = [...appResources, ...helmReleaseResources];

    // Helper to find OCIRepository for a resource
    const findOciRepository = (resource: App | HelmRelease) => {
      if (!ociRepositoryResources.length) return null;

      const chartRef =
        resource instanceof HelmRelease && resource.getChartRef();
      if (chartRef && chartRef.kind === 'OCIRepository') {
        return findResourceByRef(ociRepositoryResources, {
          installationName: resource.cluster,
          ...chartRef,
        });
      }
      return null;
    };

    // The resource of each entry of k8sData, in its order.
    const k8sResources: (App | HelmRelease)[] = [];
    const k8sData = resources.reduce<DeploymentData[]>((acc, resource) => {
      const ociRepository = findOciRepository(resource);

      // If clusterName filter is active, check if resource targets this cluster
      if (clusterName) {
        const targetCluster = findTargetClusterName(resource);
        if (targetCluster !== clusterName) {
          return acc;
        }
      }

      // If deploymentNames filter is active, check if resource matches
      if (deploymentNames) {
        const chartName = findHelmChartName(resource, ociRepository);
        if (!chartName || !deploymentNames.includes(chartName)) {
          return acc;
        }
      }

      k8sResources.push(resource);
      acc.push(
        collectDeploymentData({
          deployment: resource,
          ociRepository,
          catalogEntitiesMap,
          ...(variant === 'software' && {
            statusOptions: SOFTWARE_STATUS_OPTIONS,
          }),
        }),
      );
      return acc;
    }, []);

    // Filter Mimir workloads by clusterName and deploymentNames (same as k8s resources above)
    const filteredMimirWorkloads = mimirWorkloads.filter(
      w =>
        (!deploymentNames || deploymentNames.includes(w.name)) &&
        (!clusterName || w.clusterName === clusterName),
    );

    // Merge Mimir workloads: enrich CRD entries with metrics, keep unmatched as standalone
    const mimirData = filteredMimirWorkloads.map(workloadToDeploymentData);

    if (variant === 'software') {
      return mergeReleaseWorkloads(
        k8sData.map((data, index) => ({
          data,
          ref: releaseRefOf(k8sResources[index], data),
        })),
        filteredMimirWorkloads,
        catalogEntitiesMap,
      );
    }
    return mergeWorkloads(k8sData, mimirData, catalogEntitiesMap);
  }, [
    variant,
    isLoading,
    appResources,
    helmReleaseResources,
    deploymentNames,
    clusterName,
    ociRepositoryResources,
    catalogEntitiesMap,
    mimirWorkloads,
  ]);

  const contextValue: DeploymentsData = useMemo(() => {
    const appliedFilters = Object.values(filters).filter(filter =>
      Boolean(filter),
    );

    const filteredData = deploymentsData.filter(item => {
      return appliedFilters.every(filter => filter.filter(item));
    });

    return {
      data: deploymentsData,
      filteredData: filteredData,
      isLoading,
      retry,
      setActiveInstallations,
      unlistedInstallations,
      incompleteInstallations,

      filters,
      queryParameters,
      updateFilters,
    };
  }, [
    deploymentsData,
    filters,
    incompleteInstallations,
    isLoading,
    queryParameters,
    retry,
    unlistedInstallations,
    updateFilters,
  ]);

  return (
    <DeploymentsDataContext.Provider value={contextValue}>
      {children}
    </DeploymentsDataContext.Provider>
  );
};
