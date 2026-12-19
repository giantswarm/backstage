import { useMemo } from 'react';
import { type PodSelection, selectPods } from './podSelection';
import {
  useMimirQuery,
  MimirQueryResponse,
} from '@giantswarm/backstage-plugin-gs-react';
import {
  KubePodContainerStatusWaitingReason,
  KubePodContainerStatusTerminatedReason,
  KubePodContainerStatusRestartsTotal,
  KubePodStatusPhase,
  KubeDeploymentStatusCondition,
} from '@giantswarm/backstage-plugin-gs-common';

export interface WorkloadDiagnostics {
  waitingReasons: { pod: string; container: string; reason: string }[];
  terminatedReasons: { pod: string; container: string; reason: string }[];
  restarts: { container: string; count: number }[];
  podPhases: { phase: string; count: number }[];
  conditions: { condition: string; status: string }[];
  isLoading: boolean;
  error: Error | null;
}

function extractReasons(
  response: MimirQueryResponse | undefined,
  reasonLabel: string,
): { pod: string; container: string; reason: string }[] {
  const results = response?.data?.result;
  if (!results) return [];

  return results.map(sample => ({
    pod: sample.metric.pod ?? '',
    container: sample.metric.container ?? '',
    reason: sample.metric[reasonLabel] ?? '',
  }));
}

function extractRestarts(
  response: MimirQueryResponse | undefined,
): { container: string; count: number }[] {
  const results = response?.data?.result;
  if (!results) return [];

  return results
    .map(sample => ({
      container: sample.metric.container ?? '',
      count: parseFloat(sample.value[1]),
    }))
    .filter(r => !isNaN(r.count) && r.count > 0);
}

function extractPodPhases(
  response: MimirQueryResponse | undefined,
): { phase: string; count: number }[] {
  const results = response?.data?.result;
  if (!results) return [];

  return results
    .map(sample => ({
      phase: sample.metric.phase ?? '',
      count: parseFloat(sample.value[1]),
    }))
    .filter(r => !isNaN(r.count) && r.count > 0);
}

function extractConditions(
  response: MimirQueryResponse | undefined,
): { condition: string; status: string }[] {
  const results = response?.data?.result;
  if (!results) return [];

  return results.map(sample => ({
    condition: sample.metric.condition ?? '',
    status: sample.metric.status ?? '',
  }));
}

/** The queries behind {@link useMimirWorkloadDiagnostics}, for one workload. */
export function workloadDiagnosticsQueries(
  clusterName: string | undefined,
  namespace: string | undefined,
  name: string,
) {
  const podSelector = `cluster_id="${clusterName}",namespace="${namespace}",pod=~"${name}-.*"`;
  return {
    waitingQuery: `${KubePodContainerStatusWaitingReason.name}{${podSelector}} == 1`,
    terminatedQuery: `${KubePodContainerStatusTerminatedReason.name}{${podSelector}} == 1`,
    restartsQuery: `sum by (container) (${KubePodContainerStatusRestartsTotal.name}{${podSelector}})`,
    phasesQuery: `count by (phase) (${KubePodStatusPhase.name}{${podSelector}} == 1)`,
    conditionsQuery: `${KubeDeploymentStatusCondition.name}{cluster_id="${clusterName}",namespace="${namespace}",deployment="${name}"} == 1`,
  };
}

/**
 * The same queries for the pods a selection names ({@link PodSelection}),
 * joined on their owners or matched by name, for the Software section's
 * pages; the classic pages keep {@link workloadDiagnosticsQueries}.
 */
