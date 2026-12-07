import { useState } from 'react';
import { ButtonIcon, Menu, MenuItem, MenuTrigger } from '@backstage/ui';
import DeleteOutlineIcon from '@material-ui/icons/DeleteOutline';
import LockOutlinedIcon from '@material-ui/icons/LockOutlined';
import MoreVertIcon from '@material-ui/icons/MoreVert';
import SwapHorizIcon from '@material-ui/icons/SwapHoriz';
import PublicIcon from '@material-ui/icons/Public';
import UpdateIcon from '@material-ui/icons/Update';
import { Agent } from '@giantswarm/backstage-plugin-kubernetes-react';
import { MENU_WIDTH } from '@giantswarm/backstage-plugin-ui-react';

import type { AgentManagerPresence } from '../../hooks/useAgentManager';
import type { AgentMoveOffer } from '../../hooks/useAgentMoveOffer';
import { agentManagerBlocker, type WriteMode } from '../../lib/agentManager';
import { agentMoveWords } from '../../lib/agentMoves';
import { AgentManifestDialog } from './AgentManifestDialog';

/**
 * What the write actions gate on. `presence` is whether the installation's
 * muster lists agent-manager, per installation (`core_mcpserver_list` through
 * the person's own muster session), and reaches it as the person
 * (`sharedIdentity` when it cannot); `isUnavailable` means this portal has no
 * muster plugin, the only way to reach agent-manager.
 *
 * `isGitOpsOwned` is agent-manager's own verdict on this agent (`get_agent`'s
 * `managed: 'gitops'`): its HelmRelease is applied by a Flux Kustomization, so
 * every live write is refused. False when the read came back and said
 * otherwise, *and* when it settled without an answer — refused, or the muster
 * session is not connected — in which case the actions stay offered and
 * agent-manager refuses in its own words, as it did before this gate existed.
 *
 * `canCommit` is agent-manager's `commit` capability (`get_info`): it can open
 * a pull request as the person in the repository that owns a release. Only a
 * release applied from git has such a repository, so it is what makes Edit and
 * Delete available for a GitOps-owned agent — through a pull request instead of
 * a live write: the Edit agent page dry-runs and commits such an agent, and Update
 * skills dry-runs and commits `refreshSkills` (agent-manager's `update_agent`
 * honours it in both modes).
 *
 * `isVerdictPending` is either read still being in flight, which is not the
 * same thing: offering the actions then would show them to everyone for a
 * muster round-trip and take them away from exactly the people this gate exists
 * for, with a click in between opening the dialog it exists to prevent.
 */
export type AgentManagerGate = {
  presence: AgentManagerPresence;
  isUnavailable: boolean;
  isGitOpsOwned: boolean;
  /**
   * agent-manager's `managed: 'platform'`: the platform's own agent, such as
   * the installation's default one. Read-only: every write is refused, a pull
   * request too.
   */
  isPlatformOwned?: boolean;
  /**
   * Why the portal cannot tell how the agent is written
   * (`ownershipUncertainReason`): agent-manager's `managed: 'unconfirmed'`,
   * or a value this portal does not know. Read-only, a pull request too,
   * whatever `canCommit` says. Absent for any other agent.
   */
  ownershipUncertain?: string;
  canCommit: boolean;
  isVerdictPending: boolean;
  /**
   * Whether the API server lets the person update (Edit, Update skills) or
   * delete the agent's HelmRelease in its tenant's namespace
   * (`SelfSubjectAccessReview`). An agent applied from git changes through a
   * pull request, so both are true for it. Absent: not asked, offered.
   */
  mayUpdate?: boolean;
  mayDelete?: boolean;
};

/**
 * How a write to an agent is offered: live, as a pull request in the GitOps
 * repository that owns it, or not at all. Delete, Update skills and the Edit
 * agent page support `commit`.
 */
export type AgentWriteMode = WriteMode | undefined;

export function agentWriteMode(gate: AgentManagerGate): AgentWriteMode {
  if (
    gate.isUnavailable ||
    gate.presence !== 'available' ||
    gate.isVerdictPending
  ) {
    return undefined;
  }
  if (gate.isPlatformOwned || gate.ownershipUncertain) {
    return undefined;
  }
  if (!gate.isGitOpsOwned) {
    return 'apply';
  }
  return gate.canCommit ? 'commit' : undefined;
}

/**
 * Why the write actions are not offered, in one sentence — for a page to show,
 * not the menu. A menu is a list of things to do; an explanation sitting in it
 * as an unclickable item is neither. The menu therefore just omits what it
 * cannot offer, and `EditAgentPage` uses this for the empty state it answers a
 * deep link with.
 *
 * Absent while the server list or agent-manager's verdict on the agent is still
 * being read: nothing is offered then either, but there is nothing to say yet.
 */
