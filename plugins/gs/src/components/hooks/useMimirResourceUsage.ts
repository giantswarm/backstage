import { useMemo } from 'react';
import { type PodSelection, selectPods } from './podSelection';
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
) {
  const labelSelector = `cluster_id="${clusterName}",namespace="${namespace}",pod=~"${deploymentName}-.*",container!=""`;
  return {
    cpuUsageQuery: `sum(rate(${ContainerCpuUsageSecondsTotal.name}{${labelSelector}}[5m]))`,
    memoryUsageQuery: `sum(avg_over_time(${ContainerMemoryWorkingSetBytes.name}{${labelSelector}}[5m]))`,
    requestsQuery: `sum by (resource)(${KubePodContainerResourceRequests.name}{${labelSelector},resource=~"cpu|memory"})`,
    limitsQuery: `sum by (resource)(${KubePodContainerResourceLimits.name}{${labelSelector},resource=~"cpu|memory"})`,
  };
}

/**
 * The same queries for the pods a selection names ({@link PodSelection}),
 * joined on their owners or matched by name, for the Software section's
 * pages; the classic pages keep {@link resourceUsageQueries}.
 */
export function resourceUsageQueriesOfPods(
  clusterName: string | undefined,
  namespace: string,
  pods: PodSelection,
) {
  const labelSelector = `cluster_id="${clusterName}",namespace="${namespace}",container!=""`;
  const of = (select: (extra: string) => string) => selectPods(pods, select);
  return {
    cpuUsageQuery: `sum(${of(extra => `rate(${ContainerCpuUsageSecondsTotal.name}{${labelSelector}${extra}}[5m])`)})`,
    memoryUsageQuery: `sum(${of(extra => `avg_over_time(${ContainerMemoryWorkingSetBytes.name}{${labelSelector}${extra}}[5m])`)})`,
    requestsQuery: `sum by (resource)(${of(extra => `${KubePodContainerResourceRequests.name}{${labelSelector},resource=~"cpu|memory"${extra}}`)})`,
    limitsQuery: `sum by (resource)(${of(extra => `${KubePodContainerResourceLimits.name}{${labelSelector},resource=~"cpu|memory"${extra}}`)})`,
  };
}

export function useMimirResourceUsage(options: {
  installationName: string;
  clusterName: string | undefined;
  namespace: string;
  deploymentName: string;
  /**
   * The pods to ask about, for the Software section's pages; by default,
   * as the classic pages ask, any pod named `<deploymentName>-…`.
   */
  pods?: PodSelection;
  refetchInterval?: number | false;
  enabled?: boolean;
}): MimirResourceUsage {
  const {
    installationName,
    clusterName,
    namespace,
    deploymentName,
    pods,
    refetchInterval,
    enabled = true,
  } = options;

  const isEnabled = Boolean(
    enabled && clusterName && namespace && deploymentName,
  );
  const { cpuUsageQuery, memoryUsageQuery, requestsQuery, limitsQuery } = pods
    ? resourceUsageQueriesOfPods(clusterName, namespace, pods)
    : resourceUsageQueries(clusterName, namespace, deploymentName);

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
