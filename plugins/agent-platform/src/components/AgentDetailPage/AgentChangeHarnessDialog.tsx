import { useMemo, useState } from 'react';
import { Alert, Flex, Text } from '@backstage/ui';
import { Link } from '@backstage/core-components';
import { makeStyles } from '@material-ui/core';
import {
  ConfirmDialog,
  LoadingIndicator,
} from '@giantswarm/backstage-plugin-ui-react';

import { useCommitAgentUpdateDryRun } from '../../hooks/useCommitAgentUpdateDryRun';
import { useHarnessChoices } from '../../hooks/useHarnessChoices';
import { useValidateAgentUpdate } from '../../hooks/useValidateAgentUpdate';
import type { UpdateAgentState } from '../../hooks/useUpdateAgent';
import {
  agentWriteRefusalMessage,
  isStaleWriteConflict,
  missingReleaseFile,
  type AgentUpdate,
  type AgentWritePrecondition,
  type CommitAgentResult,
  type WriteMode,
} from '../../lib/agentManager';
import {
  harnessTitle,
  RUNTIME_LABEL,
  type HarnessChoice,
} from '../../lib/harnesses';
import { VALIDATION_REFUSAL_COPY } from '../../lib/egressCopy';
import { CommitOutcome } from '../CommitOutcome';
import { HarnessSummary } from '../HarnessSummary';
import { ConnectAgentManagerAlert } from '../ConnectAgentManagerAlert';
import { MissingReleaseFileAlert } from '../MissingReleaseFileAlert';
import { SelectableCard, SelectableCardGrid } from '../SelectableCard';
import { ValidationRefusal } from '../ValidationRefusal';
import { AgentWritesWithdrawnAlert } from './AgentWritesWithdrawnAlert';

const useStyles = makeStyles(theme => ({
  // Holds the line under the cards at the loading indicator's height, so the
  // indicator, the note that replaces it, or nothing do not move the dialog.
  status: {
    minHeight: theme.spacing(5),
  },
}));

export type AgentChangeHarnessDialogProps = {
  installation: string;
  namespace: string;
  name: string;
  displayName: string;
  /** The Agent's `spec.harnessRef.name`; undefined runs on the platform one. */
  currentHarness?: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /**
   * `apply` moves the agent live; `commit`, for an agent applied from git,
   * opens a pull request as the person instead. Fixed by the page when it
   * opens the dialog.
   */
  mode?: WriteMode;
  /**
   * Set by the page once a fresh read leaves it no write for the agent while
   * the dialog is open, as in the Update skills dialog: nothing is written,
   * live or by pull request.
   */
  readOnly?: { reason?: string };
  /** The page's `useUpdateAgent`, shared with Update skills and Edit. */
  updating: UpdateAgentState;
  /**
   * The version of the agent the page read (`agentPreconditionOf`): the
   * change is refused with a `conflict` when the agent moved since.
   */
  precondition?: AgentWritePrecondition;
  /** The agent's edit page, where a refused check is fixed. */
  editHref?: string;
  /**
   * Called after the live write landed, with the Harness titles before and
   * after. `fromGeneration` lets the page wait for this write's revision.
   */
  onChanged: (
    from: string,
    to: string,
    requestedBy?: string,
    fromGeneration?: number,
  ) => void;
};

/**
 * The write's refusal as the dialog says it: a stale etag or generation as
 * the edit page says it, anything else in agent-manager's words; nothing
 * when another alert of the dialog already explains it.
 */
function writeError(
  failure: UpdateAgentState['failure'],
  shownElsewhere: boolean,
): string | undefined {
  if (!failure || shownElsewhere) {
    return undefined;
  }
  return agentWriteRefusalMessage(failure, 'change its Harness');
}

function choiceOrName(choices: HarnessChoice[], name: string): HarnessChoice {
  return (
    choices.find(choice => choice.name === name) ?? {
      name,
      displayName: name,
    }
  );
}

/**
 * "Change Harness": move the agent to another Harness of its namespace (D9).
 *
 * The namespace's Harnesses are listed with the current one shown and not
 * pickable. Picking another asks agent-manager for the dry run
 * (`validate_agent` with `update: true` and `harness`), which runs the checks
 * a create on that Harness runs; every refusal is listed, the change is
 * blocked, and the edit page is linked to fix what was refused. Confirming
 * calls `update_agent` with `harness` and nothing else.
 *
 * Running Sessions keep the revision they were prepared on, so they stay on
 * the current runtime until deleted; the dialog says so before the change.
 * For an agent applied from git (`mode: commit`) the change goes through a
 * pull request, as in the Update skills dialog.
 */
