import { useEffect, useRef, useState } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import {
  Alert,
  Button,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Flex,
  Skeleton,
  Text,
  TextField,
} from '@backstage/ui';
import {
  BusyDialog,
  useFieldValidation,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  useClusterWrite,
  useManagedClusters,
} from '../../hooks/useClusterManager';
import { useOpenGeneration } from '@giantswarm/backstage-plugin-ui-react';
import {
  CLUSTER_MANAGER_SERVER,
  classifyNodePoolWriteFailure,
  isNothingLeft,
  type ClusterWriteResult,
  type DeleteClusterInput,
  type ObjectAction,
} from '../../lib/clusterManager';
import {
  modeBlocker,
  notConnectedOf,
  nothingLeftOf,
  previewOf,
  verdictOf,
  type ModeVerdicts,
} from '../../lib/clusterWrites';
import { ClusterManagerCommitOutcome } from '../ClusterManagerCommitOutcome';
import { NotConnectedAlert } from '../NotConnectedAlert';
import { PartialWriteOutcome } from '../PartialWriteOutcome/PartialWriteOutcome';
import { NextPassOutcome } from './NextPassOutcome';
import { PassOutcome } from './PassOutcome';
import { RemovalPreview } from './RemovalPreview';
import { mergeRemovalStates, readRemovalStates } from './beingRemoved';
import { deleteModeOf, otherMode, type DeleteMode } from './deleteMode';
import {
  REMOVAL_CHECK_INTERVAL_MS,
  REMOVAL_CHECK_LIMIT,
  judgeNextPass,
  type NextPass,
  type RemovalPass,
  type RemovalStates,
} from './removalPasses';

/** The last dry run of the next pass, judged against the passes made. */
type NextCheck = {
  /** Absent when the check failed: its failure is shown from `write.failure`. */
  next?: NextPass;
  at: Date;
  /** No further check is scheduled: what is left is not cluster-manager's, or the round ran out. */
  paused: boolean;
};

const NO_STATES: RemovalStates = new Map();

/** What follows a removal pull request's merge, in place of cluster-manager's live steps. */
const AFTER_MERGE =
  'Once the pull request is merged, Flux removes the cluster. Then come back here to finish the removal.';

export type DeleteClusterDialogProps = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  installation: string;
  organization: string;
  name: string;
  /** Whether this installation's cluster-manager takes mode `commit` for `delete_cluster`. */
  commitOffered: boolean;
  /**
   * Called once the removal ends for this dialog: `complete` when nothing of
   * the cluster is left after a pass of this opening, `under-way` when the
   * person closes the dialog after a pass while the removal goes on. The
   * dialog follows the removal, its checks and **Finish removal**, until
   * then. Given, the page leaves for somewhere else (the Platform section's
   * clusters list).
   */
  onDeleted?: (outcome: RemovalOutcome) => void;
};

/** How the removal stood when the dialog let go of it. */
export type RemovalOutcome = 'complete' | 'under-way';

/**
 * Delete cluster — cluster-manager's `delete_cluster` through muster as the
 * signed-in person, behind typing the cluster's name. The person does not
 * choose how: a cluster Flux applies from git is removed by a pull request
 * (mode `commit`), any other deleted directly (mode `apply`), as
 * `list_clusters`' `commitTarget` says (`deleteModeOf`). On opening it shows
 * that mode's dry run: what goes with the cluster (its GPU pools, operator and
 * serving slice, the models served on it), or the refusal with its reason and
 * the way out. **Delete cluster** removes the cluster's release as the
 * person; **Open pull request** opens the removal pull request and, once it
 * is merged, offers the live step its answer names. cluster-manager's `notFound.nothingLeft`
 * answer, to a dry run or a call, reads as the removal complete.
 *
 * Every call in mode apply is a pass of the removal, shown with what it
 * removed, what is left and why, and what it waits for. After each pass the
 * dialog asks cluster-manager by a dry run whether another pass would remove
 * something new — while the uninstall runs a pass answers the same — and
 * offers **Finish removal** only then, checking again every
 * {@link REMOVAL_CHECK_INTERVAL_MS} while there is nothing new to do — through
 * a failed check, for 30 minutes at most, and not once
 * what is left is not cluster-manager's to remove; **Check again** starts
 * another round.
 *
 * cluster-manager answers a delete of an object that is already terminating
 * like any other, so the dialog reads every object a dry run would delete as
 * the person, on the installation's API: one whose deletion was requested
 * already (its `deletionTimestamp`) shows as still being removed, and neither
 * counts as removed by the next pass nor brings back Finish removal — after
 * the dialog was reopened mid-removal too, when no pass of this opening
 * deleted it. An object that cannot be read counts as a new removal.
 */
