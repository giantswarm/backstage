import { queryOptions, useQuery } from '@tanstack/react-query';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';

import type { AgentManagerClient } from '../apis/AgentManagerClient';
import type { AgentManagerModelConfig } from '../lib/agentManager';
import {
  ModelManagerNotConnectedError,
  ModelManagerToolError,
} from '../lib/modelManagerBackends';
import { musterAgentManagerModelConfigsQueryKey } from '../lib/queryKeys';
import { useAgentManagerClient } from './useAgentManager';
import {
  classifyReadFailure,
  type AgentManagerReadFailure,
} from './useAgentManagerAgent';

export type AgentManagerModelConfigsState = {
  modelConfigs: AgentManagerModelConfig[];
  fromModelManager?: boolean;
  modelManagerSignInRequired?: boolean;
  refetch: () => Promise<unknown>;
  isLoading: boolean;
  failure?: AgentManagerReadFailure;
};

export function modelConfigsQuery(
  client: AgentManagerClient | undefined,
  installation: string,
  namespace: string,
  preferModelManager: boolean,
) {
  return queryOptions({
    queryKey: [
      ...musterAgentManagerModelConfigsQueryKey(installation, namespace),
      ...(preferModelManager ? ['for-agents'] : []),
    ],
    enabled: Boolean(client && namespace),
    queryFn: async () =>
      preferModelManager
        ? client!.listModelsForAgents(namespace)
        : {
            modelConfigs: await client!.listModelConfigs(namespace),
            fromModelManager: false,
          },
    retry: false,
    staleTime: 60_000,
  });
}

export function useAgentManagerModelConfigs(
  installation: string | undefined,
  namespace: string,
  preferModelManager = false,
): AgentManagerModelConfigsState {
  const client = useAgentManagerClient(installation);
  const options = modelConfigsQuery(
    client,
    installation ?? '',
    namespace,
    preferModelManager,
  );
  const { data, error, isPending, fetchStatus, refetch } = useQuery(options);
  const isLoading = isAwaitingData({ isPending, fetchStatus });

  return {
    modelConfigs: data?.modelConfigs ?? [],
    fromModelManager:
      data?.fromModelManager ||
      error instanceof ModelManagerToolError ||
      error instanceof ModelManagerNotConnectedError,
    modelManagerSignInRequired:
      error instanceof ModelManagerNotConnectedError && error.signInRequired,
    refetch,
    isLoading: options.enabled === true && isLoading,
    failure: error ? classifyReadFailure(error) : undefined,
  };
}
