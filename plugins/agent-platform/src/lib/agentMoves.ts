/**
 * Moving an organization's agent between its two namespaces
 * (giantswarm/agent-manager#531): from its organization namespace to its
 * public namespace, where every person on the installation reaches it, and
 * back. agent-manager's `move_agent` writes the agent's HelmRelease in the
 * target with the same values and deletes the source's, as the person, so
 * Kubernetes RBAC decides: today only the organization's admins may write
 * both namespaces. kagent deletes the Sessions of the source's Agent with it.
 * Shapes as `MoveResult` in agent-manager's internal/agents/move.go.
 */

import {
  isOwnershipUnconfirmed,
  type GitOpsCommit,
  type WriteMode,
} from './agentManager';

/** Where the agent goes: the public namespace, or the organization namespace. */
export type AgentMoveTarget = 'public' | 'private';

/** `move_agent`'s arguments. */
export type AgentMoveRequest = {
  /** The organization's name. */
  organization: string;
  /** The agent's name, the same in both namespaces. */
  name: string;
  to: AgentMoveTarget;
  /** A pull request instead of a live write: the agent is applied from git. */
  mode?: 'commit';
  /** Checks the move and answers what it ends; writes nothing. */
  dryRun?: boolean;
};

/** One side of a move. */
export type AgentMoveEnd = { namespace: string; public: boolean };

/** One of the person's own Sessions that the move ends. */
export type MovedSession = { id: string; name?: string; state: string };

/** Sessions by state: running are CREATING or READY, stopped the others. */
export type SessionCount = { running: number; stopped: number };

/** The agent's Sessions that go with its source. */
export type AgentMoveSessions = {
  /** The person's own; `null` where they could not be listed (`unavailable`). */
  yours: MovedSession[] | null;
  /** The person has more than one listing reads: `yours` holds the first. */
  more?: boolean;
  /** Why the person's own could not be listed. */
  unavailable?: string;
  /**
   * Every other person's, counted where kagent lets the person list them (a
   * platform admin); `null` otherwise, and `othersUnavailable` says that they
   * go all the same.
   */
  others: SessionCount | null;
  othersUnavailable?: string;
  /** Whose Sessions go, in agent-manager's words. */
  note?: string;
};

/** `move_agent`'s answer, and its dry run's. */
export type AgentMoveResult = {
  name: string;
  from: AgentMoveEnd;
  to: AgentMoveEnd;
  /** Moved live, or the pull request opened; `false` on a dry run. */
  moved: boolean;
  sessions: AgentMoveSessions;
  /**
   * On a move to the public namespace: the tool list's selectors that name
   * an MCP server outside the public namespaces and muster's own namespace.
   */
  privateServers?: string[];
  /** What works only in part after the move. */
  warnings?: string[];
  /** What does not move with the agent. */
  notes?: string[];
  mode?: WriteMode;
  dryRun?: boolean;
  /** The pull request of a move in mode commit. */
  commit?: GitOpsCommit;
};

/** How many of the person's own Sessions a move ends, in plain words. */
export function yourMovedSessions(sessions: AgentMoveSessions): string {
  if (sessions.yours === null) {
    return `Your own sessions with it could not be listed${
      sessions.unavailable ? ` (${sessions.unavailable})` : ''
    }. They end all the same.`;
  }
  const count = sessions.yours.length;
  if (count === 0) {
    return 'You have no session with it.';
  }
  const more = sessions.more ? ' or more' : '';
  return count === 1 && !sessions.more
    ? 'Your 1 session with it ends.'
    : `Your ${count}${more} sessions with it end.`;
}

/**
 * Every other person's Sessions that a move ends: counted where the person
 * may list them all, else the statement that they end too.
 */
export function othersMovedSessions(sessions: AgentMoveSessions): string {
  const { others } = sessions;
  // Not counted: agent-manager says why (`othersUnavailable`), which the
  // dialog shows beside this.
  if (!others) {
    return 'Every other person’s sessions with it end too. They are not counted here.';
  }
  const total = others.running + others.stopped;
  if (total === 0) {
    return 'No other person has a session with it.';
  }
  const noun = total === 1 ? 'session' : 'sessions';
  return `${total} ${noun} of other people end too: ${others.running} running, ${others.stopped} stopped.`;
}

/**
 * Why every other person's sessions are not counted, as agent-manager says
 * it, without its lead-in that the dialog's sentence says already.
 */
export function othersUncountedReason(
  sessions: AgentMoveSessions,
): string | undefined {
  if (sessions.others || !sessions.othersUnavailable) {
    return undefined;
  }
  const reason = sessions.othersUnavailable
    .replace(/^.*are not counted:\s*/, '')
    .replace(/\.$/, '')
    .trim();
  return reason ? `Not counted because ${reason}.` : undefined;
}

/**
 * How the move of an agent goes, as its other writes do: by pull request for
 * one applied from git (`gitops`), live for any other. A platform agent or a
 * bare Agent is not moved: agent-manager refuses both in every mode. Nor is
 * one whose ownership the portal cannot tell (`isOwnershipUnconfirmed`),
 * which is read-only here.
 */
export function moveModeOf(
  managed: string | undefined,
): 'apply' | 'commit' | undefined {
  if (isOwnershipUnconfirmed(managed)) {
    return undefined;
  }
  switch (managed) {
    case 'gitops':
      return 'commit';
    case 'platform':
    case 'none':
      return undefined;
    default:
      return 'apply';
  }
}

/**
 * One agent of an organization's namespace as `list_agents` with
 * `organization` (and `public: true` for the public namespace) summarizes
 * it: an Agent, or a release that has not rendered one yet.
 */
export type OrganizationAgent = {
  name: string;
  namespace: string;
  /** False while the release has not rendered the Agent (yet). */
  exists?: boolean;
  displayName?: string;
  description?: string;
  /** The Agent's verdict; `null` while it has not reported. */
  ready: boolean | null;
  /** How agent-manager manages it (`AgentManagedBy`). */
  managed?: string;
  /** Its release is being uninstalled. */
  deleting?: boolean;
};
