import { type ReactNode, useMemo, useRef, useState } from 'react';
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Flex, Link } from '@backstage/ui';
import { AgentPromptButton } from '@giantswarm/backstage-plugin-agent-platform-react';
import { useMimirAvailable } from '@giantswarm/backstage-plugin-gs-react';
import {
  ErrorsProvider,
  toKubectlYaml,
  useClustersInfo,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  type BreadcrumbItem,
  EmptyStateCard,
  ManifestDialog,
  MoreActionsMenu,
  ShellPage,
  ShellPageBadgeSkeleton,
  ShellPageFactsSkeleton,
  ShellPageTitleSkeleton,
  useSplatBasePath,
} from '@giantswarm/backstage-plugin-ui-react';
import { useDisabledInstallations } from '../../hooks/useDisabledInstallations';
import { useSoftwareAppWorkloads } from '../useSoftwareAppWorkloads';
import { appKindLabel } from '../SoftwareAppsPanel/softwareAppColumns';
import { SoftwareAppOverview } from '../SoftwareAppOverview';
import { SoftwareAppRoutes } from '../SoftwareAppRoutes';
import { SoftwareAppStatusDot } from '../SoftwareAppStatusDot';
import { useSoftwareLinks } from '../SoftwareLinks';
import {
  appAddressKey,
  isResourceAppKind,
  isWorkloadAppAddress,
  isWorkloadAppKind,
  type SoftwareAppAddress,
} from '../softwareAppAddress';
import {
  type SoftwareAppView,
  softwareAppAiPrompt,
  summaryOf,
  viewOfResource,
  viewOfWorkload,
} from '../softwareAppView';
import {
  CurrentSoftwareAppProvider,
  useCurrentSoftwareApp,
} from '../useCurrentSoftwareApp';
import { SoftwareAppFacts } from './SoftwareAppFacts';
import { useRereadSoftwareApp, useSoftwareAppRead } from './useSoftwareAppRead';

/**
 * The app page's routed tabs, in strip order; Overview is the page's own
 * address. The app's telemetry reads the tabs' paths from here.
 */
export const SOFTWARE_APP_PAGE_TABS = [
  { id: 'overview', path: '', title: 'Overview' },
  { id: 'routes', path: 'routes', title: 'Routes' },
] as const;

type AppPageTab = (typeof SOFTWARE_APP_PAGE_TABS)[number];

/**
 * The tabs that show Mimir's metrics only, as the Platform cluster page's
 * Gateways tab: an installation without Mimir (`mimirEnabled: false`) has
 * none.
 */
const MIMIR_TAB_IDS: ReadonlySet<string> = new Set(['routes']);

/**
 * The tabs while it is not known whether the installation has Mimir:
 * Mimir's left out until it is, so they appear rather than vanish.
 */
const TABS: AppPageTab[] = SOFTWARE_APP_PAGE_TABS.filter(
  tab => !MIMIR_TAB_IDS.has(tab.id),
);

/** The tabs of an app whose installation has Mimir: all of them. */
const TABS_WITH_MIMIR: AppPageTab[] = [...SOFTWARE_APP_PAGE_TABS];

/** The frame of every state of the page: breadcrumbs back to the list. */
function useFrame(name: string) {
  const links = useSoftwareLinks();
  const breadcrumbs: BreadcrumbItem[] = [
    { label: 'Software', href: links?.software },
    { label: 'Apps', href: links?.apps },
    { label: name },
  ];
  return {
    appsHref: links?.apps,
    frame: { breadcrumbs, documentTitle: [name, 'Apps', 'Software'] },
  };
}

function BackToApps({ href }: { href: string | undefined }) {
  return href ? <Link href={href}>Back to apps</Link> : null;
}

/** The page while its name is all it knows, in its final geometry. */
function LoadingPage({ name }: { name: string }) {
  const { frame } = useFrame(name);
  return (
    <ShellPage
      title={<ShellPageTitleSkeleton label={`Reading ${name}…`} />}
      {...frame}
      badges={<ShellPageBadgeSkeleton />}
      tabs={TABS}
      aside={<ShellPageFactsSkeleton />}
    >
      <ShellPageFactsSkeleton />
    </ShellPage>
  );
}

