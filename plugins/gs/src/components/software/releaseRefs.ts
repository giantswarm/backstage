import {
  App,
  HelmRelease,
  OCIRepository,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { findResourceByRef } from '../utils/findResourceByRef';
import {
  collectDeploymentData,
  type DeploymentData,
} from '../deployments/DeploymentsDataProvider/utils';
import { getWorkloadNamespace } from '../deployments/utils/getWorkloadIdentifiers';
import { appReleaseName, helmReleaseName } from './releaseNames';
import { releaseKey, type ReleaseRef } from './workloadAttribution';

/** A HelmRelease's OCIRepository among those given, where its chart comes from one. */
export function ociRepositoryOf(
  resource: App | HelmRelease,
  ociRepositories: OCIRepository[],
): OCIRepository | null {
  const chartRef = resource instanceof HelmRelease && resource.getChartRef();
  if (!chartRef || chartRef.kind !== 'OCIRepository') {
    return null;
  }
  return (
    findResourceByRef(ociRepositories, {
      installationName: resource.cluster,
      ...chartRef,
    }) ?? null
  );
}

/** An App or a HelmRelease as {@link attributeWorkloads} tells its workloads apart. */
export function releaseRefOf(
  resource: App | HelmRelease,
  data: DeploymentData,
): ReleaseRef {
  return {
    key: releaseKey({
      installationName: resource.cluster,
      kind: resource.getKind(),
      namespace: resource.getNamespace() ?? '',
      name: resource.getName(),
    }),
    installationName: resource.cluster,
    kind: resource.getKind(),
    name: resource.getName(),
    namespace: resource.getNamespace() ?? '',
    clusterName: data.clusterName,
    workloadNamespace: getWorkloadNamespace(resource),
    releaseName:
      resource instanceof App
        ? appReleaseName(resource, data.clusterName)
        : helmReleaseName(resource),
    chartName: data.chartName,
  };
}

/** {@link releaseRefOf}, its data collected as the Apps list collects it. */
export function releaseRefOfResource(
  resource: App | HelmRelease,
  ociRepositories: OCIRepository[],
): ReleaseRef {
  return releaseRefOf(
    resource,
    collectDeploymentData({
      deployment: resource,
      ociRepository: ociRepositoryOf(resource, ociRepositories),
      catalogEntitiesMap: {},
    }),
  );
}
