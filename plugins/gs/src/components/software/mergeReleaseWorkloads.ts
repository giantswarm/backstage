import { Entity } from '@backstage/catalog-model';
import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import type { DeploymentData } from '../deployments/DeploymentsDataProvider/utils';
import { workloadToDeploymentData } from '../deployments/DeploymentsDataProvider/mimirUtils';
import { attributeWorkloads, type ReleaseRef } from './workloadAttribution';

/** A workload of its own, with the catalog component its name or its chart names. */
function withCatalogEntity(
  item: DeploymentData,
  catalogEntitiesMap: Record<string, Entity>,
): DeploymentData {
  const entity =
    catalogEntitiesMap[item.name] ??
    (item.kubeLabels?.['app.kubernetes.io/name']
      ? catalogEntitiesMap[item.kubeLabels['app.kubernetes.io/name']]
      : undefined);
  if (entity) {
    return { ...item, entity, app: entity.metadata.name };
  }
  return item;
}

/**
 * The Software section's merge: each App and HelmRelease with the
 * workloads {@link attributeWorkloads} gives it (their replicas summed), and
 * every workload no release claims as an app of its own; the same rule as
 * an app's page, so a workload is in one row only. The Deployments list
 * keeps its own `mergeWorkloads`.
 */
export function mergeReleaseWorkloads(
  releases: { data: DeploymentData; ref: ReleaseRef }[],
  workloads: MimirWorkload[],
  catalogEntitiesMap: Record<string, Entity>,
): DeploymentData[] {
  const { byRelease, unclaimed } = attributeWorkloads(
    releases.map(release => release.ref),
    workloads,
  );
  const merged = releases.map(({ data, ref }) => {
    const own = byRelease.get(ref.key);
    if (!own) {
      return data;
    }
    return {
      ...data,
      replicaStatus: {
        desired: own.reduce((sum, w) => sum + w.desiredReplicas, 0),
        ready: own.reduce((sum, w) => sum + w.readyReplicas, 0),
      },
      kubeLabels: own[0].kubeLabels,
      rawMetrics: own.flatMap(w => w.rawMetrics),
    };
  });
  return [
    ...merged,
    ...unclaimed.map(workload =>
      withCatalogEntity(workloadToDeploymentData(workload), catalogEntitiesMap),
    ),
  ];
}