/** A state that leaves nothing of the app to show: an empty state card. */
function NothingToShow({
  name,
  title,
  description,
}: {
  name: string;
  title: string;
  description: string;
}) {
  const { appsHref, frame } = useFrame(name);
  return (
    <ShellPage title={name} {...frame}>
      <EmptyStateCard
        title={title}
        description={description}
        actions={<BackToApps href={appsHref} />}
      />
    </ShellPage>
  );
}

/** A read of the whole page that failed: a danger alert with a way back. */
function ReadFailed({
  name,
  title,
  description,
  onRetry,
}: {
  name: string;
  title: string;
  description: string;
  onRetry?: () => void;
}) {
  const { appsHref, frame } = useFrame(name);
  return (
    <ShellPage title={name} {...frame}>
      <Flex direction="column" gap="4" align="start">
        <Alert
          role="alert"
          status="danger"
          icon
          title={title}
          description={description}
          customActions={
            onRetry ? (
              <Button size="small" variant="secondary" onPress={onRetry}>
                Try again
              </Button>
            ) : undefined
          }
          style={{ alignSelf: 'stretch' }}
        />
        <BackToApps href={appsHref} />
      </Flex>
    </ShellPage>
  );
}

/**
 * Why an environment's App or HelmRelease cannot be read: the API versions
 * it serves and the ones the portal reads.
 */
export function unsupportedDescription(
  kind: string,
  {
    serverVersions,
    clientVersions,
  }: { serverVersions: readonly string[]; clientVersions: readonly string[] },
): string {
  const served =
    serverVersions.length > 0 ? ` (${serverVersions.join(', ')})` : '';
  return `This environment serves an unsupported version of the ${kind} API${served}. The portal reads ${clientVersions.join(', ')}, so it cannot tell whether the app is there.`;
}

/**
 * Asks an agent about the app, as the cluster page does: a session in the
 * session panel beside the page (`AgentPromptButton`), "Troubleshoot with
 * AI" where the app failed or its replicas are not all ready.
 */
function AppAiButton({ view }: { view: SoftwareAppView }) {
  // The app's workloads, as the Status panel reads them (the same query, so
  // one read): a workload alone itself, an App's or a HelmRelease's own.
  const { workloads } = useSoftwareAppWorkloads(view);
  let replicas: { desired: number; ready: number } | undefined;
  if (workloads.length > 0) {
    replicas = {
      desired: workloads.reduce((sum, w) => sum + w.desiredReplicas, 0),
      ready: workloads.reduce((sum, w) => sum + w.readyReplicas, 0),
    };
  }
  const { troubleshoot, message, title } = softwareAppAiPrompt(view, replicas);
  return (
    <AgentPromptButton
      troubleshoot={troubleshoot}
      items={[{ message, title }]}
    />
  );
}

/**
 * The page of an app that has been read: its state, what it is, the ask
 * for an agent, the manifest of its App or HelmRelease in the ⋮ menu, the
 * facts beside the Overview, and its routed tabs.
 */
function AppPage({ refreshError }: { refreshError: Error | null }) {
  const { view } = useCurrentSoftwareApp();
  const { data, resource } = view;
  const { frame } = useFrame(data.name);
  const mimirAvailable = useMimirAvailable(data.installationName);
  const basePath = useSplatBasePath();
  const { pathname, search } = useLocation();
  const [isManifestOpen, setManifestOpen] = useState(false);
  const manifest = useMemo(
    () => (resource ? toKubectlYaml(resource) : ''),
    [resource],
  );
  // The facts column belongs to Overview; a later tab takes the width.
  const isOverview =
    pathname.replace(/\/+$/, '') === basePath.replace(/\/+$/, '');

  return (
    <ShellPage
      title={data.name}
      {...frame}
      badges={
        data.status ? <SoftwareAppStatusDot status={data.status} /> : undefined
      }
      description={summaryOf(view)}
      actions={<AppAiButton view={view} />}
      menu={
        resource ? (
          <MoreActionsMenu
            items={[
              {
                id: 'manifest',
                label: 'View manifest',
                onAction: () => setManifestOpen(true),
              },
            ]}
          />
        ) : undefined
      }
      tabs={mimirAvailable === true ? TABS_WITH_MIMIR : TABS}
      tabsBasePath={basePath}
      aside={isOverview ? <SoftwareAppFacts /> : undefined}
    >
      <Flex direction="column" gap="5">
        <UnreachableNotice />
        {refreshError && (
          <Alert
            status="warning"
            icon
            title={`Could not re-read ${data.name}`}
            description={`The page shows the app as last read and keeps trying: ${refreshError.message}`}
          />
        )}
        <Routes>
          <Route index element={<SoftwareAppOverview />} />
          {/* Without Mimir there is no Routes tab: its address opens
              Overview. While that is read, the tab's address stays. */}
          {mimirAvailable !== false && (
            <Route path="routes" element={<SoftwareAppRoutes />} />
          )}
          {/* A tab the page does not have lands on Overview. */}
          <Route
            path="*"
            element={<Navigate to={`${basePath}${search}`} replace />}
          />
        </Routes>
      </Flex>
      {resource && (
        <ManifestDialog
          isOpen={isManifestOpen}
          onOpenChange={setManifestOpen}
          title={`${appKindLabel(data.kind)} manifest`}
          manifest={manifest}
          description={
            <>
              The {appKindLabel(data.kind)} resource as stored on{' '}
              <strong>{data.installationName}</strong>.
            </>
          }
        />
      )}
    </ShellPage>
  );
}

