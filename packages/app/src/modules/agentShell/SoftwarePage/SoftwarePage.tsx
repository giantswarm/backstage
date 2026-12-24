import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useMemo } from 'react';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  SoftwareAppRoute,
  SoftwareAppsPanel,
  SoftwareAppsProvider,
  SoftwareCatalogEntityRoute,
  type SoftwareLinks,
  SoftwareLinksProvider,
  SoftwareCatalogPanel,
  useSoftwareAppsCount,
} from '@giantswarm/backstage-plugin-gs';
import { useMainSessionEnd } from '@giantswarm/backstage-plugin-gs-react';
import {
  DeployAppPage,
  type DeployAppLinks,
} from '@giantswarm/backstage-plugin-cluster-manager';
import { parseEntityRef } from '@backstage/catalog-model';
import {
  PageHeaderActionsProvider,
  ShellDocumentTitle,
  ShellPage,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  platformClusterRouteRef,
  softwareAppRouteRef,
  softwareAppsRouteRef,
  softwareCatalogEntityRouteRef,
  softwareCatalogRouteRef,
  softwareDeployAppClusterRouteRef,
  softwareDeployAppConfigurationRouteRef,
  softwareDeployAppReviewRouteRef,
  softwareDeployAppRouteRef,
  softwareRouteRef,
  softwareWorkloadRouteRef,
} from '../routes';
import { SOFTWARE_TAB_IDS, type SoftwareTabId } from '../softwareTabIds';
import { softwareCatalogEntityContent } from './catalogEntityContent';

const SOFTWARE_TAB_TITLES: Record<SoftwareTabId, string> = {
  apps: 'Apps',
  catalog: 'Catalog',
};

const SOFTWARE_TAB_DESCRIPTIONS: Record<SoftwareTabId, string> = {
  apps: 'The apps that run in your environments.',
  catalog: 'The components, APIs and other entities of your software catalog.',
};

const SOFTWARE_TAB_PANELS: Record<SoftwareTabId, () => JSX.Element> = {
  apps: SoftwareAppsPanel,
  catalog: SoftwareCatalogPanel,
};

const DEFAULT_TAB: SoftwareTabId = SOFTWARE_TAB_IDS[0];

/**
 * This page's own path, through the route ref it is mounted at. It always
 * resolves on this page; rendered anywhere else, it fails loudly rather than
 * link to a guess.
 */
function useSoftwarePath(): string {
  const softwareLink = useRouteRef(softwareRouteRef);
  if (!softwareLink) {
    throw new Error('The Software page is not mounted at softwareRouteRef');
  }
  return softwareLink();
}

/**
 * The section's addresses for its pages in the gs plugin, through this
 * page's route refs; a cluster's page where the Platform section is mounted.
 */
function useSoftwareLinks(): SoftwareLinks {
  const software = useSoftwarePath();
  const appsLink = useRouteRef(softwareAppsRouteRef);
  const appLink = useRouteRef(softwareAppRouteRef);
  const workloadLink = useRouteRef(softwareWorkloadRouteRef);
  const catalogLink = useRouteRef(softwareCatalogRouteRef);
  const entityLink = useRouteRef(softwareCatalogEntityRouteRef);
  // Undefined where the deployment did not turn the Platform section on.
  const clusterLink = useRouteRef(platformClusterRouteRef);
  return useMemo(() => {
    if (!appsLink || !appLink || !workloadLink || !catalogLink || !entityLink) {
      throw new Error('The Software page is not mounted at softwareRouteRef');
    }
    return {
      software,
      apps: appsLink(),
      app: address =>
        'cluster' in address
          ? workloadLink({
              installationName: address.installationName,
              kind: address.kind,
              cluster: address.cluster,
              namespace: address.namespace,
              name: address.name,
            })
          : appLink({
              installationName: address.installationName,
              kind: address.kind,
              namespace: address.namespace,
              name: address.name,
            }),
      catalog: catalogLink(),
      entity: ref =>
        entityLink({
          kind: ref.kind.toLocaleLowerCase('en-US'),
          namespace: ref.namespace,
          name: ref.name,
        }),
      cluster: clusterLink ? params => clusterLink(params) : undefined,
    };
  }, [
    software,
    appsLink,
    appLink,
    workloadLink,
    catalogLink,
    entityLink,
    clusterLink,
  ]);
}

