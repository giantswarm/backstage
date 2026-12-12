import { useQuery } from '@tanstack/react-query';

import { AGENT_MANAGER_TOOLS, agentManagerToolName } from '../lib/agentManager';
import { musterToolSchemaQueryKey } from '../lib/queryKeys';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';

/** Whether an installation's agent-manager takes approval settings. */
export type AgentApprovalSupport =
  'reading' | 'supported' | 'unsupported' | 'unread';

/**
 * `create_agent.tools` advertises per-agent settings. `validate_agent.approval`
 * advertises a preview of a proposed approval change. A caller's permission
 * to save that change is checked when the tool runs.
 */
export function useAgentApprovalSupport(
  installation: string | undefined,
  schemaProperty: 'tools' | 'approval' = 'tools',
): AgentApprovalSupport {
  const musterApi = useMusterPluginApi();
  const tool = agentManagerToolName(
    schemaProperty === 'tools'
      ? AGENT_MANAGER_TOOLS.createAgent
      : AGENT_MANAGER_TOOLS.validateAgent,
  );
  const enabled = Boolean(musterApi && installation);
  const { data, isError } = useQuery({
    queryKey: musterToolSchemaQueryKey(installation ?? '', tool),
    enabled,
    queryFn: () => musterApi!.describeTool(tool, installation),
    select: detail =>
      Object.hasOwn(detail.inputSchema?.properties ?? {}, schemaProperty),
    staleTime: 60_000,
    retry: false,
  });
  if (!enabled) return 'unsupported';
  // What was read stands while a later re-read fails: a failed refetch
  // never turns a known answer into an unknown one.
  if (data !== undefined) return data ? 'supported' : 'unsupported';
  if (isError) return 'unread';
  return 'reading';
}