/** Where the app is: "in meadow", "on thyme-juniper in meadow". */
function whereOf(address: SoftwareAppAddress): string {
  return isWorkloadAppAddress(address)
    ? `on ${address.cluster} in ${address.installationName}`
    : `in ${address.installationName}`;
}

/**
 * The app's read, in the states the page can be in: loading, not found, an
 * environment without metrics for a workload alone, a failed read, or read.
 */
function AppRead({ address }: { address: SoftwareAppAddress }) {
  const read = useSoftwareAppRead(address);
  const reread = useRereadSoftwareApp(address.installationName);
  const { name } = address;
  const kind = appKindLabel(address.kind);
  const view = useMemo(() => {
    if (read.state !== 'read') {
      return undefined;
    }
    return read.resource
      ? viewOfResource(read.resource)
      : viewOfWorkload(read.workload);
  }, [read]);

  if (read.state === 'read' && view) {
    return (
      <CurrentSoftwareAppProvider value={{ address, view }}>
        <AppPage refreshError={read.refreshError} />
      </CurrentSoftwareAppProvider>
    );
  }
  if (read.state === 'loading') {
    return <LoadingPage name={name} />;
  }
  if (read.state === 'not-found') {
    return (
      <NothingToShow
        name={name}
        title={`No ${kind} ${name} ${whereOf(address)}`}
        description={
          isWorkloadAppAddress(address)
            ? 'It may have been removed or renamed, or its metrics are not reported yet.'
            : 'It may have been deleted, or the link names another namespace or environment.'
        }
      />
    );
  }
  if (read.state === 'no-metrics') {
    return (
      <NothingToShow
        name={name}
        title={`No metrics in ${address.installationName}`}
        description={`A ${kind} that no App or HelmRelease installs is known from metrics only, and ${address.installationName} has none.`}
      />
    );
  }
  if (read.state === 'unsupported') {
    return (
      <ReadFailed
        name={name}
        title={`Could not read ${name}`}
        description={unsupportedDescription(kind, read)}
      />
    );
  }
  if (read.state !== 'failed') {
    return <LoadingPage name={name} />;
  }
  return (
    <ReadFailed
      name={name}
      title={`Could not read ${name}`}
      description={`${address.installationName} did not answer the request for the app: ${read.error.message}`}
      onRetry={reread}
    />
  );
}

/**
 * Checks the address's environment before the app is read: the portal must
 * know it and reach its backend. As the cluster page's gate.
 */
