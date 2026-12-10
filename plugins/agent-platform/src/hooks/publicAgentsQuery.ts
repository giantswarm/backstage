import { queryOptions } from '@tanstack/react-query';

import { AgentManagerClient } from '../apis/AgentManagerClient';
import { musterPublicAgentsQueryKey } from '../lib/queryKeys';
import { ORGANIZATIONS_STALE_TIME } from './organizationsQuery';
import type { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';

/**
 * `list_agents` with `public: true` of one installation as a query: the
 * entry the organization directory, the agents list and the agent tools'
 * placement share, as fresh as `list_organizations`. A module of its own,
 * apart from `useAgentManager`, which many tests replace whole.
 */
export function publicAgentsQuery(
  musterApi: ReturnType<typeof useMusterPluginApi>,
  installation: string,
) {
  return queryOptions({
    queryKey: musterPublicAgentsQueryKey(installation),
    queryFn: () =>
      new AgentManagerClient(musterApi!, installation).listPublicAgents(),
    staleTime: ORGANIZATIONS_STALE_TIME,
    retry: false,
  });
}
