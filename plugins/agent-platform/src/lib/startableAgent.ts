import type { AgentRow } from '../components/AgentsDataProvider';

/**
 * Whether a session can be started with this agent: it is ready, and its
 * installation's agent-manager can start one as the person
 * (`AgentRow.sessionBlocker`), which is no longer being read
 * (`AgentRow.isSessionPending`).
 *
 * Shared so the picker, the remembered default and the callers that decide
 * whether to *offer* a picker
 * at all share one predicate — a page withholding the composer on a different rule
 * than the picker filters on would either show an empty dropdown or hide a usable
 * one.
 */
export function isStartableAgent(agent: AgentRow): boolean {
  return (
    agent.readiness === 'ready' &&
    !agent.sessionBlocker &&
    !agent.isSessionPending
  );
}

/**
 * Whether the agent is ready and only its session check is still out: it may
 * become startable any moment, so a choice that would pass it over waits.
 */
export function isAwaitingSessionCheck(agent: AgentRow): boolean {
  return (
    agent.readiness === 'ready' &&
    !agent.sessionBlocker &&
    Boolean(agent.isSessionPending)
  );
}

/**
 * The installations whose default agent counts, in the agents' order (the
 * home installation's first): those with an agent a session can start with,
 * and those whose agents are still being checked, so that an installation
 * being checked is not overtaken by another one's default that the check
 * then replaces. The input of `useDefaultAgentIds`, shared by the home page
 * and the session panel.
 */
export function defaultAgentInstallations(agents: AgentRow[]): string[] {
  return [
    ...new Set(
      agents
        .filter(
          agent =>
            isStartableAgent(agent) ||
            (agent.readiness === 'ready' && agent.isSessionPending),
        )
        .map(agent => agent.installation),
    ),
  ];
}
