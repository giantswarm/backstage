import { useMemo } from 'react';
import { moveModeOf, type AgentMoveTarget } from '../lib/agentMoves';
import type { WriteMode } from '../lib/agentManager';
import type { ListedOrganization } from '../lib/organizations';
import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import { areChangesOff } from '../components/OrganizationPage/OrganizationStatusAlert';
import { usePublicNamespaceAccess } from './useOrganizationAccess';

/** The move an agent's page offers: to its organization's public namespace, or back. */
export type AgentMoveOffer = {
  to: AgentMoveTarget;
  /** The organization's name, `move_agent`'s `organization`. */
  organization: string;
  /** The organization as the page names it. */
  organizationLabel: string;
  /** A pull request instead of a live write: the agent is applied from git. */
  mode?: 'commit';
};

/**
 * The organization `namespace` belongs to on `installation`, among the
 * person's, and which of its two namespaces it is.
 */
export function organizationSideOf(
  organizations: readonly ListedOrganization[],
  namespace: string,
):
  { organization: ListedOrganization; side: 'private' | 'public' } | undefined {
  for (const organization of organizations) {
    if (organization.namespace === namespace) {
      return { organization, side: 'private' };
    }
    if (organization.publicNamespace === namespace) {
      return { organization, side: 'public' };
    }
  }
  return undefined;
}

/**
 * Whether the agent's page offers moving it between its organization's two
 * namespaces, and which way: an agent of the organization namespace goes to
 * the public one, a public agent back. Offered only where the person may
 * write both namespaces (`usePublicNamespaceAccess`, today the
 * organization's admins), where the agent's writes are offered at all
 * (`writeMode`, and by pull request for one applied from git), and not while
 * the organization's changes are off (Pending erase, Erasing). Not for an
 * agent being removed, nor one whose ownership agent-manager has not
 * answered (`get_agent` refused or failed): it may be applied from git, and a
 * move rewrites both namespaces.
 */
export function useAgentMoveOffer({
  installation,
  namespace,
  managed,
  writeMode,
  deleting = false,
}: {
  installation: string;
  namespace: string;
  /** agent-manager's `managed` for the agent; none while it has not answered. */
  managed: string | undefined;
  /** Whether the agent's release is being removed. */
  deleting?: boolean;
  /** How the agent's other writes go (`agentWriteMode`); none while undecided. */
  writeMode: WriteMode | undefined;
}): AgentMoveOffer | undefined {
  const { organizationsOf } = useOrganizationDirectory();
  const listing = organizationsOf(installation);
  const found = useMemo(
    () => organizationSideOf(listing?.organizations ?? [], namespace),
    [listing, namespace],
  );
  const organization = found?.organization;
  const access = usePublicNamespaceAccess(
    installation,
    organization?.namespace ?? '',
    organization?.namespace ? organization.publicNamespace : undefined,
  );
  const allowedToPublic = access.createAgents && access.moveToPublic;
  const allowedToPrivate = access.createAgents && access.moveToPrivate;
  return useMemo(() => {
    if (
      !found ||
      writeMode === undefined ||
      managed === undefined ||
      deleting
    ) {
      return undefined;
    }
    const { organization: listed, side } = found;
    if (areChangesOff(listed)) {
      return undefined;
    }
    const mode = moveModeOf(managed);
    if (mode === undefined || (mode === 'commit' && writeMode !== 'commit')) {
      return undefined;
    }
    if (!(side === 'private' ? allowedToPublic : allowedToPrivate)) {
      return undefined;
    }
    return {
      to: side === 'private' ? 'public' : 'private',
      organization: listed.name,
      organizationLabel: listed.displayName || listed.name,
      ...(mode === 'commit' ? { mode } : {}),
    } satisfies AgentMoveOffer;
  }, [found, writeMode, managed, deleting, allowedToPublic, allowedToPrivate]);
}