/** The Deploy flow's addresses, through this page's route refs. */
function useDeployAppLinks(): DeployAppLinks {
  const links = useSoftwareLinks();
  const appLink = useRouteRef(softwareAppRouteRef);
  const version = useRouteRef(softwareDeployAppRouteRef);
  const cluster = useRouteRef(softwareDeployAppClusterRouteRef);
  const configuration = useRouteRef(softwareDeployAppConfigurationRouteRef);
  const review = useRouteRef(softwareDeployAppReviewRouteRef);
  return useMemo(() => {
    if (!appLink || !version || !cluster || !configuration || !review) {
      throw new Error('The Software page is not mounted at softwareRouteRef');
    }
    const steps = {
      version: version(),
      cluster: cluster(),
      configuration: configuration(),
      review: review(),
    };
    return {
      step: step => steps[step],
      entity: entityRef => {
        try {
          return links.entity?.(parseEntityRef(entityRef));
        } catch {
          // Not an entity reference: Close goes to the catalog.
          return undefined;
        }
      },
      catalog: links.catalog ?? links.apps,
      app: params => appLink(params),
    };
  }, [links, appLink, version, cluster, configuration, review]);
}

function SoftwareDeployAppPage() {
  return <DeployAppPage links={useDeployAppLinks()} />;
}

/** Opens the first tab, keeping the query string. */
function DefaultTabRedirect() {
  const { search } = useLocation();
  const software = useSoftwarePath();
  return (
    <Navigate to={{ pathname: `${software}/${DEFAULT_TAB}`, search }} replace />
  );
}

function SoftwareTab({ tab }: { tab: SoftwareTabId }) {
  const appsCount = useSoftwareAppsCount();
  // Without the portal session nothing can be read, and a count of 0 would
  // claim there is nothing: the count is left out.
  const sessionEnd = useMainSessionEnd();
  const title = SOFTWARE_TAB_TITLES[tab];
  const Panel = SOFTWARE_TAB_PANELS[tab];
  return (
    <ShellPage
      width="full"
      title="Software"
      documentTitle={[title, 'Software']}
      description={SOFTWARE_TAB_DESCRIPTIONS[tab]}
      tabs={SOFTWARE_TAB_IDS.map(id => ({
        id,
        path: id,
        title: SOFTWARE_TAB_TITLES[id],
        // The catalog has no count: its list counts what its filters keep,
        // and the Components it opens with are not the whole catalog.
        count: id === 'apps' && !sessionEnd ? appsCount : undefined,
      }))}
    >
      <Panel />
    </ShellPage>
  );
}

/**
 * The shell's Software section, where the deployment turned it on: a tab per
 * area at `/software/<tab>`, `/software` opening the first, Apps, and an
 * app's page at `/software/apps/<installation>/<kind>/<namespace>/<name>`
 * (an App or a HelmRelease) or
 * `/software/apps/<installation>/<kind>/<cluster>/<namespace>/<name>` (a
 * workload only Mimir reports), with its tabs under it, and a catalog
 * entity's page at `/software/catalog/<kind>/<namespace>/<name>`, with its
 * tabs under it, and deploying a catalog app at
 * `/software/apps/deploy?entity=<ref>` with its steps under it. Any other
 * address goes to the first tab.
 */
export function SoftwarePage() {
  return (
    <PageHeaderActionsProvider>
      {/* Until a tab names itself. */}
      <ShellDocumentTitle title="Software" />
      <SoftwareLinksProvider links={useSoftwareLinks()}>
        {/* Above every route, so the Apps tab's count and its list read
            once; its query client serves an app's page and the Catalog tab
            too. */}
        <SoftwareAppsProvider>
          <Routes>
            <Route index element={<DefaultTabRedirect />} />
            {SOFTWARE_TAB_IDS.map(tab => (
              <Route key={tab} path={tab} element={<SoftwareTab tab={tab} />} />
            ))}
            {/* Before the app pages: a static segment, which outranks an
                installation named deploy. */}
            <Route path="apps/deploy/*" element={<SoftwareDeployAppPage />} />
            {/* The kind says which shape the rest of the address has. */}
            <Route
              path="apps/:installationName/:kind/*"
              element={<SoftwareAppRoute />}
            />
            {/* An entity of the catalog: kind first, the namespace always. */}
            <Route
              path="catalog/:kind/*"
              element={
                <SoftwareCatalogEntityRoute {...softwareCatalogEntityContent} />
              }
            />
            <Route path="*" element={<DefaultTabRedirect />} />
          </Routes>
        </SoftwareAppsProvider>
      </SoftwareLinksProvider>
    </PageHeaderActionsProvider>
  );
}
