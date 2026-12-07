import type { ReactNode } from 'react';
import { Flex, Text } from '@backstage/ui';
import {
  ConfirmDialog,
  LoadingIndicator,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  classifyCommitFailure,
  useAgentCommitCheck,
} from '../../hooks/useAgentCommitCheck';
import type { AgentDeletionState } from '../../hooks/useAgentDeletion';
import type {
  CommitAgentResult,
  MissingReleaseFile,
} from '../../lib/agentManager';
import { CommitOutcome } from '../CommitOutcome';
import { ConnectAgentManagerAlert } from '../ConnectAgentManagerAlert';
import { MissingReleaseFileAlert } from '../MissingReleaseFileAlert';
import { AgentWritesWithdrawnAlert } from './AgentWritesWithdrawnAlert';

export type AgentDeleteDialogProps = {
  installation: string;
  namespace: string;
  name: string;
  displayName: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  deletion: AgentDeletionState;
  /**
   * `apply` deletes the release live. `commit` is for an agent applied from
   * git, which agent-manager refuses to delete live: the only action is then a
   * pull request that removes the agent's files from the owning GitOps
   * repository (`mode: commit`, giantswarm/agent-manager#24).
   */
  mode: 'apply' | 'commit';
  /**
   * Set by the page once a fresh read leaves it no write for the agent while
   * the dialog is open (its ownership turned uncertain, say): nothing is
   * deleted, live or by pull request. With the page's `reason` the dialog
   * says why and offers only Close; without one it only locks confirm. A
   * pull request it already opened stays shown.
   */
  readOnly?: { reason?: string };
  onConfirm: () => void;
  onCommit: () => void;
  /** What `mode: commit` answered: the pull request. */
  commitResult?: CommitAgentResult;
};

/**
 * Whether agent-manager's commit answer settles the deletion: it names the
 * pull request, or that the repository already says so. The connect step
 * (`auth_required`) is a refusal, so it never reaches here.
 */
export function isCommitSettled(result: CommitAgentResult): boolean {
  return result.commit !== undefined;
}

/**
 * Asks before deleting an agent.
 *
 * Says one thing, because it is the only thing the person clicking cannot work
 * out for themselves: sessions may be running, and not all of them are on screen.
 * kagent scopes its conversations to the caller, so a quiet sessions list is not
 * evidence that an agent is idle — someone else's conversation ends just the same.
 * For an agent applied from git it also says that the delete is a pull request,
 * and the agent goes once that is merged.
 *
 * Everything mechanical is agent-manager's now — which `HelmRelease` goes, what
 * happens to the namespace's shared chart source, why a GitOps-owned or
 * suspended release is refused, which repository the pull request goes to —
 * and comes back in its words: a refusal is shown as the error, verbatim; a
 * viewer's confirm shows the apiserver's Forbidden. The portal never passes
 * `force`.
 *
 * One thing is asked in advance, for a pull request: whether agent-manager
 * can open one for this agent at all (`useAgentCommitCheck`). The page mounts
 * the dialog only while it is open, so every open asks afresh. Confirm waits
 * for the answer: an agent defined outside agent-manager's directory gets the
 * explanation and only Close, a GitHub authorization a sign-in can give gets
 * the sign-in, and anything else enables confirm, so the delete answers for
 * itself. Once the delete has answered, its own refusal is what the dialog
 * shows, the same two in the same way.
 */
export function AgentDeleteDialog({
  installation,
  namespace,
  name,
  displayName,
  isOpen,
  onOpenChange,
  deletion,
  mode,
  readOnly,
  onConfirm,
  onCommit,
  commitResult,
}: AgentDeleteDialogProps) {
  const { failure, isDeleting, isCommitting } = deletion;
  const viaPullRequest = mode === 'commit';
  const isCommitted =
    viaPullRequest &&
    commitResult !== undefined &&
    isCommitSettled(commitResult);
  // The writes a fresh read took away while the dialog is open; a pull
  // request it already opened stays as it is shown.
  const withdrawn = isCommitted ? undefined : readOnly;
  const check = useAgentCommitCheck(
    installation,
    namespace,
    name,
    isOpen && viaPullRequest && !withdrawn?.reason,
  );

  // What stands in the way: the delete's own refusal once it answered, the
  // check's answer before that. A re-run of the check (after a sign-in
  // elsewhere) never covers what the delete said.
  const refused = classifyCommitFailure(failure);
  let releaseOutside:
    { missing: MissingReleaseFile; message: string } | undefined;
  let connect:
    { github: boolean; message: string; signInRequired?: boolean } | undefined;
  if (refused) {
    if (refused.kind === 'release-outside') {
      releaseOutside = refused;
    } else if (refused.kind === 'connect') {
      connect = refused;
    }
  } else if (check.status === 'release-outside') {
    releaseOutside = check;
  } else if (check.status === 'connect') {
    connect = check;
  }
  const shownError = refused?.kind === 'other' ? refused.message : undefined;
  const isChecking = !refused && check.status === 'checking';

  let lead: ReactNode;
  if (withdrawn?.reason) {
    lead = <AgentWritesWithdrawnAlert reason={withdrawn.reason} />;
  } else if (releaseOutside) {
    lead = (
      <MissingReleaseFileAlert
        missing={releaseOutside.missing}
        message={releaseOutside.message}
        action="delete"
      />
    );
  } else {
    lead = (
      <>
        {viaPullRequest && (
          <Text variant="body-medium">
            This agent is applied from GitOps, so agent-manager opens a pull
            request as you that removes its files. The agent is deleted once it
            is merged.
          </Text>
        )}
        <Text variant="body-medium">
          {viaPullRequest ? 'That ends' : 'This ends'} every running session
          with this agent, including other people's.
        </Text>
      </>
    );
  }

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={`Delete agent "${displayName}"?`}
      // A pull request can be closed unmerged; a live delete cannot be undone.
      destructive={!viaPullRequest}
      confirmLabel={viaPullRequest ? 'Open pull request' : 'Delete agent'}
      busyLabel={viaPullRequest ? 'Opening pull request…' : 'Deleting…'}
      isBusy={isDeleting || isCommitting}
      // agent-manager's refusal, in its own words: a GitOps-owned release its
      // verdict was not read for, a suspended one, the apiserver's Forbidden
      // for a viewer.
      error={shownError}
      isConfirmDisabled={
        Boolean(withdrawn) ||
        (viaPullRequest && !refused && (isChecking || Boolean(connect)))
      }
      isDone={
        Boolean(withdrawn?.reason) ||
        (viaPullRequest && (Boolean(releaseOutside) || isCommitted))
      }
      onConfirm={viaPullRequest ? onCommit : onConfirm}
    >
      <Flex direction="column" gap="3">
        {lead}
        {connect && !withdrawn?.reason && (
          <ConnectAgentManagerAlert
            installation={installation}
            message={connect.message}
            signInRequired={connect.signInRequired}
            action="Agents are deleted"
            needsGitHub={connect.github}
            // Signed in: the delete's refusal is cleared and the check
            // re-reads by itself, with every muster query. Never deleted
            // again by itself: the person confirms once more.
            onSignedIn={deletion.reset}
          />
        )}
        {isChecking && !withdrawn?.reason && (
          <LoadingIndicator label="Asking agent-manager whether it can open the pull request…" />
        )}
        {viaPullRequest && commitResult && (
          <CommitOutcome result={commitResult} />
        )}
      </Flex>
    </ConfirmDialog>
  );
}
