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
  isOwnershipUncertain,
  type AgentManagerErrorCode,
  type WriteMode,
} from './agentManager';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the managers' commit answer is muster's plumbing.
import type { GitOpsCommit } from '@giantswarm/backstage-plugin-muster';
import { publicWriteRefusal } from './publicNamespaces';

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

/**
 * A move's switch of the agent's model (giantswarm/agent-manager#569): the
 * target has no model of the name the agent's values give (`from`), so the
 * moved release names the target's default model (`to`). `reason` is
 * agent-manager's sentence for it, which its `notes` repeat.
 */
export type AgentMoveModelChange = {
  from: string;
  to: string;
  reason: string;
};

/** `move_agent`'s answer, and its dry run's. */
export type AgentMoveResult = {
  name: string;
  from: AgentMoveEnd;
  to: AgentMoveEnd;
  /** Moved live, or the pull request opened; `false` on a dry run. */
  moved: boolean;
  /**
   * The switch to the target's default model, where the target lacks the
   * agent's; absent when the model stays, and from an agent-manager before
   * 4.2.0-rc.28, which switches none and refuses the move instead.
   */
  modelChange?: AgentMoveModelChange;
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

/** Where a move goes, as the dialog names it in a sentence. */
/**
 * A move's words, as the person sees the action: Make public, or Limit to
 * the organization (`organizationLabel`, its display name).
 */
export function agentMoveWords(
  to: AgentMoveTarget,
  organizationLabel: string,
): {
  /** The action, as the menu item, the dialog's confirm and its title say it. */
  action: string;
  /** The confirm while the move runs. */
  busy: string;
  /** The dialog's title, for the agent `label`. */
  ask: (label: string) => string;
  /** The toast after it. */
  done: (label: string) => string;
  /** A refused dry run's title. */
  failed: (label: string) => string;
} {
  return to === 'public'
    ? {
        action: 'Make public',
        busy: 'Making public…',
        ask: label => `Make "${label}" public?`,
        done: label => `Made ${label} public`,
        failed: label => `Could not make ${label} public`,
      }
    : {
        action: `Limit to ${organizationLabel}`,
        busy: 'Limiting…',
        ask: label => `Limit "${label}" to ${organizationLabel}?`,
        done: label => `Limited ${label} to ${organizationLabel}`,
        failed: label => `Could not limit ${label} to ${organizationLabel}`,
      };
}

export type AgentMovePlace = {
  toPublic: boolean;
  /** The organization as the page names it. */
  organizationLabel: string;
};

/** A move's model switch, said simply: the title and the reason. */
export function modelChangeWords(
  change: AgentMoveModelChange,
  { toPublic, organizationLabel }: AgentMovePlace,
): { title: string; reason: string } {
  const { from, to } = change;
  return {
    title: `Its model changes from ${from} to ${to}`,
    reason: toPublic
      ? `There is no public model named ${from}, so the move switches it to ${to}, the default public model.`
      : `${organizationLabel} has no model named ${from}, so the move switches it to ${to}, the default model of ${organizationLabel}.`,
  };
}

/**
 * agent-manager's refusal of a move whose target lacks the agent's model and
 * has no default model to switch it to (`moveModel` in its
 * internal/agents/move.go): the target has no model at all, none marked as
 * the default, or several.
 */
export type MoveModelRefusal = {
  /** The model the agent runs on, which the target lacks. */
  model: string;
  reason: 'noModels' | 'noDefault' | 'severalDefaults';
};

// agent-manager reports this refusal only as `invalid_request` in prose, so
// the message is parsed; the test pins agent-manager's exact wording. A
// rewording there leaves agent-manager's own words, nothing worse.
const MOVE_MODEL_REFUSED =
  /modelConfig "([^"]+)" does not exist in namespace \S+?(?:, which has (no ModelConfigs), so no default model|, and \S+ has no default model( \(.+ are all marked as the default\))?) for the move to switch the agent to/;

/**
 * Whether a refusal is agent-manager's missing default model of a move's
 * target, and of which model; `undefined` for any other refusal, which keeps
 * its own words.
 */
export function moveModelRefusal(
  failure: { code?: AgentManagerErrorCode; message: string } | undefined,
): MoveModelRefusal | undefined {
  if (failure?.code !== 'invalid_request') {
    return undefined;
  }
  const match = failure.message.match(MOVE_MODEL_REFUSED);
  if (!match) {
    return undefined;
  }
  let reason: MoveModelRefusal['reason'] = 'noDefault';
  if (match[2]) {
    reason = 'noModels';
  } else if (match[3]) {
    reason = 'severalDefaults';
  }
  return { model: match[1], reason };
}

/**
 * {@link moveModelRefusal} in plain words, with what the person does about
 * it under Customize › Models.
 */
export function moveModelRefusalReason(
  { model, reason }: MoveModelRefusal,
  { toPublic, organizationLabel }: AgentMovePlace,
): string {
  if (reason === 'noModels') {
    return toPublic
      ? `Nothing was moved. It runs on ${model}, and there is no public model yet to switch it to. Add a public model under Customize → Models, then try again.`
      : `Nothing was moved. It runs on ${model}, and ${organizationLabel} has no model yet to switch it to. Add a model under Customize → Models, then try again.`;
  }
  const models = toPublic ? 'public models' : `models of ${organizationLabel}`;
  const missing = toPublic
    ? `There is no public model named ${model}`
    : `${organizationLabel} has no model named ${model}`;
  const defaults =
    reason === 'severalDefaults'
      ? `several ${models} are marked as the default`
      : `none of the ${models} is the default`;
  return `Nothing was moved. ${missing}, which it runs on, and ${defaults}, so the move has no model to switch it to. Set one as the default under Customize → Models, or add one named ${model}, then try again.`;
}

/**
 * The plain words of a move's refusal: a target without a default model to
 * switch to, or a public write's refusal ({@link publicWriteRefusal}), said
 * simply; any other in agent-manager's own words.
 */
export function agentMoveRefusal(
  error: unknown,
  place: AgentMovePlace,
): string {
  const refusal =
    error instanceof Error
      ? moveModelRefusal({
          code: (error as { code?: AgentManagerErrorCode }).code,
          message: error.message,
        })
      : undefined;
  return refusal
    ? moveModelRefusalReason(refusal, place)
    : publicWriteRefusal(error);
}

/**
 * How the move of an agent goes, as its other writes do: by pull request for
 * one applied from git (`gitops`), live for any other. A platform agent or a
 * bare Agent is not moved: agent-manager refuses both in every mode. Nor is
 * one whose ownership the portal cannot tell (`isOwnershipUncertain`),
 * which is read-only here.
 */
export function moveModeOf(
  managed: string | undefined,
): 'apply' | 'commit' | undefined {
  if (isOwnershipUncertain(managed)) {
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
