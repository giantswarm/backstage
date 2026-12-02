import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';

import type {
  AgentMoveRequest,
  AgentMoveResult,
  OrganizationAgent,
} from '../lib/agentMoves';
import {
  musterAgentMoveDryRunQueryKey,
  musterOrganizationAgentsQueryKey,
  musterPublicAgentsQueryKey,
} from '../lib/queryKeys';
import { useAgentManagerClient } from './useAgentManager';
import {
  classifyReadFailure,
  type AgentManagerReadFailure,
} from './useAgentManagerAgent';

/** A read of one of an organization's agent lists. */
export type OrganizationAgentsRead = {
  agents: OrganizationAgent[] | undefined;
  isLoading: boolean;
  failure?: AgentManagerReadFailure;
};

/**
 * How often a list is read again while one of its agents is on its way: its
 * release is being uninstalled, or has not rendered its Agent yet, as right
 * after a move or a create.
 */
export const TRANSITIONAL_AGENTS_INTERVAL_MS = 5_000;

/**
 * How many answers of a list it is read again for, five minutes' worth: a
 * release that failed never renders its Agent, and is not read for as long
 * as the tab stays open. A write's own invalidation reads it again anyway.
 */
export const TRANSITIONAL_AGENTS_MAX_READS = 60;

/**
 * The agents of one of an organization's namespaces, by the organization's
 * name (`list_agents` with `organization`, and `public: true` for its public
 * namespace), as the person. Not asked while `enabled` is false. Read again
 * every {@link TRANSITIONAL_AGENTS_INTERVAL_MS} while an agent is on its
 * way, so both lists settle where the agent ends up, for
 * {@link TRANSITIONAL_AGENTS_MAX_READS} answers at most.
 */
export function useOrganizationAgents(
  installation: string,
  organization: string,
  isPublic: boolean,
  enabled = true,
): OrganizationAgentsRead {
  const client = useAgentManagerClient(installation);
  const on = Boolean(client) && enabled;
  const query = useQuery({
    queryKey: musterOrganizationAgentsQueryKey(
      installation,
      organization,
      isPublic,
    ),
    enabled: on,
    queryFn: () => client!.listOrganizationAgents(organization, isPublic),
    staleTime: 30_000,
    retry: false,
    refetchInterval: read =>
      read.state.dataUpdateCount < TRANSITIONAL_AGENTS_MAX_READS &&
      read.state.data?.some(agent => agent.deleting || agent.exists === false)
        ? TRANSITIONAL_AGENTS_INTERVAL_MS
        : false,
  });
  return {
    agents: query.data,
    isLoading: on && isAwaitingData(query),
    failure: query.error ? classifyReadFailure(query.error) : undefined,
  };
}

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
 * `move_agent` as the person. Once it ran live, both of the organization's
 * lists are read again, and every list of public agents: a move refused
 * after it wrote the target leaves the agent in both namespaces, which the
 * lists then show. A pull request changes nothing until it is merged.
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
          queryKey: musterOrganizationAgentsQueryKey(
            installation,
            request.organization,
            true,
          ),
        }),
        queryClient.invalidateQueries({
          queryKey: musterOrganizationAgentsQueryKey(
            installation,
            request.organization,
            false,
          ),
        }),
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
