import { makeStyles } from '@material-ui/core';
import { Flex, Link, Text } from '@backstage/ui';
import { stringifyEntityRef } from '@backstage/catalog-model';
import { Constants } from '@giantswarm/backstage-plugin-gs-common';
import { useSignedInConfig } from '@giantswarm/backstage-plugin-gs-react';
import {
  App,
  HelmRelease,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  AsyncValue,
  type Fact,
  FactsColumn,
  formatLocalDateFull,
  formatLocalDay,
  Mono,
  CopyableErrorAlert,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  useCatalogEntitiesForDeployments,
  useCatalogEntityForDeployment,
  useDeploymentDetailsTemplateData,
} from '../../hooks';
import { ClusterTypeManagementIcon } from '../../../assets/icons/CustomIcons';
import IconResolver from '../../UI/IconResolver/IconResolver';
import { formatTemplateString } from '../../utils/formatTemplateString';
import { PlatformToolTile } from '../../platform/PlatformToolTile';
import { appKindLabel } from '../SoftwareAppsPanel/softwareAppColumns';
import { CatalogEntityRefLink } from '../SoftwareCatalogEntityPage/CatalogEntityRefLink';
import { useSoftwareLinks } from '../SoftwareLinks';
import { useCurrentSoftwareApp } from '../useCurrentSoftwareApp';

const useStyles = makeStyles({
  // The tools above the facts, ruled off from them, as on the cluster page.
  tools: {
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--bui-space-2)',
    paddingBottom: 'var(--bui-space-3)',
    marginBottom: 'var(--bui-space-1)',
    borderBottom: '1px solid var(--bui-border-1)',
  },
});

/**
 * The tools of `gs.deploymentDetails.resources`, as tiles that open in a new
 * tab, filled in from the App or HelmRelease, as the classic page's tools.
 */
function ToolLinks({
  resource,
  installationName,
}: {
  resource: App | HelmRelease;
  installationName: string;
}) {
  const classes = useStyles();
  const { config } = useSignedInConfig();
  const data = useDeploymentDetailsTemplateData(installationName, resource);
  const tools = (
    config?.getOptionalConfigArray('gs.deploymentDetails.resources') ?? []
  )
    .map(link => ({
      url: formatTemplateString(link.getString('url'), { data }),
      label: link.getString('label'),
      icon: link.getString('icon'),
    }))
    .filter((tool): tool is typeof tool & { url: string } => Boolean(tool.url));
  if (tools.length === 0) {
    return null;
  }
  return (
    <div role="group" aria-label="Tools" className={classes.tools}>
      {tools.map((tool, index) => (
        <PlatformToolTile
          key={`${index}:${tool.label}`}
          href={tool.url}
          icon={<IconResolver iconName={tool.icon} />}
        >
          {tool.label.replace(/\s*(\\n|\n)\s*/g, ' ')}
        </PlatformToolTile>
      ))}
    </div>
  );
}

/**
 * A value that could not be read: an alert says why (the catalog's here,
 * the chart source's in Version and source), so it has no tooltip.
 */
function Dash() {
  return (
    <Text variant="body-medium" color="secondary">
      —
    </Text>
  );
}

/**
 * The catalog component an App or a HelmRelease is of, by its chart, linked
 * to its page in the Software section.
 */
function ResourceComponentValue({ resource }: { resource: App | HelmRelease }) {
  const { catalogEntity, isLoading, errorMessage } =
    useCatalogEntityForDeployment(resource);
  const { error } = useCatalogEntitiesForDeployments();
  if (errorMessage || error) {
    return <Dash />;
  }
  return (
    <AsyncValue
      isLoading={isLoading}
      value={catalogEntity ? stringifyEntityRef(catalogEntity) : undefined}
      renderNotAvailable="None"
    >
      {ref => <CatalogEntityRefLink entityRef={ref} entity={catalogEntity} />}
    </AsyncValue>
  );
}

/**
 * The catalog component a workload alone is of: by its name, else by its
 * `app.kubernetes.io/name` label, as the Apps list matches it.
 */
