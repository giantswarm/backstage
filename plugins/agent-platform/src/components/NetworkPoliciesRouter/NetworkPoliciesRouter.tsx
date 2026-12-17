import { Route, Routes } from 'react-router-dom';
import { PageHeaderActionsProvider } from '@giantswarm/backstage-plugin-ui-react';

import { networkPoliciesRouteRef } from '../../routes';
import { BlockedConnectionsPage } from '../BlockedConnectionsPage';
import { BlockedDestinationRoute } from '../BlockedDestinationPage';
import { QueryClientProvider } from '../QueryClientProvider';
import { RouteRefRedirect } from '../RouteRefRedirect';

/**
 * The pages under `/customize/netpolicies`: `blocked` lists the blocked
 * outgoing connections, `blocked/<installation>/<scheme>/<host>/<port>` is
 * one blocked destination's page; anything else goes to the list, the
 * shell's Customize → Network policies tab. Its own
 * `PageHeaderActionsProvider`, since the page renders without the app's page
 * layout (`noHeader`).
 */
export function NetworkPoliciesRouter() {
  return (
    <QueryClientProvider>
      <PageHeaderActionsProvider>
        <Routes>
          <Route path="blocked" element={<BlockedConnectionsPage />} />
          <Route
            path="blocked/:installation/:scheme/:host/:port"
            element={<BlockedDestinationRoute />}
          />
          <Route
            path="*"
            element={<RouteRefRedirect routeRef={networkPoliciesRouteRef} />}
          />
        </Routes>
      </PageHeaderActionsProvider>
    </QueryClientProvider>
  );
}
