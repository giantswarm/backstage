import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  SoftwareAppsPanel,
  SoftwareAppsProvider,
  SoftwareCatalogPanel,
  useSoftwareAppsCount,
} from '@giantswarm/backstage-plugin-gs';
import { useMainSessionEnd } from '@giantswarm/backstage-plugin-gs-react';
import {
  PageHeaderActionsProvider,
  ShellDocumentTitle,
  ShellPage,
} from '@giantswarm/backstage-plugin-ui-react';
import { softwareRouteRef } from '../routes';
import { SOFTWARE_TAB_IDS, type SoftwareTabId } from '../softwareTabIds';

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
 * area at `/software/<tab>`, `/software` opening the first, Apps. Any other
 * address goes to the first tab.
 */
export function SoftwarePage() {
  return (
    <PageHeaderActionsProvider>
      {/* Until a tab names itself. */}
      <ShellDocumentTitle title="Software" />
      {/* Above every route, so the Apps tab's count and its list read once;
          its query client serves the Catalog tab too. */}
      <SoftwareAppsProvider>
        <Routes>
          <Route index element={<DefaultTabRedirect />} />
          {SOFTWARE_TAB_IDS.map(tab => (
            <Route key={tab} path={tab} element={<SoftwareTab tab={tab} />} />
          ))}
          <Route path="*" element={<DefaultTabRedirect />} />
        </Routes>
      </SoftwareAppsProvider>
    </PageHeaderActionsProvider>
  );
}
