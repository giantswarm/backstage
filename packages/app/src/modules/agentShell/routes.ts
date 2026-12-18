import {
  createRouteRef,
  createSubRouteRef,
} from '@backstage/frontend-plugin-api';
import homePlugin from '@backstage/plugin-home/alpha';

export const customizeRouteRef = createRouteRef();

/** The Platform section (`/platform`), where the deployment turned it on. */
export const platformRouteRef = createRouteRef();

/** The Platform section's clusters list, `/platform/clusters`. */
export const platformClustersRouteRef = createSubRouteRef({
  parent: platformRouteRef,
  path: '/clusters',
});

/** The Platform section's environments list, `/platform/environments`. */
export const platformEnvironmentsRouteRef = createSubRouteRef({
  parent: platformRouteRef,
  path: '/environments',
});

/** An environment's page in the Platform section, `/platform/environments/<installation>`. */
export const platformEnvironmentRouteRef = createSubRouteRef({
  parent: platformRouteRef,
  path: '/environments/:name',
});

/** The first step of creating a cluster, `/platform/clusters/new`. */
export const platformNewClusterRouteRef = createSubRouteRef({
  parent: platformRouteRef,
  path: '/clusters/new',
});

/** The review step of creating a cluster, `/platform/clusters/new/review`. */
export const platformNewClusterReviewRouteRef = createSubRouteRef({
  parent: platformRouteRef,
  path: '/clusters/new/review',
});

/**
 * A cluster's page in the Platform section,
 * `/platform/clusters/<installation>/<namespace>/<name>`.
 */
export const platformClusterRouteRef = createSubRouteRef({
  parent: platformRouteRef,
  path: '/clusters/:installationName/:namespace/:name',
});

/** The Software section (`/software`), where the deployment turned it on. */
export const softwareRouteRef = createRouteRef();

/** The Software section's apps list, `/software/apps`. */
export const softwareAppsRouteRef = createSubRouteRef({
  parent: softwareRouteRef,
  path: '/apps',
});

/** The Software section's software catalog, `/software/catalog`. */
export const softwareCatalogRouteRef = createSubRouteRef({
  parent: softwareRouteRef,
  path: '/catalog',
});

/**
 * The shell's home (`/`), the new-session screen. The home plugin's own root
 * route, which the shell's home page takes over (`AgentShellHomePage`) as the
 * classic home page does (`HomePageOverride`), so links to it resolve to `/`
 * in both shells.
 */
export const homeRouteRef = homePlugin.routes.root;
