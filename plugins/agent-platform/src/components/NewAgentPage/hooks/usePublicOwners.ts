import { useMemo } from 'react';

import { useAgentManagerInfo } from '../../../hooks/useAgentManager';
import {
  ORGANIZATIONS_CAPABILITY,
  type ListedOrganization,
} from '../../../lib/organizations';
import { areChangesOff } from '../../OrganizationPage/OrganizationStatusAlert';
import { useOrganizationDirectory } from '../../OrganizationDirectoryProvider';

/**
 * The organizations whose public namespace the person may create agents in:
 * those they belong to whose public namespace agent-manager lists among the
 * places the person may create in (`get_info`'s `namespaces.managed`, an
 * access review as the person): today the organization's admins. Not one
 * on Pending erase or Erasing, whose changes are off.
 */
export function publicOwnersOf(
  organizations: readonly ListedOrganization[],
  managed: readonly string[] | undefined,
): (ListedOrganization & { publicNamespace: string })[] {
  return organizations.filter(
    (
      organization,
    ): organization is ListedOrganization & {
      publicNamespace: string;
    } =>
      organization.permissions.listAgents &&
      !areChangesOff(organization) &&
      Boolean(organization.publicNamespace) &&
      (managed ?? []).includes(organization.publicNamespace ?? ''),
  );
}

/**
 * The organizations on `installation` whose public namespace the person may
 * create agents in ({@link publicOwnersOf}): where there are any, New agent
 * asks for the Visibility. None where agent-manager serves no organization
 * tools.
 */
export function usePublicOwners(
  installation: string | undefined,
): (ListedOrganization & { publicNamespace: string })[] {
  const { info } = useAgentManagerInfo(installation);
  const { organizationsOf } = useOrganizationDirectory();
  const byOrganization =
    info?.capabilities?.[ORGANIZATIONS_CAPABILITY] === true;
  const mine =
    byOrganization && installation ? organizationsOf(installation) : undefined;
  const managed = info?.namespaces?.managed;
  return useMemo(
    () => (mine ? publicOwnersOf(mine.organizations, managed) : []),
    [mine, managed],
  );
}