export function agentManagerAbsenceReason(
  gate: Omit<AgentManagerGate, 'canCommit'>,
  installation: string,
): string | undefined {
  if (gate.isVerdictPending) {
    return undefined;
  }
  if (gate.isPlatformOwned) {
    return 'It is owned by the platform, so it is read-only.';
  }
  if (gate.ownershipUncertain) {
    return gate.ownershipUncertain;
  }
  if (gate.isGitOpsOwned) {
    return 'It is applied from Git, so edit it, update its skills or remove it in the GitOps repository.';
  }
  if (gate.isUnavailable) {
    return 'Editing, updating skills and deleting need agent-manager via muster, and this portal has no muster plugin.';
  }
  if (gate.presence === 'missing') {
    return `Editing, updating skills and deleting need agent-manager, which muster on ${installation} does not list.`;
  }
  if (gate.presence === 'sharedIdentity') {
    return `Editing, updating skills and deleting go through agent-manager as you. ${agentManagerBlocker(
      gate.presence,
      installation,
    )}`;
  }
  return undefined;
}

/** The menu item of a move: Make public…, or Limit to <organization>…. */
export function moveActionLabel(move: AgentMoveOffer): string {
  return `${agentMoveWords(move.to, move.organizationLabel).action}…`;
}

/**
 * The agent details page's header actions.
 *
 * Owns its manifest dialog's open state itself, rather than the page doing so:
 * the page hands this element to `useProvidePageHeaderActions`, which renders it
 * in the shared plugin header — a different part of the tree — so keeping the
 * state here is what makes the menu and that dialog one self-contained unit.
 *
 * The write actions are the page's. Rendering in the shared header means
 * rendering **outside the plugin's `QueryClientProvider`**, so anything backed
 * by react-query — the agent-manager reads and mutations behind Delete, Edit,
 * Update skills and Change Harness — is called by the page and their dialogs are rendered in
 * the page body; the menu only says whether they are offered (`agentManager`:
 * agent-manager's presence, its verdict on whether the agent is written live,
 * and whether it can edit or delete one applied from git through a pull
 * request) and
 * asks the page to open them. What it cannot offer it simply leaves out —
 * an explanation belongs on the page (the Overview tab's GitOps card already
 * carries the one for an agent applied from git), not as an unclickable item in
 * a list of things to do. Authorization stays the apiserver's, reached through
 * agent-manager as the person; the page asks it ahead (`mayUpdate`,
 * `mayDelete`), so a tenant's user sees neither item. The move between an
 * organization's namespace and its public one is offered as `move` says,
 * which the page decides (`useAgentMoveOffer`): only the move that applies,
 * only to the people who may make it.
 */
export function AgentActionsMenu({
  agent,
  agentManager,
  onUpdateSkills,
  onChangeHarness,
  onDelete,
  move,
  onMove,
}: {
  agent: Agent;
  agentManager: AgentManagerGate;
  onUpdateSkills: () => void;
  onChangeHarness: () => void;
  onDelete: () => void;
  /** The move the page offers, if any. */
  move?: AgentMoveOffer;
  onMove?: () => void;
}) {
  const [isManifestOpen, setManifestOpen] = useState(false);
  const writeMode = agentWriteMode(agentManager);

  return (
    <>
      <MenuTrigger>
        <ButtonIcon
          icon={<MoreVertIcon />}
          aria-label="Agent actions"
          variant="tertiary"
        />
        <Menu maxWidth={MENU_WIDTH}>
          <MenuItem onAction={() => setManifestOpen(true)}>
            View manifest
          </MenuItem>
          {/* Separate conditionals rather than one fragment: react-aria
              builds the menu's collection from its direct children. Edit is
              the page header's own button, so it is not listed here. */}
          {writeMode !== undefined && agentManager.mayUpdate !== false ? (
            <MenuItem iconStart={<UpdateIcon />} onAction={onUpdateSkills}>
              Update all skills to latest…
            </MenuItem>
          ) : null}
          {writeMode !== undefined && agentManager.mayUpdate !== false ? (
            <MenuItem iconStart={<SwapHorizIcon />} onAction={onChangeHarness}>
              Change Harness…
            </MenuItem>
          ) : null}
          {move && onMove ? (
            <MenuItem
              iconStart={
                move.to === 'public' ? <PublicIcon /> : <LockOutlinedIcon />
              }
              onAction={onMove}
            >
              {moveActionLabel(move)}
            </MenuItem>
          ) : null}
          {writeMode !== undefined && agentManager.mayDelete !== false ? (
            <MenuItem
              color="danger"
              iconStart={<DeleteOutlineIcon />}
              onAction={onDelete}
            >
              Delete agent…
            </MenuItem>
          ) : null}
        </Menu>
      </MenuTrigger>

      <AgentManifestDialog
        agent={agent}
        isOpen={isManifestOpen}
        onOpenChange={setManifestOpen}
      />
    </>
  );
}
