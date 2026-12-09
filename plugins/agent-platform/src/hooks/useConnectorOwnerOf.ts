import { useCallback } from 'react';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- The Connectors list and its Owner filter are muster's.
import {
  type ConnectorOwnerOf,
  PLATFORM_OWNER_KEY,
} from '@giantswarm/backstage-plugin-muster';
import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import { publicOwnerName } from '../lib/publicNamespaces';
import { isOwnerPending, ownerDisplayOf, tenantKindOf } from '../lib/tenants';

/**
 * How muster's Connectors list names the owner of a connector's namespace,
 * in the words of the Models tab's Owner filter: an organization by its
 * display name, a public namespace by its organization's, any other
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
        return publicOwnerName(publicOwner);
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
