import { useState } from 'react';
import { Button } from '@backstage/ui';
import { DisabledAction } from '@giantswarm/backstage-plugin-ui-react';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the installations and the Clusters page's target are gs's.
import {
  useClusterPageTarget,
  type ClusterPageTarget,
} from '@giantswarm/backstage-plugin-gs';

import {
  useClusterManagerAvailability,
  useClusterManagerInfo,
} from '../../hooks/useClusterManager';
import { useCreateClusterOffer } from '../../hooks/useCreateClusterOffer';
import {
  CLUSTER_MANAGER_TOOLS,
  offersCommit,
  offersTool,
} from '../../lib/clusterManager';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- cluster-manager is reached and signed in to through muster.
import { sharedIdentityReason } from '@giantswarm/backstage-plugin-muster';
import { CreateClusterDialog } from '../CreateClusterDialog';
import { DeleteClusterDialog } from '../DeleteClusterDialog';

/**
 * **Create cluster** beside the Clusters list's header, where an
 * installation's muster registers a cluster-manager that offers
 * `create_cluster`. Where cluster-manager is listed only on installations
 * whose muster has no per-user sign-in, the button is there, disabled, and
 * says why; nothing elsewhere (`useCreateClusterOffer`).
 */
export function CreateClusterAction() {
  const { installations, disabledReason } = useCreateClusterOffer();
  const [isOpen, setOpen] = useState(false);

  if (installations.length === 0) {
    return disabledReason ? (
      <DisabledCreateCluster reason={disabledReason} />
    ) : null;
  }
  return (
    <>
      <Button variant="primary" size="small" onPress={() => setOpen(true)}>
        Create cluster
      </Button>
      <CreateClusterDialog
        isOpen={isOpen}
        onOpenChange={setOpen}
        installations={installations}
      />
    </>
  );
}

/** Create cluster, disabled, saying why. */
export function DisabledCreateCluster({ reason }: { reason: string }) {
  return (
    <DisabledAction reason={reason}>
      {describedBy => (
        <Button
          variant="primary"
          size="small"
          isDisabled
          aria-describedby={describedBy}
        >
          Create cluster
        </Button>
      )}
    </DisabledAction>
  );
}

/**
 * A cluster create_cluster made — rendered by a HelmRelease of its own name in
 * its organization's namespace — and not the installation's own: the only kind
 * `delete_cluster` removes.
 */
function isDeletable(
  target: ClusterPageTarget | undefined,
): target is ClusterPageTarget {
  if (
    !target ||
    target.isManagementCluster ||
    target.name === target.installationName ||
    !target.organization
  ) {
    return false;
  }
  const namespace = `org-${target.organization}`;
  return (
    target.namespace === namespace &&
    target.helmRelease?.name === target.name &&
    target.helmRelease?.namespace === namespace
  );
}

/**
 * **Delete** beside a cluster's header, where the installation's
 * cluster-manager offers `delete_cluster` and the cluster is one it removes;
 * not on a cluster already being deleted, which `delete_cluster` leaves alone
 * until it is gone. The open dialog keeps the cluster it opened for, so its
 * **Finish removal** and live steps outlast the deletion the page follows.
 * Where the installation's muster has no per-user sign-in, cluster-manager
 * cannot be asked, so a cluster it would remove shows Delete disabled, with
 * the reason. `onDeleted`: see `DeleteClusterDialog`.
 */
export function DeleteClusterAction({
  onDeleted,
}: {
  onDeleted?: () => void;
} = {}) {
  const target = useClusterPageTarget();
  const offered =
    isDeletable(target) && !target.isDeleting ? target : undefined;
  const [opened, setOpened] = useState<ClusterPageTarget>();
  const subject = opened ?? offered;
  const { presenceOf } = useClusterManagerAvailability(
    subject ? [subject.installationName] : [],
  );
  const presence = subject ? presenceOf(subject.installationName) : 'unknown';
  const reachable = subject !== undefined && presence === 'available';
  const { info } = useClusterManagerInfo(
    reachable ? subject.installationName : undefined,
  );

  if (offered && presence === 'sharedIdentity') {
    return (
      <DisabledAction
        reason={sharedIdentityReason(
          'Clusters are deleted through cluster-manager',
          [offered.installationName],
        )}
      >
        {describedBy => (
          <Button
            variant="secondary"
            size="small"
            destructive
            isDisabled
            aria-describedby={describedBy}
          >
            Delete
          </Button>
        )}
      </DisabledAction>
    );
  }
  if (
    !subject ||
    (!opened && !offersTool(info, CLUSTER_MANAGER_TOOLS.deleteCluster))
  ) {
    return null;
  }
  return (
    <>
      {offered && (
        <Button
          variant="secondary"
          size="small"
          destructive
          onPress={() => setOpened(offered)}
        >
          Delete
        </Button>
      )}
      <DeleteClusterDialog
        isOpen={opened !== undefined}
        onOpenChange={isOpen => setOpened(isOpen ? subject : undefined)}
        installation={subject.installationName}
        organization={subject.organization}
        name={subject.name}
        commitOffered={offersCommit(info, CLUSTER_MANAGER_TOOLS.deleteCluster)}
        onDeleted={onDeleted}
      />
    </>
  );
}