export function AgentChangeHarnessDialog({
  installation,
  namespace,
  name,
  displayName,
  currentHarness,
  isOpen,
  onOpenChange,
  mode = 'apply',
  readOnly,
  updating,
  precondition,
  editHref,
  onChanged,
}: AgentChangeHarnessDialogProps) {
  const classes = useStyles();
  const {
    choices,
    platformHarness,
    errors: listErrors,
    isLoading: isListing,
  } = useHarnessChoices(isOpen ? installation : undefined, namespace);
  const currentName = currentHarness ?? platformHarness;
  const [selected, setSelected] = useState<string>();
  const [commitResult, setCommitResult] = useState<CommitAgentResult>();
  // The version of the agent the dialog opened on: its preview and its write
  // are of that one, so the page's read refreshing meanwhile cannot lend the
  // write a newer version the person never checked.
  const [openedOn, setOpenedOn] = useState<{
    precondition?: AgentWritePrecondition;
  }>();
  if (isOpen && !openedOn) {
    setOpenedOn({ precondition });
  } else if (!isOpen && openedOn) {
    setOpenedOn(undefined);
  }
  const isCommitted = commitResult?.commit !== undefined;
  const viaPullRequest = mode === 'commit';
  // The writes a fresh read took away while the dialog is open; a pull
  // request it already opened stays as it is shown.
  const withdrawn = isCommitted ? undefined : readOnly;

  // The preview, the pull request's dry run and the write all carry the
  // version the dialog opened on: a preview of a newer version would pass a
  // change the write is then refused.
  const change = useMemo<AgentUpdate | undefined>(
    () =>
      isOpen && selected
        ? { namespace, name, harness: selected, ...openedOn?.precondition }
        : undefined,
    [isOpen, selected, namespace, name, openedOn],
  );
  const validated = useValidateAgentUpdate(installation, change, mode);
  const violations = validated.result?.errors ?? [];
  const failure = validated.failure;

  const opensPullRequest =
    viaPullRequest &&
    !withdrawn?.reason &&
    Boolean(validated.result) &&
    !failure &&
    violations.length === 0;
  const commitDryRun = useCommitAgentUpdateDryRun(
    installation,
    opensPullRequest ? change : undefined,
  );
  const missingFailure = [commitDryRun.failure, updating.failure].find(
    candidate => missingReleaseFile(candidate) !== undefined,
  );
  const missing = missingReleaseFile(missingFailure);
  // The pull request's dry run found the agent changed since it was read: a
  // pull request now would be refused too, so nothing is offered.
  const staleDryRun = isStaleWriteConflict(commitDryRun.failure)
    ? commitDryRun.failure
    : undefined;

  // The dry run's, else the write's.
  const notConnectedFailure = [failure, updating.failure].find(
    candidate => candidate?.kind === 'not-connected',
  );
  const notConnected = Boolean(notConnectedFailure);
  const isChecking = validated.isLoading || commitDryRun.isLoading;
  const isRefused =
    Boolean(failure) || Boolean(staleDryRun) || violations.length > 0;

  const current = choiceOrName(choices, currentName);
  const target = selected ? choiceOrName(choices, selected) : undefined;
  const others = choices.filter(choice => choice.name !== currentName);

  const canConfirm =
    Boolean(target) &&
    Boolean(validated.result) &&
    !isChecking &&
    !isRefused &&
    !missing &&
    !isCommitted &&
    !withdrawn;

  const onConfirm = async () => {
    if (!canConfirm || !change || !target) {
      return;
    }
    const write = change;
    if (viaPullRequest) {
      updating.reset();
      try {
        setCommitResult(await updating.commit(write));
      } catch {
        // Left to the dialog, which stays open and shows agent-manager's message.
      }
      return;
    }
    let result;
    try {
      result = await updating.update(write);
    } catch {
      // Left to the dialog, which stays open and shows agent-manager's message.
      return;
    }
    onOpenChange(false);
    onChanged(
      harnessTitle(current),
      harnessTitle(target),
      result.requestedBy,
      result.fromGeneration,
    );
  };

  const cardContent = (choice: HarnessChoice) => (
    <HarnessSummary
      choice={choice}
      mark={choice.name === currentName ? 'Current runtime' : undefined}
    />
  );

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={isOpenNow => {
        if (!isOpenNow) {
          updating.reset();
          setSelected(undefined);
          setCommitResult(undefined);
        }
        onOpenChange(isOpenNow);
      }}
      title={`Change the Harness of "${displayName}"?`}
      confirmLabel={viaPullRequest ? 'Open pull request' : 'Change Harness'}
      busyLabel={viaPullRequest ? 'Opening pull request…' : 'Changing…'}
      isBusy={updating.isUpdating || updating.isCommitting}
      isDone={isCommitted || Boolean(missing) || Boolean(withdrawn?.reason)}
      isConfirmDisabled={!canConfirm}
      error={writeError(updating.failure, notConnected || Boolean(missing))}
      onConfirm={onConfirm}
      width="min(90vw, 720px)"
    >
      <Flex direction="column" gap="3">
        {withdrawn?.reason && (
          <AgentWritesWithdrawnAlert reason={withdrawn.reason} />
        )}
        <Text variant="body-medium">
          The agent keeps its name, address and Sessions. Running Sessions stay
          on {harnessTitle(current)} until you delete them; new Sessions start
          on {target ? harnessTitle(target) : 'the new runtime'} once its
          revision is Ready.
        </Text>
        {viaPullRequest && !missing && !withdrawn?.reason && (
          <Text variant="body-medium">
            This agent is applied from GitOps, so agent-manager opens a pull
            request as you. The agent moves once it is merged.
          </Text>
        )}

        {listErrors.length > 0 && (
          <Alert
            status="warning"
            title="Could not read some runtimes, so the list may be incomplete."
          />
        )}
        {isListing && choices.length === 0 && (
          <Text color="secondary">Loading runtimes…</Text>
        )}
        {!isListing && others.length === 0 && listErrors.length === 0 && (
          <Text variant="body-small" color="secondary">
            {namespace} has no other Harness to move this agent to.
          </Text>
        )}
        {choices.length > 0 && (
          <SelectableCardGrid
            role="radiogroup"
            ariaLabel={RUNTIME_LABEL}
            minWidth={220}
          >
            {choices.map(choice => (
              <SelectableCard
                key={choice.name}
                role="radio"
                selected={choice.name === (selected ?? currentName)}
                disabled={
                  choice.name === currentName ||
                  isCommitted ||
                  Boolean(withdrawn?.reason)
                }
                ariaLabel={`${harnessTitle(choice)}, Harness ${choice.name}${
                  choice.name === currentName ? ', current runtime' : ''
                }`}
                onSelect={() => {
                  updating.reset();
                  setSelected(choice.name);
                }}
              >
                {cardContent(choice)}
              </SelectableCard>
            ))}
          </SelectableCardGrid>
        )}

        {/* The dry run's or the write's: a write refused for want of the
            sign-in says so here too, not in the dialog's error. Signed in,
            the write's refusal is cleared and the dry run re-reads by
            itself, with every muster query; the person confirms again. */}
        {notConnected && (
          <ConnectAgentManagerAlert
            installation={installation}
            message={notConnectedFailure!.message}
            signInRequired={notConnectedFailure!.signInRequired}
            action="The Harness is changed"
            onSignedIn={updating.reset}
          />
        )}
        {failure && failure.kind !== 'not-connected' && (
          <Alert
            status="danger"
            title={
              failure.kind === 'refused'
                ? 'agent-manager refuses the change'
                : 'Could not reach agent-manager'
            }
            description={agentWriteRefusalMessage(
              failure,
              'change its Harness',
            )}
          />
        )}
        {!failure && staleDryRun && (
          <Alert
            status="danger"
            title="agent-manager refuses the change"
            description={agentWriteRefusalMessage(
              staleDryRun,
              'change its Harness',
            )}
          />
        )}
        {violations.length > 0 && target && (
          <ValidationRefusal
            errors={violations}
            title={VALIDATION_REFUSAL_COPY.changeHarnessTitle(
              harnessTitle(target),
            )}
            harness={{ name: target.name, title: harnessTitle(target) }}
          >
            {editHref && (
              <Text variant="body-small">
                <Link to={editHref}>
                  {VALIDATION_REFUSAL_COPY.changeHarnessEditLink}
                </Link>
                {VALIDATION_REFUSAL_COPY.changeHarnessEditRest}
              </Text>
            )}
          </ValidationRefusal>
        )}

        <div className={classes.status}>
          {missing && (
            <MissingReleaseFileAlert
              missing={missing}
              message={missingFailure?.message}
              action="harness"
            />
          )}
          {isChecking && (
            <LoadingIndicator
              label={
                validated.isLoading
                  ? `Asking agent-manager whether ${
                      target ? harnessTitle(target) : 'the Harness'
                    } takes this agent…`
                  : 'Asking agent-manager whether it can open the pull request…'
              }
            />
          )}
          {canConfirm && target && (
            <Text variant="body-small" color="secondary">
              {viaPullRequest
                ? `Confirming opens a pull request moving the agent to ${harnessTitle(
                    target,
                  )}.`
                : `Every check passes. Confirming moves the agent to ${harnessTitle(
                    target,
                  )}; its Harness then compiles a new revision.`}
            </Text>
          )}
        </div>

        {commitResult && <CommitOutcome result={commitResult} />}
      </Flex>
    </ConfirmDialog>
  );
}
