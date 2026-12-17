import { useMemo } from 'react';
import { readMetaAgents } from '@giantswarm/backstage-plugin-agent-platform-common';
import type { AgentSessionPanelAvailability } from '@giantswarm/backstage-plugin-agent-platform-react';
import { useSignedInConfig } from '@giantswarm/backstage-plugin-gs-react';
import type { AgentRow } from '../components/AgentsDataProvider';
import { useAgents } from '../components/AgentsDataProvider';
import {
  defaultAgentInstallations,
  isAwaitingSessionCheck,
  isStartableAgent,
} from '../lib/startableAgent';
import { useDefaultAgents } from './useAgentManager';
import { resolveMetaAgent } from './useMetaAgent';

type PortalAssistant = {
  agent: AgentRow | undefined;
  availability: AgentSessionPanelAvailability;
};

const UNKNOWN: PortalAssistant = { agent: undefined, availability: 'unknown' };

/**
 * The agent the session panel starts its sessions with: the one configured as
 * `agentPlatform.metaAgents.portalAssistant` (resolved as every meta-agent
 * role is, `resolveMetaAgent`), or, where that is unset or names no agent a
 * session can start with, the installation's default agent (agent-manager's
 * `defaultAgent`, the home installation's first, chosen as on the home page).
 *
 * An agent is offered only once nothing ahead of it can still turn up:
 * `unknown` while the config loads, while any installation's agents are
 * still loading (one that answers later may sort ahead of the default found
 * so far, or run the configured `<namespace>/<name>` too, which makes it
 * ambiguous, so the match is decided only once every installation has
 * answered), while the configured agent's session check is still out, while
 * the first installation's default is still being checked, and while an
 * installation's agent-manager has yet to say which agent is its default. A
 * click then never starts a session with an agent that a moment later would
 * not have been chosen. `unavailable` once all has loaded without one.
 *
 * Reads `useAgents`, so it must be called under an `AgentsDataProvider`.
 */
export function usePortalAssistant(): PortalAssistant {
  const { config, isLoading: isLoadingConfig } = useSignedInConfig();
  const { rows, isLoading, isLoadingMore } = useAgents();
  const installations = useMemo(() => defaultAgentInstallations(rows), [rows]);
  const defaults = useDefaultAgents(installations);

  // Every installation's agents first: one still loading could sort ahead
  // of a default found so far, or name the configured agent again and so
  // make a two-part reference ambiguous.
  if (isLoadingConfig || isLoading || isLoadingMore) {
    return UNKNOWN;
  }

  const roleName = readMetaAgents(config).portalAssistant;
  if (roleName) {
    const configured = resolveMetaAgent(rows, roleName);
    if (configured && isStartableAgent(configured)) {
      return { agent: configured, availability: 'available' };
    }
    if (configured && isAwaitingSessionCheck(configured)) {
      return UNKNOWN;
    }
  }

  // The defaults in installation order, the home installation's first: the
  // first one found decides, and one still being checked is waited for.
  // An installation ahead that has not answered could name the one to use.
  if (defaults.isLoading) {
    return UNKNOWN;
  }
  for (const id of defaults.ids) {
    const row = rows.find(candidate => candidate.id === id);
    if (row && isStartableAgent(row)) {
      return { agent: row, availability: 'available' };
    }
    if (row && isAwaitingSessionCheck(row)) {
      return UNKNOWN;
    }
  }
  return { agent: undefined, availability: 'unavailable' };
}