export function DeleteClusterDialog({
  isOpen,
  onOpenChange,
  installation,
  organization,
  name,
  commitOffered,
  onDeleted,
}: DeleteClusterDialogProps) {
  const write = useClusterWrite(installation);
  const kubernetesApi = useApi(kubernetesApiRef);
  const managedClusters = useManagedClusters(installation);
  const [verdicts, setVerdicts] = useState<ModeVerdicts>();
  const [decision, setDecision] = useState<DeleteMode>();
  const mode = decision?.mode;
  const [typed, setTyped] = useState('');
  const [passes, setPasses] = useState<RemovalPass[]>([]);
  /** A pass in flight: no check runs beside it. */
  const [passing, setPassing] = useState(false);
  /** The last pass in mode apply was refused: no check runs over its failure. */
  const [passFailed, setPassFailed] = useState(false);
  const [nextCheck, setNextCheck] = useState<NextCheck>();
  const [committed, setCommitted] = useState<ClusterWriteResult>();
  /**
   * What was read of the objects the dry runs of this opening would delete
   * (`beingRemoved.ts`), kept in a ref too: the check's effect and a pass
   * started while a read is out both need the latest.
   */
  const [states, setStates] = useState<RemovalStates>(NO_STATES);
  const statesRef = useRef<RemovalStates>(NO_STATES);
  const updateStates = (next: RemovalStates) => {
    statesRef.current = next;
    setStates(next);
  };
  /** The read after the opening dry run: a pass waits for it before writing. */
  const openingRead = useRef<Promise<void>>();
  /**
   * A round of reads failed in the Kubernetes proxy: no more reads until the
   * dialog is closed, so a proxy that is down is not asked again every check
   * (each failure is a proxy error in the backend's log). Objects not read
   * count as removals anew, as without the reads.
   */
  const readsStopped = useRef(false);
  /**
   * Reads the states of the objects, unless reads stopped; a failed round
   * stops them, if it still belongs to this opening (`isCurrent`).
   */
  const readStates = async (
    objects: readonly ObjectAction[],
    isCurrent: () => boolean,
  ): Promise<RemovalStates> => {
    if (readsStopped.current) {
      return NO_STATES;
    }
    const { states: read, failed } = await readRemovalStates(
      kubernetesApi,
      installation,
      objects,
      statesRef.current,
    );
    if (failed && isCurrent()) {
      readsStopped.current = true;
    }
    return read;
  };
  const input: DeleteClusterInput = { organization, name };
  const startAnswer = useOpenGeneration(isOpen);
  // A Delete without the name typed says so on the field and focuses it, as
  // the app's other typed confirmations do (the `forms` skill).
  const scope = useRef<HTMLDivElement>(null);
  const validation = useFieldValidation(scope, { isOpen });
  const typedError =
    // A pasted name often carries a trailing space or newline.
    typed.trim() === name ? undefined : `Type ${name} to confirm the deletion.`;

  /**
   * How the cluster is deleted and that mode's dry run, again after a refusal
   * the person has dealt with.
   */
  const check = async () => {
    setVerdicts(undefined);
    setDecision(undefined);
    const isCurrent = startAnswer();
    // Read afresh: a removal merged since changes the mode.
    const listed = await managedClusters.refetch();
    let decided: DeleteMode | undefined;
    let judged: ModeVerdicts;
    if (listed.error) {
      // Signed out reads as not connected, the rest as cluster-manager's
      // refusal: either way no mode is offered.
      const failure = classifyNodePoolWriteFailure(listed.error);
      judged = {
        apply: { state: 'refused', failure },
        commit: { state: 'refused', failure },
      };
    } else {
      decided = deleteModeOf(
        listed.data?.clusters.find(
          c => c.name === name && c.namespace === `org-${organization}`,
        ),
        commitOffered,
      );
      if (decided.mode) {
        const [settled] = await Promise.allSettled([
          write.remove(input, { mode: decided.mode, dryRun: true }),
        ]);
        judged = {
          [decided.mode]: verdictOf(settled),
          [otherMode(decided.mode)]: {
            state: 'unavailable',
            reason: 'Not how this cluster is deleted.',
          },
        } as ModeVerdicts;
      } else {
        const unavailable = {
          state: 'unavailable',
          reason: decided.reason,
        } as const;
        judged = { apply: unavailable, commit: unavailable };
      }
    }
    if (!isCurrent()) {
      return;
    }
    write.reset();
    setVerdicts(judged);
    setDecision(decided);
    if (judged.apply.state === 'ready') {
      // The preview shows already; a pass pressed before the read answers
      // waits for it (onPass).
      const { objects } = judged.apply.result;
      const reading = readStates(objects, isCurrent).then(read => {
        if (isCurrent()) {
          updateStates(mergeRemovalStates(statesRef.current, objects, read));
        }
      });
      openingRead.current = reading;
      await reading;
    }
  };

  useEffect(() => {
    if (isOpen) {
      check();
    } else {
      setVerdicts(undefined);
      setDecision(undefined);
      setTyped('');
      setPasses([]);
      setPassFailed(false);
      setNextCheck(undefined);
      setCommitted(undefined);
      updateStates(NO_STATES);
      openingRead.current = undefined;
      readsStopped.current = false;
      write.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, installation, organization, name]);

  /** Delete, Continue after a partial answer, Finish removal and the live step after a merge: the same call. */
  const onPass = async (label: string) => {
    setNextCheck(undefined);
    setPassFailed(false);
    setPassing(true);
    try {
      // The opening read must answer before the write: answered after, it
      // could see the pass's own delete. It gives up within its timeout.
      await openingRead.current;
      // What was read before the pass, which it is judged against.
      const before = statesRef.current;
      const result = await write.remove(input, { mode: 'apply' });
      setPasses(previous => [
        ...previous,
        { label, result, at: new Date(), states: before },
      ]);
    } catch {
      // Shown from `write.failure`.
      setPassFailed(true);
    } finally {
      setPassing(false);
    }
  };

  const onCommit = async () => {
    try {
      setCommitted(await write.remove(input, { mode: 'commit' }));
    } catch {
      // Shown from `write.failure`.
    }
  };

  /** Delete cluster or Open pull request, once the name is typed. */
  const onConfirm = () => {
    if (typedError) {
      validation.reveal();
      return;
    }
    if (mode === 'commit') {
      onCommit();
    } else {
      onPass('Delete');
    }
  };

  /** A call on its way, or a pass waiting for the opening read. */
  const busy = write.isBusy || passing;
  const checking = isOpen && !verdicts;
  const last = passes.at(-1);
  const removed = last?.result;
  const started = Boolean(removed || committed);
  const notConnected =
    write.failure?.kind === 'not-connected'
      ? write.failure
      : notConnectedOf(verdicts);
  const nothingLeft = nothingLeftOf(verdicts) || isNothingLeft(write.failure);
  const preview = nothingLeft ? undefined : previewOf(verdicts);
  const refusedEverywhere =
    Boolean(verdicts) && !preview && !notConnected && !nothingLeft;
  /** Why the cluster cannot be deleted: its mode's refusal, or why there is none. */
  const refusals = decision?.mode
    ? [
        decision.mode === 'apply' && decision.note && noteLine(decision.note),
        modeBlocker(verdicts?.[decision.mode]),
      ]
    : [modeBlocker(verdicts?.apply), modeBlocker(verdicts?.commit)];

  // The removal ends for this dialog once nothing is left after a pass of
  // this opening: the page may leave then.
  const completed = Boolean(removed) && nothingLeft;
  useEffect(() => {
    if (isOpen && completed) {
      onDeleted?.('complete');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, completed]);
  /** Closing after a pass while the removal goes on: the page may leave too. */
  const onClose = (open: boolean) => {
    onOpenChange(open);
    if (!open && removed && !nothingLeft) {
      onDeleted?.('under-way');
    }
  };
  /** After a pass that was not cut short: what the next one would do. */
  const afterPass = Boolean(removed && !removed.partial && !nothingLeft);
  const watching =
    isOpen &&
    afterPass &&
    !passing &&
    !passFailed &&
    !nextCheck?.paused &&
    nextCheck?.next?.state !== 'ready';

  useEffect(() => {
    if (!watching) {
      return undefined;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let checks = 0;
    const run = async () => {
      checks += 1;
      const isCurrent = startAnswer();
      let next: NextPass | undefined;
      let known: RemovalStates | undefined;
      try {
        const result = await write.remove(input, {
          mode: 'apply',
          dryRun: true,
        });
        // Only what is not known to be going: a read that fails keeps what
        // an earlier one found.
        const read = await readStates(result.objects, isCurrent);
        known = mergeRemovalStates(statesRef.current, result.objects, read);
        next = judgeNextPass(result, passes, known);
      } catch {
        // Shown from `write.failure` and tried again: a blip must not end the
        // watch. Nothing left reads as the removal complete and ends it.
      }
      if (cancelled || !isCurrent()) {
        return;
      }
      if (known) {
        updateStates(known);
      }
      const paused =
        next?.state === 'stuck' ||
        (next?.state !== 'ready' && checks >= REMOVAL_CHECK_LIMIT);
      setNextCheck({ next, at: new Date(), paused });
      if (next?.state !== 'ready' && !paused) {
        timer = setTimeout(run, REMOVAL_CHECK_INTERVAL_MS);
      }
    };
    run();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watching, passes]);

  const finishButton = (
    <div>
      <Button
        variant="secondary"
        size="small"
        onPress={() => onPass('Finish removal')}
        isDisabled={busy}
      >
        {write.isWriting || passing ? 'Removing…' : 'Finish removal'}
      </Button>
    </div>
  );

  return (
    <BusyDialog
      isOpen={isOpen}
      onOpenChange={onClose}
      // A pass waiting for the opening read is on its way too.
      isBusy={write.isWriting || passing}
      width="min(90vw, 720px)"
    >
      {close => (
        <>
          <DialogHeader>Delete cluster {name}?</DialogHeader>
          <DialogBody>
            <Flex direction="column" gap="3" ref={scope}>
              {checking && (
                <Flex direction="column" gap="1" data-testid="delete-checking">
                  <Text variant="body-small" color="secondary">
                    Checking what goes with the cluster…
                  </Text>
                  <Skeleton width="100%" height={48} />
                </Flex>
              )}

              {preview && !started && (
                <RemovalPreview
                  installation={installation}
                  organization={organization}
                  name={name}
                  mode={decision?.mode ?? 'apply'}
                  result={preview}
                  states={states}
                />
              )}

              {refusedEverywhere && verdicts && (
                <Alert
                  status="warning"
                  data-testid="delete-refused"
                  title="cluster-manager refuses to delete this cluster"
                  description={
                    <Flex direction="column" gap="2">
                      {refusals
                        .filter((reason): reason is string => Boolean(reason))
                        .filter(
                          (reason, index, all) => all.indexOf(reason) === index,
                        )
                        .map(reason => (
                          <Text key={reason} variant="body-small">
                            {reason}
                          </Text>
                        ))}
                      <div>
                        <Button
                          variant="secondary"
                          size="small"
                          onPress={check}
                          isDisabled={write.isBusy}
                        >
                          Check again
                        </Button>
                      </div>
                    </Flex>
                  }
                />
              )}

              {preview && verdicts && !started && (
                <>
                  {decision?.mode && (
                    <Text variant="body-medium" data-testid="delete-mode">
                      {modeLine(decision, installation)}
                    </Text>
                  )}
                  <TextField
                    label={`Type ${name} to confirm`}
                    value={typed}
                    onChange={setTyped}
                    isRequired
                    {...validation.textFieldProps('typed', typedError)}
                  />
                </>
              )}

              {write.failure &&
                write.failure.kind !== 'not-connected' &&
                !nothingLeft && (
                  <Alert
                    status="danger"
                    title="cluster-manager refused"
                    description={write.failure.message}
                  />
                )}
              {notConnected && (
                <NotConnectedAlert
                  installation={installation}
                  message={notConnected.message}
                  signInRequired={notConnected.signInRequired}
                  action="Clusters are deleted"
                  server={CLUSTER_MANAGER_SERVER}
                  // Signed in: the refusal is cleared, and dry runs that
                  // were refused ask again. A deletion never goes again by
                  // itself: the person presses Delete once more.
                  onSignedIn={() => {
                    write.reset();
                    if (notConnectedOf(verdicts)) {
                      void check();
                    }
                  }}
                />
              )}
              {passes.map((pass, index) =>
                index === passes.length - 1 && pass.result.partial ? (
                  <PartialWriteOutcome
                    key={index}
                    result={pass.result}
                    action={pass.label}
                    onContinue={() => onPass('Continue')}
                    isBusy={busy}
                  />
                ) : (
                  <PassOutcome
                    key={index}
                    passes={passes}
                    index={index}
                    // An earlier pass's next step is superseded by the later
                    // pass, and every one by the removal complete.
                    current={index === passes.length - 1 && !nothingLeft}
                  />
                ),
              )}
              {afterPass && (
                <Flex direction="column" gap="2" data-testid="removal-next">
                  {(passing || passFailed) && finishButton}
                  {!passing && !passFailed && !nextCheck && (
                    <Text variant="body-small" color="secondary">
                      Checking what is left to remove…
                    </Text>
                  )}
                  {!passing && !passFailed && nextCheck && (
                    <NextPassOutcome
                      next={nextCheck.next}
                      at={nextCheck.at}
                      paused={nextCheck.paused}
                      last={last!.result}
                      finishButton={finishButton}
                      onCheckAgain={() => setNextCheck(undefined)}
                      isBusy={write.isBusy}
                    />
                  )}
                </Flex>
              )}
              {nothingLeft && (
                <Alert
                  status="success"
                  data-testid="delete-complete"
                  title={
                    started
                      ? `${name} is removed: nothing of it is left`
                      : `${name} is already removed: nothing of it is left`
                  }
                />
              )}
              {committed?.commit && (
                <ClusterManagerCommitOutcome
                  commit={committed.commit}
                  afterMerge={AFTER_MERGE}
                  liveStep={
                    !removed &&
                    !nothingLeft && (
                      <Button
                        variant="secondary"
                        size="small"
                        onPress={() => onPass('Live step')}
                        isDisabled={busy}
                      >
                        {busy ? 'Running…' : 'Merged: run the live step'}
                      </Button>
                    )
                  }
                />
              )}
            </Flex>
          </DialogBody>
          <DialogFooter>
            <Flex gap="2" justify="end">
              <Button
                variant="secondary"
                onPress={close}
                isDisabled={write.isWriting}
              >
                {started || nothingLeft ? 'Close' : 'Cancel'}
              </Button>
              {/* Where no mode is possible, the refusal says why: nothing to confirm. */}
              {!started && !nothingLeft && !refusedEverywhere && (
                <Button
                  variant="primary"
                  destructive
                  onPress={onConfirm}
                  // Waits only for the dry run's answer and the call in flight;
                  // a missing name is said on the field instead.
                  isDisabled={!preview || !mode || busy}
                >
                  {deleteLabel(mode, busy)}
                </Button>
              )}
            </Flex>
          </DialogFooter>
        </>
      )}
    </BusyDialog>
  );
}

/** Why cluster-manager cannot tell how the cluster is managed. */
function noteLine(note: string): string {
  return `cluster-manager cannot tell whether the cluster is managed through GitOps: ${note}`;
}

/** The one line saying how the cluster is deleted. */
function modeLine(decision: DeleteMode, installation: string): string {
  if (decision.mode === 'commit') {
    return `The cluster is managed through GitOps, so this opens a pull request in ${decision.repository} that removes it.`;
  }
  if (decision.mode === 'apply' && decision.note) {
    return `${noteLine(decision.note)}. This deletes the cluster directly on ${installation}; cluster-manager refuses that where Flux still applies it.`;
  }
  return `This deletes the cluster directly on ${installation}.`;
}

function deleteLabel(mode: DeleteMode['mode'], busy: boolean): string {
  if (mode === 'commit') {
    return busy ? 'Opening pull request…' : 'Open pull request';
  }
  return busy ? 'Deleting…' : 'Delete cluster';
}
