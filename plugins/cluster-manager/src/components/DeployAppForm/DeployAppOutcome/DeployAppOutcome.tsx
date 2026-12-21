import { Alert } from '@backstage/ui';

import { CLUSTER_MANAGER_SERVER } from '../../../lib/clusterManager';
import type { DeployAppForm } from '../../../hooks/useDeployAppForm';
import { ClusterManagerCommitOutcome } from '../../ClusterManagerCommitOutcome';
import { NotConnectedAlert } from '../../NotConnectedAlert';
import { PartialWriteOutcome } from '../../PartialWriteOutcome';

/**
 * What became of the write: cluster-manager's refusal (a declined approval
 * among them), the sign-in it needs, a Deploy that stopped partway (with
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
      {failure &&
        failure.kind !== 'not-connected' &&
        (isApprovalWithheld(failure.message) ? (
          <Alert
            status="warning"
            title="Not deployed: the approval was not given"
            description={`Nothing was written. ${form.mode === 'commit' ? 'Commit' : 'Deploy'} asks for approval again.`}
          />
        ) : (
          <Alert
            status="danger"
            title="cluster-manager refused"
            description={failure.message}
          />
        ))}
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

/** Whether muster did not run the write because the person withheld the approval. */
function isApprovalWithheld(message: string): boolean {
  return /approval_(declined|not_given)/.test(message);
}
