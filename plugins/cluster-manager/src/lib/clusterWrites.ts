/**
 * The Deploy / Commit choice of the Create cluster and Delete cluster dialogs,
 * judged from cluster-manager's own dry runs: the portal decides nothing about
 * git or the installation itself (giantswarm/backstage#2624).
 */

import {
  classifyNodePoolWriteFailure,
  isNothingLeft,
  type ClusterWriteResult,
  type NodePoolWriteFailure,
  type WriteMode,
} from './clusterManager';

/** One mode's dry run: its answer, its refusal, or not offered at all. */
export type ModeVerdict =
  | { state: 'ready'; result: ClusterWriteResult }
  | { state: 'refused'; failure: NodePoolWriteFailure }
  | { state: 'unavailable'; reason: string };

export type ModeVerdicts = Record<WriteMode, ModeVerdict>;

/** Why Commit is not offered where this installation's cluster-manager does not take it. */
export const COMMIT_NOT_OFFERED =
  "This installation's cluster-manager does not open pull requests: it is not registered with its GitHub App.";

/** A settled dry run as its verdict. */
export function verdictOf(
  settled: PromiseSettledResult<ClusterWriteResult>,
): ModeVerdict {
  return settled.status === 'fulfilled'
    ? { state: 'ready', result: settled.value }
    : {
        state: 'refused',
        failure: classifyNodePoolWriteFailure(settled.reason),
      };
}

/**
 * Runs the dry run of every mode offered: Commit only where the
 * installation's cluster-manager takes it for the tool, Deploy always. Side
 * by side, or with `sequential` one after the other, Commit's first (the mode
 * preferred): a dry run muster asks the person about waits for their
 * decision, and they decide one request at a time. A dry run that fails
 * with an error `stopOn` takes (the person withheld the approval of it) is
 * no verdict: the dry runs stop there, and the error is thrown.
 */
export async function judgeModes(
  dryRun: (mode: WriteMode) => Promise<ClusterWriteResult>,
  commitOffered: boolean,
  {
    sequential = false,
    stopOn = () => false,
  }: { sequential?: boolean; stopOn?: (error: unknown) => boolean } = {},
): Promise<ModeVerdicts> {
  const settle = (mode: WriteMode) =>
    dryRun(mode).then(
      (value): PromiseSettledResult<ClusterWriteResult> => ({
        status: 'fulfilled',
        value,
      }),
      (reason): PromiseSettledResult<ClusterWriteResult> => ({
        status: 'rejected',
        reason,
      }),
    );
  const stop = (
    settled: PromiseSettledResult<ClusterWriteResult> | undefined,
  ) => {
    if (settled?.status === 'rejected' && stopOn(settled.reason)) {
      throw settled.reason;
    }
  };
  let apply: PromiseSettledResult<ClusterWriteResult>;
  let commit: PromiseSettledResult<ClusterWriteResult> | undefined;
  if (sequential) {
    commit = commitOffered ? await settle('commit') : undefined;
    stop(commit);
    apply = await settle('apply');
    stop(apply);
  } else {
    [apply, commit] = await Promise.all([
      settle('apply'),
      commitOffered ? settle('commit') : undefined,
    ]);
    stop(commit);
    stop(apply);
  }
  return {
    apply: verdictOf(apply),
    commit: commit
      ? verdictOf(commit)
      : { state: 'unavailable', reason: COMMIT_NOT_OFFERED },
  };
}

/**
 * The mode preselected: Commit where git owns the organization (its dry run
 * passed), else Deploy where that passed; `undefined` when neither did.
 */
export function preferredMode(
  verdicts: ModeVerdicts | undefined,
): WriteMode | undefined {
  if (verdicts?.commit.state === 'ready') {
    return 'commit';
  }
  return verdicts?.apply.state === 'ready' ? 'apply' : undefined;
}

/** The dry run the review shows: Deploy's where it passed, else Commit's. */
export function previewOf(
  verdicts: ModeVerdicts | undefined,
): ClusterWriteResult | undefined {
  if (verdicts?.apply.state === 'ready') {
    return verdicts.apply.result;
  }
  return verdicts?.commit.state === 'ready'
    ? verdicts.commit.result
    : undefined;
}

/** Why a mode cannot be chosen, in cluster-manager's words; `undefined` when it can. */
export function modeBlocker(
  verdict: ModeVerdict | undefined,
): string | undefined {
  if (!verdict || verdict.state === 'ready') {
    return undefined;
  }
  return verdict.state === 'refused' ? verdict.failure.message : verdict.reason;
}

/** The refusals of the dry runs, Deploy's first. */
function failuresOf(
  verdicts: ModeVerdicts | undefined,
): NodePoolWriteFailure[] {
  return [verdicts?.apply, verdicts?.commit].flatMap(verdict =>
    verdict?.state === 'refused' ? [verdict.failure] : [],
  );
}

/** The first "not connected" answer of the dry runs: the connect step is shown for it. */
export function notConnectedOf(
  verdicts: ModeVerdicts | undefined,
): NodePoolWriteFailure | undefined {
  return failuresOf(verdicts).find(failure => failure.kind === 'not-connected');
}

/** Whether a dry run answered that nothing of the cluster is left: it is already removed. */
export function nothingLeftOf(verdicts: ModeVerdicts | undefined): boolean {
  return failuresOf(verdicts).some(isNothingLeft);
}
