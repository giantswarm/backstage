import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { AgentManagerClient } from '../apis/AgentManagerClient';
import { isPlatformNamespace } from '../lib/tenants';
import {
  offersOrganizationPullRequests,
  organizationContentMode,
  organizationModeUnknown,
  type ListedOrganization,
  type OrganizationWriteMode,
} from '../lib/organizations';
import { musterOrganizationsQueryKey } from '../lib/queryKeys';
import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import { agentManagerInfoQuery } from './useAgentManager';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';

/**
 * How a write of the content of the organization in `namespace` goes
 * ({@link organizationContentMode}), asked right before the write. The
 * installation's models' namespace, the platform's its `get_info` names
 * (`namespaces.default`), is no organization's: live, and nothing is read
 * where the directory already knows it. Otherwise `get_info` comes first:
 * the platform's namespace again, and where agent-manager opens no pull
 * requests, or serves no organization tools, the answer is live and nothing
 * more is read. Then the organization comes from `list_organizations`, the
 * read the organization pages share: its organization namespace, or its
 * public namespace (`publicNamespace`), whose content goes the way the
 * organization's does. A namespace the listing does not name is
 * refused, nothing written: a live write there could put live content into an
 * organization applied from git.
 */
export function useOrganizationContentMode(): (
  installation: string,
  namespace: string,
) => Promise<OrganizationWriteMode> {
  const musterApi = useMusterPluginApi();
  const queryClient = useQueryClient();
  const { platformNamespaceOf } = useOrganizationDirectory();
  return useCallback(
    async (installation: string, namespace: string) => {
      if (isPlatformNamespace(namespace, platformNamespaceOf(installation))) {
        return 'apply';
      }
      if (!musterApi) {
        throw new Error('agent-manager is not reachable on this installation.');
      }
      const info = await queryClient.fetchQuery(
        agentManagerInfoQuery(musterApi, installation),
      );
      if (
        isPlatformNamespace(namespace, info.namespaces?.default) ||
        !offersOrganizationPullRequests(info.capabilities)
      ) {
        return 'apply';
      }
      const listing = await queryClient.fetchQuery({
        queryKey: musterOrganizationsQueryKey(installation),
        queryFn: () =>
          new AgentManagerClient(musterApi, installation).listOrganizations(),
        staleTime: 60_000,
      });
      const organization = listing.organizations.find(listed =>
        isOrganizationsNamespace(listed, namespace),
      );
      if (!organization) {
        throw new Error(organizationModeUnknown(namespace));
      }
      return organizationContentMode(organization, true);
    },
    [musterApi, queryClient, platformNamespaceOf],
  );
}

/**
 * The same answer as {@link useOrganizationContentMode}, read while a page
 * renders: `undefined` until it is known, and `apply` wherever the reads fail
 * (the write asks again and refuses then). Pages use it to offer the changes
 * agent-manager makes by pull request.
 */
export function useOrganizationContentModeOf(
  installation: string | undefined,
  namespace: string | undefined,
): OrganizationWriteMode | undefined {
  const musterApi = useMusterPluginApi();
  const { platformNamespaceOf } = useOrganizationDirectory();
  // The installation's models' namespace is no organization's: nothing is
  // read where the directory already knows it.
  const knownPlatform = isPlatformNamespace(
    namespace ?? '',
    platformNamespaceOf(installation ?? ''),
  );
  const info = useQuery({
    ...agentManagerInfoQuery(musterApi, installation ?? ''),
    enabled: Boolean(musterApi && installation && namespace && !knownPlatform),
  });
  const relevant = Boolean(
    musterApi &&
    installation &&
    namespace &&
    !knownPlatform &&
    !isPlatformNamespace(namespace, info.data?.namespaces?.default),
  );
  const commitMode = offersOrganizationPullRequests(info.data?.capabilities);
  const listing = useQuery({
    queryKey: musterOrganizationsQueryKey(installation ?? ''),
    queryFn: () =>
      new AgentManagerClient(musterApi!, installation!).listOrganizations(),
    staleTime: 60_000,
    retry: false,
    enabled: relevant && commitMode,
  });
  if (!relevant) {
    return 'apply';
  }
  if (info.isError || (info.data && !commitMode)) {
    return 'apply';
  }
  if (!info.data) {
    return undefined;
  }
  if (listing.isError) {
    return 'apply';
  }
  if (!listing.data) {
    return undefined;
  }
  return organizationContentMode(
    listing.data.organizations.find(listed =>
      isOrganizationsNamespace(listed, namespace ?? ''),
    ),
    true,
  );
}

/**
 * Whether `namespace` is one of the organization's two: its organization
 * namespace or its public namespace, whose content goes the same way.
 */
function isOrganizationsNamespace(
  listed: Pick<ListedOrganization, 'namespace' | 'publicNamespace'>,
  namespace: string,
): boolean {
  return listed.namespace === namespace || listed.publicNamespace === namespace;
}