export function workloadDiagnosticsQueriesOfPods(
  clusterName: string | undefined,
  namespace: string | undefined,
  name: string,
  pods: PodSelection,
) {
  const scope = `cluster_id="${clusterName}",namespace="${namespace}"`;
  const of = (select: (extra: string) => string) => selectPods(pods, select);
  return {
    waitingQuery: of(
      extra =>
        `${KubePodContainerStatusWaitingReason.name}{${scope}${extra}} == 1`,
    ),
    terminatedQuery: of(
      extra =>
        `${KubePodContainerStatusTerminatedReason.name}{${scope}${extra}} == 1`,
    ),
    restartsQuery: `sum by (container) (${of(extra => `${KubePodContainerStatusRestartsTotal.name}{${scope}${extra}}`)})`,
    phasesQuery: `count by (phase) (${of(extra => `${KubePodStatusPhase.name}{${scope}${extra}} == 1`)})`,
    conditionsQuery: `${KubeDeploymentStatusCondition.name}{cluster_id="${clusterName}",namespace="${namespace}",deployment="${name}"} == 1`,
  };
}

export function useMimirWorkloadDiagnostics(options: {
  installationName: string;
  clusterName: string | undefined;
  namespace: string | undefined;
  name: string;
  kind: string;
  enabled?: boolean;
  /**
   * The pods to ask about, for the Software section's pages; by default,
   * as the classic pages ask, any pod named `<name>-…`.
   */
  pods?: PodSelection;
  /** Read again this often, while the tab is visible; not by default. */
  refetchInterval?: number | false;
}): WorkloadDiagnostics {
  const {
    installationName,
    clusterName,
    namespace,
    name,
    kind,
    enabled = true,
    pods,
    refetchInterval,
  } = options;

  const isEnabled = Boolean(enabled && clusterName && namespace && name);
  const {
    waitingQuery,
    terminatedQuery,
    restartsQuery,
    phasesQuery,
    conditionsQuery,
  } = pods
    ? workloadDiagnosticsQueriesOfPods(clusterName, namespace, name, pods)
    : workloadDiagnosticsQueries(clusterName, namespace, name);

  const {
    data: waitingData,
    isLoading: waitingLoading,
    error: waitingError,
  } = useMimirQuery({
    installationName,
    query: waitingQuery,
    enabled: isEnabled,
    refetchInterval,
  });

  const {
    data: terminatedData,
    isLoading: terminatedLoading,
    error: terminatedError,
  } = useMimirQuery({
    installationName,
    query: terminatedQuery,
    enabled: isEnabled,
    refetchInterval,
  });

  const {
    data: restartsData,
    isLoading: restartsLoading,
    error: restartsError,
  } = useMimirQuery({
    installationName,
    query: restartsQuery,
    enabled: isEnabled,
    refetchInterval,
  });

  const {
    data: phasesData,
    isLoading: phasesLoading,
    error: phasesError,
  } = useMimirQuery({
    installationName,
    query: phasesQuery,
    enabled: isEnabled,
    refetchInterval,
  });

  const {
    data: conditionsData,
    isLoading: conditionsLoading,
    error: conditionsError,
  } = useMimirQuery({
    installationName,
    query: conditionsQuery,
    enabled: isEnabled && kind === 'deployment',
    refetchInterval,
  });

  return useMemo(
    () => ({
      waitingReasons: extractReasons(waitingData, 'reason'),
      terminatedReasons: extractReasons(terminatedData, 'reason'),
      restarts: extractRestarts(restartsData),
      podPhases: extractPodPhases(phasesData),
      conditions: extractConditions(conditionsData),
      isLoading:
        waitingLoading ||
        terminatedLoading ||
        restartsLoading ||
        phasesLoading ||
        (kind === 'deployment' && conditionsLoading),
      error:
        waitingError ||
        terminatedError ||
        restartsError ||
        phasesError ||
        conditionsError,
    }),
    [
      waitingData,
      terminatedData,
      restartsData,
      phasesData,
      conditionsData,
      waitingLoading,
      terminatedLoading,
      restartsLoading,
      phasesLoading,
      conditionsLoading,
      waitingError,
      terminatedError,
      restartsError,
      phasesError,
      conditionsError,
      kind,
    ],
  );
}