function WorkloadComponentValue({
  name,
  labels,
}: {
  name: string;
  labels: Record<string, string>;
}) {
  const {
    catalogEntitiesMap,
    isReading: isLoading,
    error,
  } = useCatalogEntitiesForDeployments();
  if (error) {
    return <Dash />;
  }
  const labelName = labels['app.kubernetes.io/name'];
  const entity =
    catalogEntitiesMap[name] ??
    (labelName ? catalogEntitiesMap[labelName] : undefined);
  return (
    <AsyncValue
      isLoading={Boolean(isLoading)}
      value={entity ? stringifyEntityRef(entity) : undefined}
      renderNotAvailable="None"
    >
      {ref => <CatalogEntityRefLink entityRef={ref} entity={entity} />}
    </AsyncValue>
  );
}

/** A day and its full time on hover, as the cluster page's Created. */
function Day({ value }: { value: string }) {
  return (
    <span title={formatLocalDateFull(value)}>{formatLocalDay(value, 0)}</span>
  );
}

/**
 * The column beside the Overview: the tools to watch the app with, as
 * tiles, then where it runs (its environment and cluster, each a link to its
 * page in the Platform section where the deployment has one), its
 * namespace, kind and catalog component, and when it was created and last
 * changed.
 */
export function SoftwareAppFacts() {
  const { view } = useCurrentSoftwareApp();
  const links = useSoftwareLinks();
  const { data, resource, workload } = view;
  const { installationName, clusterName } = data;
  const { error: catalogError } = useCatalogEntitiesForDeployments();

  const managementHref = links?.cluster?.({
    installationName,
    namespace: Constants.MANAGEMENT_CLUSTER_NAMESPACE,
    name: installationName,
  });
  // A workload cluster's page needs its namespace, which only an App's or a
  // HelmRelease's target names; a workload alone's metrics do not.
  let clusterHref: string | undefined;
  if (view.onManagementCluster) {
    clusterHref = managementHref;
  } else if (clusterName && data.clusterNamespace) {
    clusterHref = links?.cluster?.({
      installationName,
      namespace: data.clusterNamespace,
      name: clusterName,
    });
  }

  const clusterText = view.onManagementCluster
    ? (clusterName ?? installationName)
    : (clusterName ?? 'Not known');
  const clusterValue = clusterHref ? (
    <Link href={clusterHref}>{clusterText}</Link>
  ) : (
    clusterText
  );
  const facts: Fact[] = [
    {
      label: 'Environment',
      value: managementHref ? (
        <Link href={managementHref}>{installationName}</Link>
      ) : (
        installationName
      ),
    },
    {
      label: 'Cluster',
      // The management cluster is marked as the Platform section's cluster
      // list marks it, with its icon, named for assistive technology and
      // on hover.
      value: view.onManagementCluster ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {clusterValue}
          <ClusterTypeManagementIcon
            titleAccess="Management cluster"
            style={{ fontSize: 18, flex: 'none' }}
          />
        </span>
      ) : (
        clusterValue
      ),
    },
    { label: 'Namespace', value: <Mono>{view.workloadNamespace}</Mono> },
    { label: 'Kind', value: appKindLabel(data.kind) },
    {
      label: 'Component',
      value: resource ? (
        <ResourceComponentValue resource={resource} />
      ) : (
        <WorkloadComponentValue
          name={data.name}
          labels={workload?.kubeLabels ?? {}}
        />
      ),
    },
  ];
  const created = resource?.getCreatedTimestamp() ?? data.updated;
  if (created) {
    facts.push({ label: 'Created', value: <Day value={created} /> });
  }
  if (resource && data.updated) {
    facts.push({ label: 'Updated', value: <Day value={data.updated} /> });
  }

  return (
    <Flex direction="column" gap="0">
      {resource && (
        <ToolLinks resource={resource} installationName={installationName} />
      )}
      {catalogError && (
        <CopyableErrorAlert
          title="Could not read the software catalog"
          message={catalogError.message}
        />
      )}
      <FactsColumn facts={facts} />
    </Flex>
  );
}
