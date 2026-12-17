import { useMemo } from 'react';
import { readMetaAgents } from '@giantswarm/backstage-plugin-agent-platform-common';
import type { AgentSessionPanelAvailability } from '@giantswarm/backstage-plugin-agent-platform-react';
import { useSignedInConfig } from '@giantswarm/backstage-plugin-gs-react';
import type { AgentRow } from '../components/AgentsDataProvider';
import { useAgents } from '../components/AgentsDataProvider';
import { isStartableAgent } from '../lib/startableAgent';
import { useDefaultAgentIds } from './useAgentManager';
import { resolveMetaAgent } from './useMetaAgent';

/**
 * The agent the session panel starts its sessions with: the one configured as
 * `agentPlatform.metaAgents.portalAssistant` (resolved as every meta-agent
 * role is, `resolveMetaAgent`), or, where that is unset or names no agent a
 * session can start with, the installation's default agent (agent-manager's
 * `defaultAgent`, the home installation's first, as on the home page).
 *
 * `unknown` while the config or the agents are still loading and neither has
 * been found yet; `unavailable` once both have loaded without one.
 *
 * Reads `useAgents`, so it must be called under an `AgentsDataProvider`.
 */
export function usePortalAssistant(): {
  agent: AgentRow | undefined;
  availability: AgentSessionPanelAvailability;
} {
  const { config, isLoading: isLoadingConfig } = useSignedInConfig();
  const { rows, isLoading, isLoadingMore } = useAgents();

  const configured = resolveMetaAgent(
    rows,
    readMetaAgents(config).portalAssistant,
  );
  const startableInstallations = useMemo(
    () => [
      ...new Set(rows.filter(isStartableAgent).map(row => row.installation)),
    ],
    [rows],
  );
  const defaultAgentIds = useDefaultAgentIds(startableInstallations);

  let agent: AgentRow | undefined;
  if (configured && isStartableAgent(configured)) {
    agent = configured;
  } else {
    agent = rows.find(
      row => defaultAgentIds.has(row.id) && isStartableAgent(row),
    );
  }

  if (agent) {
    return { agent, availability: 'available' };
  }
  const isBusy = isLoadingConfig || isLoading || isLoadingMore;
  return { agent: undefined, availability: isBusy ? 'unknown' : 'unavailable' };
}
