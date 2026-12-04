import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';

import type { AgentManagerModelConfig } from '../lib/agentManager';
import { musterAgentManagerModelConfigsQueryKey } from '../lib/queryKeys';
import { useAgentManagerClient } from './useAgentManager';
import {
  classifyReadFailure,
  type AgentManagerReadFailure,
} from './useAgentManagerAgent';

export type AgentManagerModelConfigsState = {
  modelConfigs: AgentManagerModelConfig[];
  isLoading: boolean;
  failure?: AgentManagerReadFailure;
};

/**
 * `list_model_configs`: the ModelConfigs of the agent's namespace — the values
 * `modelConfig` may take in an update. Read through agent-manager rather than
 * the fleet-wide ModelConfigs list, which is admin-only: an author who may edit
 * an agent may not be allowed to list ModelConfigs across every namespace.
 */
export function useAgentManagerModelConfigs(
  installation: string | undefined,
  namespace: string,
): AgentManagerModelConfigsState {
  const client = useAgentManagerClient(installation);
  const enabled = Boolean(client) && Boolean(namespace);

  const { data, error, isPending, fetchStatus } = useQuery({
    queryKey: musterAgentManagerModelConfigsQueryKey(
      installation ?? '',
      namespace,
    ),
    enabled,
    queryFn: () => client!.listModelConfigs(namespace),
    retry: false,
    staleTime: 60_000,
  });
  const isLoading = isAwaitingData({ isPending, fetchStatus });

  return {
    modelConfigs: data ?? [],
    isLoading: enabled && isLoading,
    failure: error ? classifyReadFailure(error) : undefined,
  };
}

/**
 * Which of `namespaces` on `installation` hold no ModelConfig yet, as
 * agent-manager lists them (`list_model_configs`, the same reads as
 * {@link useAgentManagerModelConfigs}): an agent there has no model to run
 * on. A namespace whose read is out or failed is not among them: the form
 * reads its models again, and says so there.
 */
export function useNamespacesWithoutModels(
  installation: string | undefined,
  namespaces: readonly string[],
): ReadonlySet<string> {
  const client = useAgentManagerClient(installation);
  const reads = useQueries({
    queries: namespaces.map(namespace => ({
      queryKey: musterAgentManagerModelConfigsQueryKey(
        installation ?? '',
        namespace,
      ),
      enabled: Boolean(client),
      queryFn: () => client!.listModelConfigs(namespace),
      retry: false,
      staleTime: 60_000,
    })),
  });
  const key = namespaces
    .filter((_namespace, index) => reads[index]?.data?.length === 0)
    .join('\n');
  return useMemo(() => new Set(key ? key.split('\n') : []), [key]);
}
