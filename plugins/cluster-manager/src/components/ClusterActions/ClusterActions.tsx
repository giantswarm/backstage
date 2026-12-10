import { useState } from 'react';
import { toastApiRef, useApi } from '@backstage/frontend-plugin-api';
import {
  Button,
  ButtonIcon,
  Flex,
  Menu,
  MenuItem,
  MenuTrigger,
  Text,
} from '@backstage/ui';
import DeleteOutlineIcon from '@material-ui/icons/DeleteOutline';
import MoreVertIcon from '@material-ui/icons/MoreVert';
import {
  DisabledAction,
  MENU_WIDTH,
} from '@giantswarm/backstage-plugin-ui-react';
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
import {
  DeleteClusterDialog,
  type RemovalOutcome,
} from '../DeleteClusterDialog';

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
 * Whether Delete is offered on the cluster page the component renders in,
 * by `delete_cluster`'s rule: a cluster cluster-manager removes, where the
 * installation's cluster-manager offers the tool; not on a cluster already
 * being deleted, which `delete_cluster` leaves alone until it is gone. The
 * open dialog keeps the cluster it opened for (`subject`), so its **Finish
 * removal** and live steps outlast the deletion the page follows. Where the
 * installation's muster has no per-user sign-in, cluster-manager cannot be
 * asked: `disabledReason` says so.
 */
function useDeleteClusterOffer() {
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
  const disabledReason =
    offered && presence === 'sharedIdentity'
      ? sharedIdentityReason('Clusters are deleted through cluster-manager', [
          offered.installationName,
        ])
      : undefined;
  const available =
    subject !== undefined &&
    (opened !== undefined ||
      offersTool(info, CLUSTER_MANAGER_TOOLS.deleteCluster));
  return {
    offered,
    subject,
    opened,
    setOpened,
    disabledReason,
    available,
    commitOffered: offersCommit(info, CLUSTER_MANAGER_TOOLS.deleteCluster),
  };
}

/** The Delete dialog for the cluster the offer opened it for. */
function OfferedDeleteDialog({
  offer,
  onDeleted,
}: {
  offer: ReturnType<typeof useDeleteClusterOffer>;
  onDeleted?: (outcome: RemovalOutcome) => void;
}) {
  const { subject, opened, setOpened } = offer;
  if (!subject) {
    return null;
  }
  return (
    <DeleteClusterDialog
      isOpen={opened !== undefined}
      onOpenChange={isOpen => setOpened(isOpen ? subject : undefined)}
      installation={subject.installationName}
      organization={subject.organization}
      name={subject.name}
      commitOffered={offer.commitOffered}
      onDeleted={onDeleted}
    />
  );
}

/**
 * **Delete** beside a cluster's header on the classic Clusters page
 * (`useDeleteClusterOffer`): disabled, with the reason, where the
 * installation's muster has no per-user sign-in.
 */
export function DeleteClusterAction() {
  const offer = useDeleteClusterOffer();
  if (offer.disabledReason) {
    return (
      <DisabledAction reason={offer.disabledReason}>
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
  if (!offer.available) {
    return null;
  }
  return (
    <>
      {offer.offered && (
        <Button
          variant="secondary"
          size="small"
          destructive
          onPress={() => offer.setOpened(offer.offered)}
        >
          Delete
        </Button>
      )}
      <OfferedDeleteDialog offer={offer} />
    </>
  );
}

/** bui sets a menu item one line high: a disabled one holds its reason too. */
const TWO_LINES = {
  height: 'auto',
  minHeight: '2rem',
  paddingBlock: 'var(--bui-space-1)',
};

/**
 * The kebab menu of the Platform section's cluster page, with **Delete
 * cluster…** by the classic page's rule (`useDeleteClusterOffer`): disabled,
 * with the reason under it, where the installation's muster has no per-user
 * sign-in; no menu where nothing is offered. Once the dialog lets go of the
 * removal it says how the removal stands and calls `onRemoved`, where the
 * app leaves for the clusters list. Renders inside the page's cluster
 * provider, which `useClusterPageTarget` reads.
 */
export function ClusterActionsMenu({ onRemoved }: { onRemoved: () => void }) {
  const toastApi = useApi(toastApiRef);
  const offer = useDeleteClusterOffer();
  const name = offer.subject?.name;
  if (!offer.disabledReason && !offer.available) {
    return null;
  }
  const disabled = Boolean(offer.disabledReason);
  return (
    <>
      {(offer.offered || disabled) && (
        <MenuTrigger>
          <ButtonIcon
            icon={<MoreVertIcon />}
            aria-label="Cluster actions"
            variant="tertiary"
          />
          <Menu maxWidth={MENU_WIDTH}>
            <MenuItem
              color="danger"
              iconStart={<DeleteOutlineIcon />}
              isDisabled={disabled}
              style={disabled ? TWO_LINES : undefined}
              textValue="Delete cluster…"
              onAction={() => offer.setOpened(offer.offered)}
            >
              {disabled ? (
                <Flex direction="column" gap="0.5">
                  <span>Delete cluster…</span>
                  <Text variant="body-small" color="secondary">
                    {offer.disabledReason}
                  </Text>
                </Flex>
              ) : (
                'Delete cluster…'
              )}
            </MenuItem>
          </Menu>
        </MenuTrigger>
      )}
      <OfferedDeleteDialog
        offer={offer}
        onDeleted={outcome => {
          toastApi.post(
            outcome === 'complete'
              ? {
                  title: `${name ?? 'The cluster'} is deleted`,
                  description: 'Nothing of it is left.',
                  status: 'success',
                  timeout: 8000,
                }
              : {
                  title: `${name ?? 'The cluster'} is being deleted`,
                  description:
                    'helm-controller uninstalls it; the list shows it until it is gone.',
                  status: 'success',
                  timeout: 8000,
                },
          );
          onRemoved();
        }}
      />
    </>
  );
}
