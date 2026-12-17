import { useCallback } from 'react';
import {
  type ConnectorOwnerOf,
  organizationOwnerLabel,
} from '@giantswarm/backstage-plugin-muster-react';
import { PLATFORM_OWNER_KEY } from '@giantswarm/backstage-plugin-gs-common';
import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import { publicOwnerName } from '../lib/publicNamespaces';
import { isOwnerPending, ownerDisplayOf, tenantKindOf } from '../lib/tenants';

/**
 * How muster's Connectors list names the owner of a connector's namespace,
 * in the words of the Models tab's Owner filter: an organization by its
 * display name, a public namespace by its organization's with Public, any other
 * namespace as itself; the platform's namespace as muster's platform key, so
 * the list offers the platform once; nothing while the
 * installation's organizations are read. Inside an
 * `OrganizationDirectoryProvider` (the Customize screen's data).
 */
export function useConnectorOwnerOf(): ConnectorOwnerOf {
  const { directory, platformNamespaceOf, publicOwnerOf, isLoadingOf } =
    useOrganizationDirectory();
  return useCallback(
    (installation: string, namespace: string) => {
      const publicOwner = publicOwnerOf(installation, namespace);
      if (publicOwner) {
        return organizationOwnerLabel(publicOwnerName(publicOwner), true);
      }
      if (isOwnerPending(namespace, directory, isLoadingOf(installation))) {
        return undefined;
      }
      const platform = platformNamespaceOf(installation);
      const kind = tenantKindOf(namespace, directory, platform);
      if (kind === 'platform') {
        return PLATFORM_OWNER_KEY;
      }
      return kind === 'namespace'
        ? namespace
        : ownerDisplayOf(namespace, directory, platform);
    },
    [directory, platformNamespaceOf, publicOwnerOf, isLoadingOf],
  );
}
