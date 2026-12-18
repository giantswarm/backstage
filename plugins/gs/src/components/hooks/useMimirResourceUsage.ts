import { useMemo } from 'react';
import {
  useMimirQuery,
  MimirQueryResponse,
} from '@giantswarm/backstage-plugin-gs-react';
import {
  ContainerCpuUsageSecondsTotal,
  ContainerMemoryWorkingSetBytes,
  KubePodContainerResourceRequests,
  KubePodContainerResourceLimits,
} from '@giantswarm/backstage-plugin-gs-common';

function extractScalar(
  response: MimirQueryResponse | undefined,
): number | undefined {
  const sample = response?.data?.result?.[0];
  if (!sample) return undefined;
  const raw = sample.value?.[1];
  if (raw === undefined) return undefined;
  const n = parseFloat(raw);
  return isNaN(n) ? undefined : n;
}

/**
 * Extracts a scalar value from a vector result that has been grouped by `resource`,
 * matching the given resource label (e.g. "cpu" or "memory").
 */
function extractScalarByResource(
  response: MimirQueryResponse | undefined,
  resource: string,
): number | undefined {
  const sample = response?.data?.result?.find(
    r => r.metric.resource === resource,
  );
  if (!sample) return undefined;
  const raw = sample.value?.[1];
  if (raw === undefined) return undefined;
  const n = parseFloat(raw);
  return isNaN(n) ? undefined : n;
}

export interface MimirResourceUsage {
  cpuUsage: number | undefined;
  cpuRequests: number | undefined;
  cpuLimits: number | undefined;
  memoryUsage: number | undefined;
  memoryRequests: number | undefined;
  memoryLimits: number | undefined;
  isLoading: boolean;
  error: Error | null;
}

/** The queries behind {@link useMimirResourceUsage}, for one deployment. */
export function resourceUsageQueries(
  clusterName: string | undefined,
  namespace: string,
  deploymentName: string,
  /** A regex for the pods' names; any pod named `<deploymentName>-…` by default. */
  podPattern?: string,
) {
  const labelSelector = `cluster_id="${clusterName}",namespace="${namespace}",pod=~"${podPattern ?? `${deploymentName}-.*`}",container!=""`;
  return {
    cpuUsageQuery: `sum(rate(${ContainerCpuUsageSecondsTotal.name}{${labelSelector}}[5m]))`,
    memoryUsageQuery: `sum(avg_over_time(${ContainerMemoryWorkingSetBytes.name}{${labelSelector}}[5m]))`,
    requestsQuery: `sum by (resource)(${KubePodContainerResourceRequests.name}{${labelSelector},resource=~"cpu|memory"})`,
    limitsQuery: `sum by (resource)(${KubePodContainerResourceLimits.name}{${labelSelector},resource=~"cpu|memory"})`,
  };
}

export function useMimirResourceUsage(options: {
  installationName: string;
  clusterName: string | undefined;
  namespace: string;
  deploymentName: string;
  /** A regex for the pods' names; any pod named `<deploymentName>-…` by default. */
  podPattern?: string;
  refetchInterval?: number | false;
  enabled?: boolean;
}): MimirResourceUsage {
  const {
    installationName,
    clusterName,
    namespace,
    deploymentName,
    podPattern,
    refetchInterval,
    enabled = true,
  } = options;

  const isEnabled = Boolean(
    enabled && clusterName && namespace && deploymentName,
  );
  const { cpuUsageQuery, memoryUsageQuery, requestsQuery, limitsQuery } =
    resourceUsageQueries(clusterName, namespace, deploymentName, podPattern);

  const {
    data: cpuUsageData,
    isLoading: cpuUsageLoading,
    error: cpuUsageError,
  } = useMimirQuery({
    installationName,
    query: cpuUsageQuery,
    enabled: isEnabled,
    refetchInterval,
  });

  const {
    data: memoryUsageData,
    isLoading: memoryUsageLoading,
    error: memoryUsageError,
  } = useMimirQuery({
    installationName,
    query: memoryUsageQuery,
    enabled: isEnabled,
    refetchInterval,
  });

  const {
    data: requestsData,
    isLoading: requestsLoading,
    error: requestsError,
  } = useMimirQuery({
    installationName,
    query: requestsQuery,
    enabled: isEnabled,
    refetchInterval,
  });

  const { data: limitsData, isLoading: limitsLoading } = useMimirQuery({
    installationName,
    query: limitsQuery,
    enabled: isEnabled,
    refetchInterval,
  });

  return useMemo(
    () => ({
      cpuUsage: extractScalar(cpuUsageData),
      cpuRequests: extractScalarByResource(requestsData, 'cpu'),
      cpuLimits: extractScalarByResource(limitsData, 'cpu'),
      memoryUsage: extractScalar(memoryUsageData),
      memoryRequests: extractScalarByResource(requestsData, 'memory'),
      memoryLimits: extractScalarByResource(limitsData, 'memory'),
      isLoading:
        cpuUsageLoading ||
        memoryUsageLoading ||
        requestsLoading ||
        limitsLoading,
      error: cpuUsageError || memoryUsageError || requestsError,
    }),
    [
      cpuUsageData,
      memoryUsageData,
      requestsData,
      limitsData,
      cpuUsageLoading,
      memoryUsageLoading,
      requestsLoading,
      limitsLoading,
      cpuUsageError,
      memoryUsageError,
      requestsError,
    ],
  );
}
