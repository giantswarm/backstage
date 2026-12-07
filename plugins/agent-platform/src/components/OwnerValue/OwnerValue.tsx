import { useRouteRef } from '@backstage/frontend-plugin-api';
import { Link, Skeleton } from '@backstage/ui';
import { InfoHint } from '@giantswarm/backstage-plugin-ui-react';

import { organizationDetailRouteRef } from '../../routes';
import type { OrganizationNamespace } from '../../lib/organizations';
import {
  isOwnerPending,
  isPlatformNamespace,
  organizationOf,
  ownerDisplayOf,
} from '../../lib/tenants';
import { publicOwnerName } from '../../lib/publicNamespaces';
import { useOrganizationDirectory } from '../OrganizationDirectoryProvider';
import { PublicBadge } from '../PublicBadge';

/** What an agent owned by the platform means. */
export const PLATFORM_OWNER_HINT = 'Available to all organizations';

export type OwnerValueProps = {
  /** The agent's namespace. */
  namespace: string;
  /**
   * The agent's installation: its `get_info` names the platform's namespace
   * there, and an organization links to its page there.
   */
  installation: string;
  className?: string;
};

/** An organization's name, linking to its page. */
function OrganizationLink({
  installation,
  organization,
  label,
}: {
  installation: string;
  organization: Pick<OrganizationNamespace, 'organization'>;
  label: string;
}) {
  const organizationRoute = useRouteRef(organizationDetailRouteRef);
  const href = organizationRoute?.({
    installation,
    name: organization.organization,
  });
  return href ? <Link href={href}>{label}</Link> : <>{label}</>;
}

/**
 * Who an agent belongs to, as a value under the label "Owner": the
 * organization's display name (its name where it has none), linking to the organization's page, as
 * agent-manager names the namespace's organization; or, for an agent in the
 * platform's namespace that the installation's `get_info` names, which is no
 * organization, "Platform" with an info icon that says it is available to all
 * of them. The icon is a button (`InfoHint`): its tooltip shows on hover and
 * keyboard focus, and a press opens the same text. An agent of an
 * organization's public namespace names that organization, with the Public
 * badge and an info icon that says what it means; the name links only where
 * the person's organizations list it, since its page answers nobody else.
 * While the installation's answers are still read, a namespace no
 * organization is known for shows a placeholder, never an owner that then
 * changes; where they could not be read, the namespace as it is.
 */
export function OwnerValue({
  namespace,
  installation,
  className,
}: OwnerValueProps) {
  const {
    directory,
    platformNamespaceOf,
    isLoadingOf,
    publicOwnerOf,
    organizationsOf,
  } = useOrganizationDirectory();
  const publicOwner = publicOwnerOf(installation, namespace);
  if (publicOwner) {
    const label = publicOwnerName(publicOwner);
    const listed = organizationsOf(installation)?.organizations.some(
      organization => organization.name === publicOwner.organization,
    );
    return (
      <span className={className}>
        {listed ? (
          <OrganizationLink
            installation={installation}
            organization={publicOwner}
            label={label}
          />
        ) : (
          label
        )}{' '}
        <PublicBadge owner={publicOwner} />
      </span>
    );
  }
  if (isOwnerPending(namespace, directory, isLoadingOf(installation))) {
    return (
      <span className={className} role="status" aria-label="Reading the owner">
        <Skeleton width="80px" height="14px" />
      </span>
    );
  }
  const platform = platformNamespaceOf(installation);
  const owner = ownerDisplayOf(namespace, directory, platform);
  if (!isPlatformNamespace(namespace, platform)) {
    const organization = organizationOf(namespace, directory);
    return (
      <span className={className}>
        {organization ? (
          <OrganizationLink
            installation={installation}
            organization={organization}
            label={owner}
          />
        ) : (
          owner
        )}
      </span>
    );
  }
  return (
    <span className={className}>
      {owner}{' '}
      <InfoHint label="What Platform means" size="medium">
        {PLATFORM_OWNER_HINT}
      </InfoHint>
    </span>
  );
}
