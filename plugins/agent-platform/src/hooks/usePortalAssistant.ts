import { useEffect, useMemo, useState } from 'react';
import { readMetaAgents } from '@giantswarm/backstage-plugin-agent-platform-common';
import type { AgentSessionPanelAvailability } from '@giantswarm/backstage-plugin-agent-platform-react';
import {
  useInstallationScope,
  useSignedInConfig,
} from '@giantswarm/backstage-plugin-gs-react';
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
 * How long the panel waits for installations that have not answered before
 * it decides without them: an unreachable one, or one whose access probe is
 * stuck connecting, otherwise holds the buttons back for the proxy's full
 * timeout and its retries, or for good.
 */
export const PORTAL_ASSISTANT_WAIT_MS = 10_000;

/** Whether installation `a` lists before `b`: the home first, then by name. */
function sortsBefore(a: string, b: string, home: string | undefined): boolean {
  if (a === b) {
    return false;
  }
  if (home !== undefined && (a === home || b === home)) {
    return a === home;
  }
  return a.localeCompare(b) < 0;
}

/** False until `ms` after the first render, then true. */
function useWaited(ms: number): boolean {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return waited;
}

/**
 * The agent the session panel starts its sessions with: the one configured as
 * `agentPlatform.metaAgents.portalAssistant` (resolved as every meta-agent
 * role is, `resolveMetaAgent`), or, where that is unset or names no agent a
 * session can start with, the installation's default agent (agent-manager's
 * `defaultAgent`, the home installation's first, chosen as on the home page).
 *
 * An agent is offered only once nothing that could change the choice can
 * still turn up, and no longer than that: `unknown` while the config loads;
 * for `<installation>/<namespace>/<name>`, until that installation has
 * answered; for `<namespace>/<name>`, until every installation has (one
 * answering later may run it too, which makes it ambiguous); for a default,
 * until every installation that lists ahead of it has answered (the home's
 * default waits for nothing more), and its agent-manager has named its
 * default; and while the chosen agent's session check is out. An
 * installation whose read failed has answered, with no agent; one that has
 * not answered after {@link PORTAL_ASSISTANT_WAIT_MS} is decided without. A
 * click then never starts a session with an agent that a moment later would
 * not have been chosen. `unavailable` once all has loaded without one.
 *
 * Reads `useAgents`, so it must be called under an `AgentsDataProvider`.
 */
export function usePortalAssistant(): PortalAssistant {
  const { config, isLoading: isLoadingConfig } = useSignedInConfig();
  const { home } = useInstallationScope();
  const { rows, isLoading, pendingInstallations } = useAgents();
  const installations = useMemo(() => defaultAgentInstallations(rows), [rows]);
  const defaults = useDefaultAgents(installations);
  const waited = useWaited(PORTAL_ASSISTANT_WAIT_MS);

  if (isLoadingConfig) {
    return UNKNOWN;
  }
  // No agent from anywhere yet, so which installations are still out is not
  // known either.
  if (isLoading && !waited) {
    return UNKNOWN;
  }
  const pending = waited ? [] : pendingInstallations;

  const roleName = readMetaAgents(config).portalAssistant;
  if (roleName) {
    const segments = roleName.split('/');
    const named = segments.length === 3 ? segments[0] : undefined;
    // Named: its installation alone decides. Two parts: every installation.
    if (named === undefined ? pending.length > 0 : pending.includes(named)) {
      return UNKNOWN;
    }
    const configured = resolveMetaAgent(rows, roleName);
    if (configured && isStartableAgent(configured)) {
      return { agent: configured, availability: 'available' };
    }
    if (configured && isAwaitingSessionCheck(configured)) {
      return UNKNOWN;
    }
  }

  // The defaults in installation order, the home installation's first: the
  // first one found decides, once nothing that lists ahead of it is still
  // out; one still being checked is waited for.
  if (defaults.isLoading) {
    return UNKNOWN;
  }
  for (const id of defaults.ids) {
    const row = rows.find(candidate => candidate.id === id);
    if (row && isStartableAgent(row)) {
      return pending.some(installation =>
        sortsBefore(installation, row.installation, home),
      )
        ? UNKNOWN
        : { agent: row, availability: 'available' };
    }
    if (row && isAwaitingSessionCheck(row)) {
      return UNKNOWN;
    }
  }
  // None yet: one still out could name one.
  return pending.length > 0
    ? UNKNOWN
    : { agent: undefined, availability: 'unavailable' };
}
