import { Alert } from '@backstage/ui';

import { CLUSTER_MANAGER_SERVER } from '../../../lib/clusterManager';
import { ClusterManagerCommitOutcome } from '../../ClusterManagerCommitOutcome';
import { NotConnectedAlert } from '../../NotConnectedAlert';
import { PartialWriteOutcome } from '../../PartialWriteOutcome';
import type { CreateClusterForm } from '../../../hooks/useCreateClusterForm';

/**
 * What became of the create: cluster-manager's refusal, the sign-in it needs,
 * a Deploy that stopped partway (with Continue), a Deploy applied, or the pull
 * request of a Commit.
 */
export function CreateClusterOutcome({
  form,
  onContinue,
}: {
  form: CreateClusterForm;
  /** Continue after a partial Deploy: the same write again. */
  onContinue: () => void;
}) {
  const { write, notConnected, target, applied, committed } = form;
  return (
    <>
      {write.failure && write.failure.kind !== 'not-connected' && (
        <Alert
          status="danger"
          title="cluster-manager refused"
          description={write.failure.message}
        />
      )}
      {notConnected && target && (
        <NotConnectedAlert
          installation={target}
          message={notConnected.message}
          signInRequired={notConnected.signInRequired}
          action="Clusters are created"
          server={CLUSTER_MANAGER_SERVER}
          // Signed in: the refusal is cleared, and dry runs that were refused
          // ask again. Deploy and Commit are the person's to press again, on
          // the review they see.
          onSignedIn={form.onSignedIn}
        />
      )}
      {applied?.partial && (
        <PartialWriteOutcome
          result={applied}
          action="Deploy"
          onContinue={onContinue}
          isBusy={write.isBusy}
        />
      )}
      {applied && !applied.partial && (
        <Alert
          status="success"
          title={`Cluster ${applied.cluster} applied as you`}
          description="helm-controller installs it now; the Clusters list shows it as it comes up."
        />
      )}
      {committed?.commit && (
        <ClusterManagerCommitOutcome commit={committed.commit} />
      )}
    </>
  );
}
