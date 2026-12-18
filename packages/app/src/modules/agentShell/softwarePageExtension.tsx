import { PageBlueprint } from '@backstage/frontend-plugin-api';
import { softwareSectionOn } from './softwareSection';
import { softwareRouteRef } from './routes';

/**
 * The shell's Software section (`/software`, `page:app/agent-shell-software`):
 * the apps the portal reads, one routed tab per area. Mounted only where the
 * shell is available and the deployment turned the section on
 * (`gs.features.softwareSection.enabled`); elsewhere neither the route nor
 * the rail item exists.
 */
export const agentShellSoftwarePage = PageBlueprint.make({
  name: 'agent-shell-software',
  if: softwareSectionOn,
  params: {
    noHeader: true,
    // eslint-disable-next-line giantswarm/no-restricted-syntax -- the Software page's route definition
    path: '/software',
    routeRef: softwareRouteRef,
    loader: async () => {
      const { SoftwarePage } = await import('./SoftwarePage');
      return <SoftwarePage />;
    },
  },
});
