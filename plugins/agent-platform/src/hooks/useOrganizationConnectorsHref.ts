import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  CONNECTOR_OWNER_PARAM,
  withInstallationQuery,
} from '@giantswarm/backstage-plugin-muster-react';
import { musterServersExternalRouteRef } from '../routes';

/**
 * The Connectors list (`/customize/connectors`) of an organization's
 * installation, its Owner filter set to the organization (its namespace):
 * where the organization's connectors are listed. Undefined while muster's
 * route is unbound.
 */
export function useOrganizationConnectorsHref(
  installation: string,
  namespace: string,
): string | undefined {
  const serversRoute = useRouteRef(musterServersExternalRouteRef);
  return serversRoute
    ? withInstallationQuery(serversRoute(), installation, {
        [CONNECTOR_OWNER_PARAM]: namespace,
      })
    : undefined;
}
