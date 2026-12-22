import { Alert } from '@backstage/ui';

import { CLUSTER_MANAGER_SERVER } from '../../../lib/clusterManager';
import type { DeployAppForm } from '../../../hooks/useDeployAppForm';
import { ClusterManagerCommitOutcome } from '../../ClusterManagerCommitOutcome';
import { NotConnectedAlert } from '../../NotConnectedAlert';
import { PartialWriteOutcome } from '../../PartialWriteOutcome';

/**
 * What became of the write: an approval the person declined or left
 * undecided (nothing was written, or nothing more after a partial Deploy), cluster-manager's refusal, the sign-in it
 * needs, a Deploy that stopped partway (with
 * Continue), or the pull request of a Commit. A Deploy applied whole leaves
 * the page for the release's own.
 */
export function DeployAppOutcome({
  form,
  onContinue,
}: {
  form: DeployAppForm;
  /** Continue after a partial Deploy: the same write again. */
  onContinue: () => void;
}) {
  const { failure, notConnected, target, applied, committed } = form;
  return (
    <>
      {form.withheld && (
        <Alert
          status="warning"
          title={
            form.isPartial
              ? 'Not continued: the approval was not given'
              : 'Not deployed: the approval was not given'
          }
          description={
            form.isPartial
              ? 'Nothing more was written: the objects below are still pending. Continue asks for approval again.'
              : `Nothing was written. ${form.mode === 'commit' ? 'Commit' : 'Deploy'} asks for approval again.`
          }
        />
      )}
      {failure && failure.kind !== 'not-connected' && (
        <Alert
          status="danger"
          title="cluster-manager refused"
          description={failure.message}
        />
      )}
      {notConnected && target && (
        <NotConnectedAlert
          installation={target}
          message={notConnected.message}
          signInRequired={notConnected.signInRequired}
          action="Apps are deployed"
          server={CLUSTER_MANAGER_SERVER}
          onSignedIn={form.onSignedIn}
        />
      )}
      {applied?.partial && (
        <PartialWriteOutcome
          result={applied}
          action="Deploy"
          onContinue={onContinue}
          isBusy={form.isBusy}
        />
      )}
      {committed?.commit && (
        <ClusterManagerCommitOutcome commit={committed.commit} />
      )}
    </>
  );
}
