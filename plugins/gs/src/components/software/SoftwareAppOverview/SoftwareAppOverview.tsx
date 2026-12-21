import type { ReactNode } from 'react';
import { Flex, Text } from '@backstage/ui';
import DonutLargeIcon from '@material-ui/icons/DonutLarge';
import LocalOfferOutlinedIcon from '@material-ui/icons/LocalOfferOutlined';
import MemoryIcon from '@material-ui/icons/Memory';
import {
  FluxBlockedByCard,
  isManagedByFlux,
} from '@giantswarm/backstage-plugin-flux-react';
import {
  App,
  HelmRelease,
  OCIRepository,
  useResource,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { useMimirAvailable } from '@giantswarm/backstage-plugin-gs-react';
import {
  AsyncValue,
  DateComponent,
  type Fact,
  FactList,
  Mono,
  namespacedNameFacts,
  CopyableErrorAlert,
  StatusDot,
  TechnicalDetailsFoldOut,
  UsageMeter,
} from '@giantswarm/backstage-plugin-ui-react';
import { ReleasePackageIcon } from '../../../assets/icons/CustomIcons';
import { fluxOverviewExternalRouteRef } from '../../../routes';
import {
  defaultFriendlyLabelsConfiguration,
  useFriendlyItemsConfiguration,
  useHelmChartNameForDeployment,
} from '../../hooks';
import { useMimirResourceUsage } from '../../hooks/useMimirResourceUsage';
import { useMimirWorkloadDiagnostics } from '../../hooks/useMimirWorkloadDiagnostics';
import { useSoftwareAppWorkloads } from '../useSoftwareAppWorkloads';
import { useLabelsWithDisplayInfo } from '../../LabelsCard/Labels/useLabelsWithDisplayInfo';
import {
  deriveAutoUpgradeSettings,
  describeAutoUpgrades,
  versionFromRevision,
} from '../../deployments/utils/getAutoUpgradeSettings';
import {
  getAggregatedStatus,
  getStatus,
} from '../../deployments/utils/getStatus';
import { SOFTWARE_STATUS_OPTIONS } from '../softwareStatus';
import { PlatformGitOpsPanel } from '../../platform/PlatformGitOpsPanel';
import { PlatformLabelChips } from '../../platform/PlatformLabelChips';
import { PlatformPanel } from '../../platform/PlatformPanel';
import { PlatformRawChips } from '../../platform/PlatformRawChips';
import { conditionTone } from '../fluxConditions';
import { appKindLabel } from '../SoftwareAppsPanel/softwareAppColumns';
import { SoftwareAppStatusDot } from '../SoftwareAppStatusDot';
import { useCurrentSoftwareApp } from '../useCurrentSoftwareApp';
import { useRoutesSummaryFact } from '../SoftwareAppRoutes/useRoutesSummaryFact';
import { APP_REFRESH_MS } from '../SoftwareAppPage/useSoftwareAppRead';

/** The label column's width in this tab's fact lists, as on the cluster page. */
const LABEL_WIDTH = 170;

/** A value the app does not have: "No version label" and the like. */
function Absent({ children }: { children: string }) {
  return (
    <Text variant="body-medium" color="secondary">
      {children}
    </Text>
  );
}

/**
 * A value that could not be read: the panel's alert says why, so it has no
 * tooltip of its own.
 */
function Dash() {
  return (
    <Text variant="body-medium" color="secondary">
      —
    </Text>
  );
}

/** The distinct messages of the errors given, in order. */
function messagesOf(...errors: (Error | null | undefined)[]): string[] {
  return [
    ...new Set(
      errors
        .filter((error): error is Error => Boolean(error))
        .map(error => error.message),
    ),
  ];
}

/** The reasons a container is in trouble, rather than starting or done. */
const SEVERE_REASONS = new Set([
  'CrashLoopBackOff',
  'ImagePullBackOff',
  'ErrImagePull',
  'CreateContainerConfigError',
  'InvalidImageName',
  'OOMKilled',
  'Error',
]);

/**
 * The state the resource reports: an App's release status and its reason, a
 * HelmRelease's conditions with their messages.
 */
function resourceStateFacts(resource: App | HelmRelease): Fact[] {
  if (resource instanceof App) {
    const release = resource.getStatus()?.release;
    const status = getStatus(resource, SOFTWARE_STATUS_OPTIONS);
    const facts: Fact[] = [
      {
        label: 'Release status',
        value: status ? (
          <span>
            <Mono>{status}</Mono>
            {release?.lastDeployed && (
              <>
                {', '}
                <DateComponent value={release.lastDeployed} relative />
              </>
            )}
          </span>
        ) : (
          <Absent>Not reported yet</Absent>
        ),
      },
    ];
    if (release?.reason) {
      // A failed release's reason is Helm's error: copyable, to paste
      // into a ticket or a chat.
      facts.push({
        label: 'Reason',
        value:
          getAggregatedStatus(resource, SOFTWARE_STATUS_OPTIONS) ===
          'failed' ? (
            <CopyableErrorAlert status="danger" message={release.reason} />
          ) : (
            <Mono>{release.reason}</Mono>
          ),
      });
    }
    return facts;
  }
  const conditions = resource.getStatusConditions() ?? [];
  if (conditions.length === 0) {
    return [{ label: 'Conditions', value: <Absent>Not reported yet</Absent> }];
  }
  // A message shown in an alert is not repeated under the next condition
  // that carries it, as Flux's Ready repeats Stalled's.
  const alerted = new Set<string>();
  return conditions.map(condition => {
    const tone = conditionTone(condition.type, condition.status);
    const message = condition.message;
    const isError = tone === 'danger' || tone === 'warning';
    const repeated = Boolean(message && isError && alerted.has(message));
    if (message && isError) {
      alerted.add(message);
    }
    return {
      label: condition.type,
      value: (
        <Flex direction="column" gap="1">
          <Flex align="center" gap="2" style={{ flexWrap: 'wrap' }}>
            <StatusDot
              tone={tone}
              label={condition.reason ?? condition.status}
            />
            {condition.lastTransitionTime && (
              <Text variant="body-medium" color="secondary">
                <DateComponent value={condition.lastTransitionTime} relative />
              </Text>
            )}
          </Flex>
          {message && isError && !repeated && (
            <CopyableErrorAlert
              status={tone === 'danger' ? 'danger' : 'warning'}
              message={message}
            />
          )}
          {message && !isError && (
            <Text
              variant="body-medium"
              color="secondary"
              style={{ overflowWrap: 'anywhere' }}
            >
              {message}
            </Text>
          )}
        </Flex>
      ),
    };
  });
}

/** "3 of 3 ready", or the replicas of each of several workloads. */
function replicasText(ready: number, desired: number): string {
  return `${ready} of ${desired} ready`;
}

/**
 * The replicas of the workloads an App or a HelmRelease installs, as Mimir
 * reports them ({@link useSoftwareAppWorkloads}).
 */
function ResourceReplicasValue() {
  const { view } = useCurrentSoftwareApp();
  const { workloads, isLoading, error } = useSoftwareAppWorkloads(view);
  if (error) {
    return <Dash />;
  }
  if (isLoading || workloads.length === 0) {
    return (
      <AsyncValue
        isLoading={isLoading}
        value={undefined}
        renderNotAvailable={<Absent>No workload reported</Absent>}
      />
    );
  }
  return (
    <Flex direction="column" gap="1">
      {workloads.map(workload => (
        <span key={`${workload.kind}/${workload.name}`}>
          {workloads.length > 1 || workload.name !== view.podPrefix ? (
            <>
              {appKindLabel(workload.kind)} <Mono>{workload.name}</Mono>:{' '}
            </>
          ) : null}
          {replicasText(workload.readyReplicas, workload.desiredReplicas)}
        </span>
      ))}
    </Flex>
  );
}

/**
 * What the metrics say is wrong with the app's pods: containers waiting or
 * terminated for a severe reason, and restarts. Left out where there is
 * nothing to say.
 */
function useDiagnosticsFacts(): { facts: Fact[]; error: Error | null } {
  const { view } = useCurrentSoftwareApp();
  const { workloads, pods } = useSoftwareAppWorkloads(view);
  // A Deployment's conditions only where the app is one Deployment.
  const only = workloads.length === 1 ? workloads[0] : undefined;
  const diagnostics = useMimirWorkloadDiagnostics({
    installationName: view.data.installationName,
    clusterName: view.data.clusterName,
    namespace: view.workloadNamespace,
    name: only?.name ?? view.podPrefix,
    kind: only?.kind ?? '',
    pods,
    enabled: Boolean(pods),
    refetchInterval: APP_REFRESH_MS,
  });
  const severe = [
    ...diagnostics.waitingReasons,
    ...diagnostics.terminatedReasons,
  ].filter(item => SEVERE_REASONS.has(item.reason));
  const restarts = diagnostics.restarts.filter(item => item.count > 0);
  const facts: Fact[] = [];
  if (severe.length > 0) {
    facts.push({
      label: 'Containers',
      // One line per container, with its pod, to paste as it is.
      value: (
        <CopyableErrorAlert
          status="danger"
          message={severe
            .map(item =>
              item.container
                ? `${item.pod} ${item.container}: ${item.reason}`
                : `${item.pod}: ${item.reason}`,
            )
            .join('\n')}
        />
      ),
    });
  }
  if (restarts.length > 0) {
    facts.push({
      label: 'Restarts',
      value: restarts
        .map(item => `${item.container}: ${item.count}`)
        .join(', '),
    });
  }
  return { facts, error: diagnostics.error ?? null };
}

/**
 * The app's state: what its App or HelmRelease reports and its workloads'
 * replicas, or a workload's replicas alone, with what its pods' metrics say
 * is wrong.
 */
function StatusPanel() {
  const { view } = useCurrentSoftwareApp();
  const { resource, workload, data } = view;
  const mimirAvailable = useMimirAvailable(data.installationName);
  const diagnostics = useDiagnosticsFacts();
  const workloads = useSoftwareAppWorkloads(view);
  // Only where the Routes tab is: the environment has Mimir.
  const routes = useRoutesSummaryFact(mimirAvailable === true);
  // A workload alone was read with the page; an App's or a HelmRelease's
  // workloads, and every app's diagnostics, are read here.
  const metricsErrors = messagesOf(
    resource ? workloads.error : null,
    diagnostics.error,
  );
  const facts: Fact[] = [];
  if (data.status) {
    facts.push({
      label: 'State',
      value: <SoftwareAppStatusDot status={data.status} />,
    });
  }
  if (resource) {
    facts.push(...resourceStateFacts(resource));
  }
  if (workload) {
    facts.push({
      label: 'Replicas',
      value: replicasText(workload.readyReplicas, workload.desiredReplicas),
    });
  } else {
    facts.push({
      label: 'Replicas',
      value:
        mimirAvailable === false ? (
          <Absent>No metrics in this environment</Absent>
        ) : (
          <ResourceReplicasValue />
        ),
    });
  }
  if (routes) {
    facts.push(routes);
  }
  facts.push(...diagnostics.facts);
  return (
    <PlatformPanel title="Status" icon={<DonutLargeIcon fontSize="inherit" />}>
      <Flex direction="column" gap="3">
        {metricsErrors.map(message => (
          <CopyableErrorAlert
            key={message}
            title={`Could not read the metrics of ${data.installationName}`}
            message={message}
          />
        ))}
        {workloads.releasesErrors.length > 0 && (
          <CopyableErrorAlert
            title={`Could not read the other apps of ${data.installationName}`}
            message={[
              'Its workloads may be incomplete: only those labelled for it or named exactly after its release or chart are counted.',
              ...workloads.releasesErrors.map(error => error.message),
            ].join('\n')}
          />
        )}
        <FactList facts={facts} labelWidth={LABEL_WIDTH} size="medium" />
      </Flex>
    </PlatformPanel>
  );
}

/** The chart, from the HelmRelease's OCIRepository where it is from one. */
function ChartValue({ resource }: { resource: App | HelmRelease }) {
  const { chartName, isLoading, errorMessage } =
    useHelmChartNameForDeployment(resource);
  // Its OCIRepository could not be read: the panel says why.
  if (errorMessage) {
    return <Dash />;
  }
  return (
    <AsyncValue
      isLoading={isLoading}
      value={chartName}
      renderNotAvailable={<Absent>Not known</Absent>}
    >
      {name => <Mono>{name}</Mono>}
    </AsyncValue>
  );
}

type ChartSourceRead = {
  resource: OCIRepository | undefined;
  isLoading: boolean;
  error: Error | null;
};

/**
 * The OCIRepository a HelmRelease's chart comes from, where it comes from
 * one: read once for the panel, its chart and its auto-upgrade.
 */
function useChartSource(resource: App | HelmRelease | undefined): {
  ref: { name: string; namespace: string } | undefined;
  read: ChartSourceRead;
} {
  const chartRef =
    resource instanceof HelmRelease &&
    resource.getChartRef()?.kind === 'OCIRepository'
      ? resource.getChartRef()
      : undefined;
  const ref = chartRef
    ? { name: chartRef.name, namespace: chartRef.namespace ?? '' }
    : undefined;
  const read = useResource(
    resource?.cluster ?? '',
    OCIRepository,
    { name: ref?.name ?? '', namespace: ref?.namespace ?? '' },
    { enabled: Boolean(ref) },
  );
  return {
    ref,
    read: {
      resource: read.resource as OCIRepository | undefined,
      isLoading: Boolean(ref) && read.isLoading,
      error: ref ? ((read.error as Error | null) ?? null) : null,
    },
  };
}

/** Which versions the OCIRepository moves to by itself, from its reference. */
function AutoUpgradeValue({
  source: { resource, isLoading, error },
}: {
  source: ChartSourceRead;
}) {
  if (error) {
    return <Dash />;
  }
  const autoUpgrades = resource
    ? describeAutoUpgrades(
        deriveAutoUpgradeSettings(
          resource.getReference(),
          versionFromRevision(resource.getRevision()),
        ),
      )
    : undefined;
  return (
    <AsyncValue isLoading={isLoading} value={autoUpgrades?.label}>
      {label => (
        <span>
          {label}
          {autoUpgrades?.filter && (
            <>
              {' '}
              <Mono>{autoUpgrades.filter}</Mono>
            </>
          )}
        </span>
      )}
    </AsyncValue>
  );
}

/**
 * The version the app runs, the one last tried where an upgrade did not go
 * through, and where its chart is from. A workload alone has only the
 * version its labels name.
 */
function VersionPanel() {
  const { view } = useCurrentSoftwareApp();
  const { resource, data } = view;
  const source = useChartSource(resource);
  const facts: Fact[] = [
    {
      label: 'Version',
      value: data.version ? (
        <Mono>{data.version}</Mono>
      ) : (
        <Absent>
          {resource ? 'Not deployed yet' : 'No version label on the workload'}
        </Absent>
      ),
    },
  ];
  if (data.attemptedVersion && data.attemptedVersion !== data.version) {
    facts.push({
      label: 'Last attempted',
      value: <Mono>{data.attemptedVersion}</Mono>,
    });
  }
  if (resource) {
    facts.push({ label: 'Chart', value: <ChartValue resource={resource} /> });
    if (data.sourceKind && data.sourceName) {
      facts.push({
        label: 'Source',
        value: (
          <span>
            {data.sourceKind === 'AppCatalog' ? 'Catalog' : data.sourceKind}{' '}
            <Mono>{data.sourceName}</Mono>
          </span>
        ),
      });
    }
    if (source.ref) {
      facts.push({
        label: 'Auto-upgrade',
        value: <AutoUpgradeValue source={source.read} />,
      });
    }
  }
  return (
    <PlatformPanel
      title="Version and source"
      icon={<ReleasePackageIcon fontSize="inherit" />}
    >
      <Flex direction="column" gap="3">
        {source.ref && source.read.error && (
          <CopyableErrorAlert
            title={`Could not read OCIRepository ${source.ref.name} in ${data.installationName}`}
            message={source.read.error.message}
          />
        )}
        <FactList facts={facts} labelWidth={LABEL_WIDTH} size="medium" />
      </Flex>
    </PlatformPanel>
  );
}

function formatCpu(cores: number): string {
  return cores < 1 ? `${Math.round(cores * 1000)}m` : `${cores.toFixed(2)}`;
}

function formatMemory(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

/**
 * What the app's pods use of the CPU and memory they request, averaged over
 * the last five minutes, as the classic page's resource usage card shows it.
 * Left out where the environment has no metrics.
 */
function ResourcesPanel() {
  const { view } = useCurrentSoftwareApp();
  const { pods, isLoading: workloadsLoading } = useSoftwareAppWorkloads(view);
  const usage = useMimirResourceUsage({
    installationName: view.data.installationName,
    clusterName: view.data.clusterName,
    namespace: view.workloadNamespace,
    deploymentName: view.podPrefix,
    pods,
    enabled: Boolean(pods),
    refetchInterval: APP_REFRESH_MS,
  });
  // Without pods to ask about, nothing is read: Not reported, once the
  // workloads are known.
  const usageLoading = workloadsLoading || (Boolean(pods) && usage.isLoading);
  const meter = (
    label: string,
    used: number | undefined,
    requested: number | undefined,
    limit: number | undefined,
    format: (value: number) => string,
  ) => {
    if (usage.error) {
      return <Dash />;
    }
    return (
      <AsyncValue
        isLoading={usageLoading}
        value={used}
        renderNotAvailable={<Absent>Not reported</Absent>}
      >
        {value => (
          <UsageMeter
            label={label}
            used={value}
            requested={requested}
            limit={limit}
            format={format}
          />
        )}
      </AsyncValue>
    );
  };
  const facts: Fact[] = [
    {
      label: 'CPU',
      value: meter(
        'CPU',
        usage.cpuUsage,
        usage.cpuRequests,
        usage.cpuLimits,
        formatCpu,
      ),
    },
    {
      label: 'Memory',
      value: meter(
        'Memory',
        usage.memoryUsage,
        usage.memoryRequests,
        usage.memoryLimits,
        formatMemory,
      ),
    },
  ];
  return (
    <PlatformPanel
      title="Resources"
      icon={<MemoryIcon fontSize="inherit" />}
      footnote="Used by its pods over the last five minutes; the tick marks what they request."
    >
      <Flex direction="column" gap="3">
        {usage.error && (
          <CopyableErrorAlert
            title={`Could not read the metrics of ${view.data.installationName}`}
            message={usage.error.message}
          />
        )}
        <FactList facts={facts} labelWidth={LABEL_WIDTH} size="medium" />
      </Flex>
    </PlatformPanel>
  );
}

/**
 * The labels and annotations `gs.friendlyLabels` and `gs.friendlyAnnotations`
 * name, as chips, as on the cluster page. Left out when there is none; every
 * label and annotation is in Technical details.
 */
function LabelsPanel({ resource }: { resource: App | HelmRelease }) {
  const labelsConfig =
    useFriendlyItemsConfiguration('gs.friendlyLabels') ??
    defaultFriendlyLabelsConfiguration;
  const annotationsConfig =
    useFriendlyItemsConfiguration('gs.friendlyAnnotations') ?? [];
  const labels = useLabelsWithDisplayInfo(
    resource.getLabels() ?? {},
    true,
    labelsConfig,
  );
  const annotations = useLabelsWithDisplayInfo(
    resource.getAnnotations() ?? {},
    true,
    annotationsConfig,
  );
  const chips = [...labels, ...annotations].map(item => ({
    key: item.formattedKey,
    value: item.formattedValue ?? '',
    variant: item.variant,
  }));
  if (chips.length === 0) {
    return null;
  }
  return (
    <PlatformPanel
      title="Labels and annotations"
      icon={<LocalOfferOutlinedIcon fontSize="inherit" />}
    >
      <PlatformLabelChips items={chips} aria-label="Labels and annotations" />
    </PlatformPanel>
  );
}

/** A caption over a row of raw chips, as the cluster page draws them. */
function RawEntries({
  title,
  entries,
}: {
  title: string;
  entries: Record<string, string>;
}) {
  return (
    <Flex direction="column" gap="2">
      <Text as="p" variant="body-medium">
        {title}
      </Text>
      {Object.keys(entries).length > 0 ? (
        <PlatformRawChips entries={entries} aria-label={title} />
      ) : (
        <Absent>None</Absent>
      )}
    </Flex>
  );
}

/**
 * The app as Kubernetes has it: its resource's namespace, name and API
 * version, where it installs to, and every label and annotation; for a
 * workload alone, its kind, namespace and name, and the labels its metrics
 * carry.
 */
function TechnicalDetails() {
  const { view } = useCurrentSoftwareApp();
  const { resource, workload, data } = view;
  const { byName } = useSoftwareAppWorkloads(view);
  if (resource) {
    const facts: Fact[] = [
      ...namespacedNameFacts({
        namespace: resource.getNamespace(),
        name: resource.getName(),
      }),
      {
        label: 'API version',
        value: (
          <Mono>{`${resource.getApiVersion()} ${resource.getKind()}`}</Mono>
        ),
      },
      {
        label: 'Installs to',
        value: <Mono>{view.workloadNamespace}</Mono>,
      },
      { label: 'Release name', value: <Mono>{view.podPrefix}</Mono> },
    ];
    if (byName) {
      // The fallback of releaseWorkloadsOf: say so, quietly.
      facts.push({
        label: 'Workloads',
        value: (
          <>
            Told by name: the metrics carry no{' '}
            <Mono>app.kubernetes.io/instance</Mono> label
          </>
        ),
      });
    }
    return (
      <Flex direction="column" gap="4">
        <FactList facts={facts} labelWidth={LABEL_WIDTH} size="medium" />
        <RawEntries title="Labels" entries={resource.getLabels() ?? {}} />
        <RawEntries
          title="Annotations"
          entries={resource.getAnnotations() ?? {}}
        />
      </Flex>
    );
  }
  const facts: Fact[] = [
    { label: 'Kind', value: appKindLabel(data.kind) },
    ...namespacedNameFacts({ namespace: data.namespace, name: data.name }),
    { label: 'Cluster ID', value: <Mono>{data.clusterName ?? ''}</Mono> },
  ];
  return (
    <Flex direction="column" gap="4">
      <FactList facts={facts} labelWidth={LABEL_WIDTH} size="medium" />
      <RawEntries title="Labels" entries={workload?.kubeLabels ?? {}} />
    </Flex>
  );
}

/**
 * An app's page's Overview tab, as the cluster page's: a warning where Flux
 * does not apply changes to it, panels for its state, its version and
 * source, what it uses, its labels and annotations, and how it is delivered
 * from Git, then the technical details in a fold-out. A workload alone has
 * the panels metrics fill; what is not known of it is left out. A part that
 * could not be read says so in its panel ({@link CopyableErrorAlert}), its
 * values a dash.
 */
export function SoftwareAppOverview() {
  const { view } = useCurrentSoftwareApp();
  const { resource, data } = view;
  const mimirAvailable = useMimirAvailable(data.installationName);
  let gitOps: ReactNode = null;
  if (resource && isManagedByFlux(resource)) {
    gitOps = (
      <PlatformGitOpsPanel
        resource={resource}
        installationName={data.installationName}
        footnote="Changes to this app go through this repository."
        copyableError
      />
    );
  }
  return (
    <Flex direction="column" gap="4">
      {resource && (
        <FluxBlockedByCard
          deployment={resource}
          installationName={data.installationName}
          fluxOverviewRouteRef={fluxOverviewExternalRouteRef}
        />
      )}
      <StatusPanel />
      <VersionPanel />
      {mimirAvailable && <ResourcesPanel />}
      {resource && <LabelsPanel resource={resource} />}
      {gitOps}
      <TechnicalDetailsFoldOut defaultExpanded={false}>
        <TechnicalDetails />
      </TechnicalDetailsFoldOut>
    </Flex>
  );
}