function EnvironmentGate({
  address,
  children,
}: {
  address: SoftwareAppAddress;
  children: ReactNode;
}) {
  const { installationName, name } = address;
  const installations = useClustersInfo();
  const disabled = useDisabledInstallations();
  const queryClient = useQueryClient();
  // Once the page is past the gate it stays: a later failed readiness probe
  // shows as a warning on the page (`UnreachableNotice`).
  const passed = useRef(false);
  if (passed.current) {
    return <>{children}</>;
  }
  const recheck = () =>
    void queryClient.invalidateQueries({
      queryKey: ['installations', 'status'],
    });

  if (installations.error) {
    return (
      <ReadFailed
        name={name}
        title="Could not read your environments"
        description={`The environments apps are read from could not be listed: ${installations.error.message}`}
        onRetry={() => void installations.retry()}
      />
    );
  }
  if (installations.isLoading || disabled.isLoading) {
    return <LoadingPage name={name} />;
  }
  if (!installations.clusters.includes(installationName)) {
    return (
      <NothingToShow
        name={name}
        title={`No environment ${installationName}`}
        description="This portal does not know an environment of that name, so it cannot read its apps."
      />
    );
  }
  if (disabled.disabledInstallations.includes(installationName)) {
    return (
      <ReadFailed
        name={name}
        title={`Could not reach ${installationName}`}
        description={`The portal cannot reach ${installationName} right now, so ${name} cannot be read.`}
        onRetry={recheck}
      />
    );
  }
  passed.current = true;
  return <>{children}</>;
}

/**
 * The readiness check failing for the environment of an app already on the
 * page: the page keeps what it read and says so.
 */
function UnreachableNotice() {
  const { address } = useCurrentSoftwareApp();
  const { disabledInstallations } = useDisabledInstallations();
  if (!disabledInstallations.includes(address.installationName)) {
    return null;
  }
  return (
    <Alert
      status="warning"
      icon
      title={`Could not reach ${address.installationName} just now`}
      description="The page shows the app as last read and keeps trying."
    />
  );
}

/** The classic pages' error boxes are not drawn: each value says its own. */
function hideClassicErrors(): boolean {
  return true;
}

/**
 * An app's page in the shell's Software section: an App or a HelmRelease at
 * `/software/apps/<installation>/<kind>/<namespace>/<name>`, a workload only
 * Mimir reports at
 * `/software/apps/<installation>/<kind>/<cluster>/<namespace>/<name>`, each
 * with its routed tabs under it: Overview, and Routes where the
 * installation has Mimir. Its state, a column of facts on Overview, and an
 * ask for an agent. Reads through the query client of the
 * `SoftwareAppsProvider` above it, which the Apps list reads through too.
 */
export function SoftwareAppPage({ address }: { address: SoftwareAppAddress }) {
  return (
    <ErrorsProvider ignoreError={hideClassicErrors}>
      {/* Another app's address starts the page's state afresh. */}
      <EnvironmentGate key={appAddressKey(address)} address={address}>
        <AppRead address={address} />
      </EnvironmentGate>
    </ErrorsProvider>
  );
}

/** To the apps list, for an address that names no app. */
function ToApps() {
  const links = useSoftwareLinks();
  return links ? <Navigate to={links.apps} replace /> : null;
}

/** An App's or a HelmRelease's page: `<namespace>/<name>[/<tab>]`. */
function ResourceAppRoute() {
  const { installationName, kind, namespace, name } = useParams();
  if (!installationName || !kind || !isResourceAppKind(kind)) {
    return <ToApps />;
  }
  if (!namespace || !name) {
    return <ToApps />;
  }
  return (
    <SoftwareAppPage address={{ installationName, kind, namespace, name }} />
  );
}

/** A workload's page: `<cluster>/<namespace>/<name>[/<tab>]`. */
function WorkloadAppRoute() {
  const { installationName, kind, cluster, namespace, name } = useParams();
  if (!installationName || !kind || !isWorkloadAppKind(kind)) {
    return <ToApps />;
  }
  if (!cluster || !namespace || !name) {
    return <ToApps />;
  }
  return (
    <SoftwareAppPage
      address={{ installationName, kind, cluster, namespace, name }}
    />
  );
}

/**
 * The page at its address, mounted by the app's Software page under
 * `apps/:installationName/:kind/*`: the kind says which shape the rest has.
 * An unknown kind, or an address too short for its kind, goes to the list.
 */
export function SoftwareAppRoute() {
  const { kind = '' } = useParams();
  if (isResourceAppKind(kind)) {
    return (
      <Routes>
        <Route path=":namespace/:name/*" element={<ResourceAppRoute />} />
        <Route path="*" element={<ToApps />} />
      </Routes>
    );
  }
  if (isWorkloadAppKind(kind)) {
    return (
      <Routes>
        <Route
          path=":cluster/:namespace/:name/*"
          element={<WorkloadAppRoute />}
        />
        <Route path="*" element={<ToApps />} />
      </Routes>
    );
  }
  return <ToApps />;
}
