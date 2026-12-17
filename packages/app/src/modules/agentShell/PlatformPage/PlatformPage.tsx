import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import { useCallback, useMemo } from 'react';
import {
  PlatformClusterRoute,
  PlatformClustersPanel,
  PlatformClustersProvider,
  PlatformEnvironmentRoute,
  PlatformEnvironmentsPanel,
  type PlatformLinks,
  PlatformLinksProvider,
  usePlatformClustersCount,
} from '@giantswarm/backstage-plugin-gs';
import { useMainSessionEnd } from '@giantswarm/backstage-plugin-gs-react';
import {
  CreateClusterButton,
  CreateClusterPage,
  type CreateClusterLinks,
  ClusterDeletionProvider,
  ClusterMoreActionsMenu,
} from '@giantswarm/backstage-plugin-cluster-manager';
import {
  type MoreActionsMenuItem,
  PageHeaderActionsProvider,
  ShellDocumentTitle,
  ShellPage,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  platformClusterRouteRef,
  platformClustersRouteRef,
  platformEnvironmentRouteRef,
  platformEnvironmentsRouteRef,
  platformNewClusterReviewRouteRef,
  platformNewClusterRouteRef,
  platformRouteRef,
} from '../routes';
import { PLATFORM_TAB_IDS, type PlatformTabId } from '../platformTabIds';

const PLATFORM_TAB_TITLES: Record<PlatformTabId, string> = {
  clusters: 'Clusters',
  environments: 'Environments',
};

const DEFAULT_TAB: PlatformTabId = PLATFORM_TAB_IDS[0];

/**
 * This page's own path, through the route ref it is mounted at. It always
 * resolves on this page; rendered anywhere else, it fails loudly rather than
 * link to a guess.
 */
function usePlatformPath(): string {
  const platformLink = useRouteRef(platformRouteRef);
  if (!platformLink) {
    throw new Error('The Platform page is not mounted at platformRouteRef');
  }
  return platformLink();
}

/**
 * The section's addresses for its pages in the gs plugin, through this
 * page's route refs.
 */
function usePlatformLinks(): PlatformLinks {
  const platform = usePlatformPath();
  const clustersLink = useRouteRef(platformClustersRouteRef);
  const clusterLink = useRouteRef(platformClusterRouteRef);
  const environmentsLink = useRouteRef(platformEnvironmentsRouteRef);
  const environmentLink = useRouteRef(platformEnvironmentRouteRef);
  return useMemo(() => {
    if (
      !clustersLink ||
      !clusterLink ||
      !environmentsLink ||
      !environmentLink
    ) {
      throw new Error('The Platform page is not mounted at platformRouteRef');
    }
    return {
      platform,
      clusters: clustersLink(),
      cluster: params => clusterLink(params),
      environments: environmentsLink(),
      environment: name => environmentLink({ name }),
    };
  }, [platform, clustersLink, clusterLink, environmentsLink, environmentLink]);
}

/** The create-cluster page's addresses, through this page's route refs. */
function useCreateClusterLinks(): CreateClusterLinks {
  const links = usePlatformLinks();
  const newCluster = useRouteRef(platformNewClusterRouteRef);
  const newClusterReview = useRouteRef(platformNewClusterReviewRouteRef);
  return useMemo(() => {
    if (!newCluster || !newClusterReview) {
      throw new Error('The Platform page is not mounted at platformRouteRef');
    }
    return {
      details: newCluster(),
      review: newClusterReview(),
      clusters: links.clusters,
      cluster: links.cluster,
    };
  }, [links, newCluster, newClusterReview]);
}

/** Create cluster on the clusters list, opening the create page. */
function PlatformCreateClusterButton() {
  const { details } = useCreateClusterLinks();
  return <CreateClusterButton href={details} />;
}

function PlatformCreateClusterPage() {
  return <CreateClusterPage links={useCreateClusterLinks()} />;
}

/**
 * A cluster's page, with Delete in its header: once a deletion is under way,
 * the clusters list, where the cluster shows as being deleted.
 */
function PlatformClusterPageWithActions() {
  const { clusters } = usePlatformLinks();
  const navigate = useNavigate();
  const renderMenu = useCallback(
    (items: MoreActionsMenuItem[]) => <ClusterMoreActionsMenu items={items} />,
    [],
  );
  // Above the page, so that the Delete dialog outlasts the cluster's page
  // once the cluster is gone.
  return (
    <ClusterDeletionProvider onRemoved={() => navigate(clusters)}>
      <PlatformClusterRoute renderMenu={renderMenu} />
    </ClusterDeletionProvider>
  );
}

/** Opens the first tab, keeping the query string. */
function DefaultTabRedirect() {
  const { search } = useLocation();
  const platform = usePlatformPath();
  return (
    <Navigate to={{ pathname: `${platform}/${DEFAULT_TAB}`, search }} replace />
  );
}

function PlatformTab({ tab }: { tab: PlatformTabId }) {
  const clustersCount = usePlatformClustersCount();
  // Without the portal session nothing can be read, and a count of 0 would
  // claim there is nothing: the count is left out.
  const sessionEnd = useMainSessionEnd();
  const title = PLATFORM_TAB_TITLES[tab];
  const createAction = useMemo(() => <PlatformCreateClusterButton />, []);
  return (
    <ShellPage
      title="Platform"
      documentTitle={[title, 'Platform']}
      description="Clusters and the environments that run them."
      tabs={PLATFORM_TAB_IDS.map(id => ({
        id,
        path: id,
        title: PLATFORM_TAB_TITLES[id],
        count: sessionEnd || id !== 'clusters' ? undefined : clustersCount,
      }))}
    >
      {tab === 'environments' ? (
        <PlatformEnvironmentsPanel />
      ) : (
        <PlatformClustersPanel createAction={createAction} />
      )}
    </ShellPage>
  );
}

/**
 * The shell's Platform section, where the deployment turned it on: a tab per
 * area at `/platform/<tab>`, `/platform` opening the first, and a cluster's
 * page at `/platform/clusters/<installation>/<namespace>/<name>[/<tab>]`,
 * and creating one at `/platform/clusters/new[/review]`; an environment's
 * page at `/platform/environments/<installation>`. Any other address goes to
 * the first tab.
 */
export function PlatformPage() {
  return (
    <PageHeaderActionsProvider>
      {/* Until a tab names itself. */}
      <ShellDocumentTitle title="Platform" />
      <PlatformLinksProvider links={usePlatformLinks()}>
        {/* Above every route: the list's clusters and its view outlive a
            visit to a cluster's page, and the pages share its query client.
            The clusters are read only once the list has been shown. */}
        <PlatformClustersProvider>
          <Routes>
            <Route index element={<DefaultTabRedirect />} />
            {PLATFORM_TAB_IDS.map(tab => (
              <Route key={tab} path={tab} element={<PlatformTab tab={tab} />} />
            ))}
            <Route
              path="clusters/new/*"
              element={<PlatformCreateClusterPage />}
            />
            <Route
              path="clusters/:installationName/:namespace/:name/*"
              element={<PlatformClusterPageWithActions />}
            />
            <Route
              path="environments/:name"
              element={<PlatformEnvironmentRoute />}
            />
            <Route path="*" element={<DefaultTabRedirect />} />
          </Routes>
        </PlatformClustersProvider>
      </PlatformLinksProvider>
    </PageHeaderActionsProvider>
  );
}
