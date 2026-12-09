import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';

import type { AgentMoveRequest, AgentMoveResult } from '../lib/agentMoves';
import {
  musterAgentMoveDryRunQueryKey,
  musterPublicAgentsQueryKey,
} from '../lib/queryKeys';
import { useAgentManagerClient } from './useAgentManager';

/**
 * `move_agent`'s dry run, asked afresh each time a move's dialog opens: what
 * the move ends and what stays behind, written nowhere. Kept under its own
 * key and dropped once the dialog closes.
 */
export function useAgentMoveDryRun(
  installation: string,
  request: Omit<AgentMoveRequest, 'dryRun'> | undefined,
) {
  const client = useAgentManagerClient(installation);
  const enabled = Boolean(client && request);
  const query = useQuery({
    queryKey: musterAgentMoveDryRunQueryKey(
      installation,
      request?.organization ?? '',
      request?.name ?? '',
      request?.to ?? '',
    ),
    enabled,
    queryFn: () => client!.moveAgent({ ...request!, dryRun: true }),
    refetchOnMount: 'always',
    gcTime: 0,
    retry: false,
  });
  return {
    data: query.isFetching ? undefined : query.data,
    isLoading: enabled && (query.isFetching || isAwaitingData(query)),
    error: query.isFetching ? null : query.error,
  };
}

/**
 * `move_agent` as the person. Once it ran live, every list of public agents
 * and the installation's Agents are read again: a move refused after it
 * wrote the target leaves the agent in both namespaces, which the lists then
 * show. A pull request changes nothing until it is merged.
 */
export function useAgentMove(installation: string) {
  const client = useAgentManagerClient(installation);
  const queryClient = useQueryClient();
  return useTrackedMutation<AgentMoveResult, Error, AgentMoveRequest>({
    event: (result, request) =>
      result.moved
        ? {
            name: 'AgentPlatform.agentMoved',
            attributes: {
              to: request.to,
              mode: request.mode === 'commit' ? 'commit' : 'apply',
            },
          }
        : null,
    mutationFn: request => {
      if (!client) {
        throw new Error('agent-manager is not reachable on this installation.');
      }
      return client.moveAgent(request);
    },
    onSettled: (result, _error, request) => {
      if (result?.commit || request.mode === 'commit') {
        return undefined;
      }
      return Promise.all([
        queryClient.invalidateQueries({
          queryKey: musterPublicAgentsQueryKey(installation),
        }),
        queryClient.invalidateQueries({
          queryKey: ['cluster', installation, 'list', 'api.kagent.dev'],
        }),
      ]);
    },
  });
}
