import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { toastApiRef, useApi } from '@backstage/frontend-plugin-api';
import { Button } from '@backstage/ui';
import {
  DisabledAction,
  MoreActionsMenu,
  type MoreActionsMenuItem,
} from '@giantswarm/backstage-plugin-ui-react';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the Clusters page's target is gs's.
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

/** The id of Delete cluster… in the page's ⋮ menu. */
const DELETE_ITEM_ID = 'delete-cluster';

/** Opens the Delete dialog of `ClusterDeletionProvider` for a cluster. */
const ClusterDeletionContext = createContext<
  ((target: ClusterPageTarget) => void) | undefined
>(undefined);

/**
 * Holds the Delete dialog of the Platform section's cluster page above the
 * page, so that it outlasts the page: once the cluster is gone, the page
 * reads it no more and shows that, taking its header and ⋮ menu away, while
 * the dialog still watches the removal and offers **Finish removal**. Once
 * the dialog lets go of the removal it says how the removal stands and calls
 * `onRemoved`, where the app leaves for the clusters list.
 * `ClusterMoreActionsMenu` below it opens the dialog.
 */
export function ClusterDeletionProvider({
  onRemoved,
  children,
}: {
  onRemoved: () => void;
  children: ReactNode;
}) {
  const toastApi = useApi(toastApiRef);
  const [opened, setOpened] = useState<ClusterPageTarget>();
  // The dialog keeps the cluster it was opened for: once closed, it is
  // unmounted, and a reopening starts afresh.
  const [subject, setSubject] = useState<ClusterPageTarget>();
  const { info } = useClusterManagerInfo(subject?.installationName);
  const open = useCallback((target: ClusterPageTarget) => {
    setSubject(target);
    setOpened(target);
  }, []);
  const name = subject?.name;
  return (
    <ClusterDeletionContext.Provider value={open}>
      {children}
      {subject && opened && (
        <DeleteClusterDialog
          isOpen
          onOpenChange={isOpen => {
            if (!isOpen) {
              setOpened(undefined);
            }
          }}
          installation={subject.installationName}
          organization={subject.organization}
          name={subject.name}
          commitOffered={offersCommit(
            info,
            CLUSTER_MANAGER_TOOLS.deleteCluster,
          )}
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
      )}
    </ClusterDeletionContext.Provider>
  );
}

/**
 * The ⋮ menu of the Platform section's cluster page: the page's own `items`,
 * then **Delete cluster…** by the classic page's rule
 * (`useDeleteClusterOffer`), set apart from them, disabled with the reason
 * where the installation's muster has no per-user sign-in, and left out
 * where nothing is offered. It opens the dialog of the
 * `ClusterDeletionProvider` above the page. Renders inside the page's
 * cluster provider, which `useClusterPageTarget` reads
 * (`PlatformClusterPage`'s `renderMenu`).
 */
export function ClusterMoreActionsMenu({
  items,
}: {
  items: MoreActionsMenuItem[];
}) {
  const open = useContext(ClusterDeletionContext);
  const offer = useDeleteClusterOffer();
  const disabled = Boolean(offer.disabledReason);
  const offered = open && offer.offered && offer.available;
  const withDelete: MoreActionsMenuItem[] = useMemo(
    () =>
      offered || disabled
        ? [
            ...items,
            {
              id: DELETE_ITEM_ID,
              label: 'Delete cluster…',
              danger: true,
              separatorBefore: items.length > 0,
              isDisabled: disabled,
              disabledReason: offer.disabledReason,
              onAction: () => {
                if (offer.offered) {
                  open?.(offer.offered);
                }
              },
            },
          ]
        : items,
    [items, offered, disabled, offer.disabledReason, offer.offered, open],
  );
  return <MoreActionsMenu items={withDelete} />;
}
