import { useCallback, useMemo } from 'react';
import type { Entity } from '@backstage/catalog-model';
import {
  type CatalogFacet,
  EmptyStateCard,
  type RouteTabCount,
  useTableColumns,
} from '@giantswarm/backstage-plugin-ui-react';
import { useDeploymentsData } from '../../deployments/DeploymentsDataProvider';
import { useSoftwareAppsState } from '../SoftwareAppsProvider';
import {
  APP_FACETS,
  SoftwareAppsList,
  type SoftwareAppsListCopy,
} from '../SoftwareAppsPanel';
import {
  DEFAULT_SOFTWARE_APP_COLUMNS,
  SOFTWARE_APP_COLUMNS,
  type SoftwareAppColumn,
  type SoftwareAppRow,
  visibleAppColumnsOf,
} from '../SoftwareAppsPanel/softwareAppColumns';
import { useCurrentCatalogEntity } from './CurrentCatalogEntity';
import {
  chartsPhrase,
  entityChartNames,
  entityDeploymentRows,
  hasDeploymentsTab,
} from './entityDeployments';

/**
 * Where the tab keeps a person's columns, per browser: apart from the Apps
 * list's, and apart for an entity of several charts, whose Chart column an
 * entity of one has not.
 */
export const ENTITY_DEPLOYMENTS_TABLE_ID = 'software-entity-deployments';
export const ENTITY_DEPLOYMENTS_CHARTS_TABLE_ID =
  'software-entity-deployments-charts';

/**
 * The Apps list's columns, Name among them, but Component, which would name
 * the entity on every row; Chart only where the entity names several.
 */
const ONE_CHART_COLUMNS: readonly SoftwareAppColumn[] =
  SOFTWARE_APP_COLUMNS.filter(id => id !== 'component' && id !== 'chart');
const CHARTS_COLUMNS: readonly SoftwareAppColumn[] =
  SOFTWARE_APP_COLUMNS.filter(id => id !== 'component');

/** The Apps list's default columns, with Chart where there are several. */
const CHARTS_DEFAULT_COLUMNS: readonly SoftwareAppColumn[] =
  SOFTWARE_APP_COLUMNS.filter(
    id => id === 'chart' || DEFAULT_SOFTWARE_APP_COLUMNS.includes(id),
  );

/** The Apps list's filters but Component. */
const ONE_CHART_FACETS = APP_FACETS.filter(facet => facet.id !== 'component');

/** And Chart first, where the entity names several. */
const CHARTS_FACETS: CatalogFacet<SoftwareAppRow>[] = [
  { id: 'chart', label: 'Chart', value: row => row.chartName },
  ...ONE_CHART_FACETS,
];

function copyOf(names: readonly string[]): SoftwareAppsListCopy {
  const charts = chartsPhrase(names);
  return {
    loading: 'Reading deployments…',
    searchLabel: 'Search deployments',
    plural: 'deployments',
    listLabel: 'Deployments',
    empty: {
      title: 'Not deployed',
      description: `None of your environments runs ${charts}.`,
    },
    partialEmpty: {
      title: 'Not found in what could be read',
      description: `Nothing that could be read runs ${charts}. The warning above names what could not be read, where it may run.`,
    },
    incompleteConsequence:
      'Apps installed from an OCI chart there can be missing here: their chart could not be read.',
  };
}

function ChartDeployments({ names }: { names: string[] }) {
  const several = names.length > 1;
  const offered = several ? CHARTS_COLUMNS : ONE_CHART_COLUMNS;
  const defaults = several
    ? CHARTS_DEFAULT_COLUMNS
    : DEFAULT_SOFTWARE_APP_COLUMNS;
  const { visibleColumns: saved, saveVisibleColumns } = useTableColumns(
    several ? ENTITY_DEPLOYMENTS_CHARTS_TABLE_ID : ENTITY_DEPLOYMENTS_TABLE_ID,
  );
  const columns = useMemo(
    () => ({
      offered,
      visible: visibleAppColumnsOf(saved, defaults, offered),
      onChange: (chosen: string[]) => saveVisibleColumns(['name', ...chosen]),
    }),
    [saved, defaults, offered, saveVisibleColumns],
  );
  const select = useCallback(
    (rows: SoftwareAppRow[]) => entityDeploymentRows(rows, names),
    [names],
  );
  const copy = useMemo(() => copyOf(names), [names]);
  return (
    <SoftwareAppsList
      select={select}
      facets={several ? CHARTS_FACETS : ONE_CHART_FACETS}
      columns={columns}
      copy={copy}
    />
  );
}

/**
 * An entity's Deployments tab: the rows of the Apps list that deploy one of
 * its charts, with the list's columns, filters, sorting and pages. The
 * provider above the Software routes has read them already.
 */
export function SoftwareCatalogEntityDeployments() {
  const { entity } = useCurrentCatalogEntity();
  const names = useMemo(() => entityChartNames(entity), [entity]);
  if (names.length === 0) {
    return (
      <EmptyStateCard
        title="No chart named"
        description="This entity is tagged helmchart but names no chart. Add the giantswarm.io/helmcharts annotation, with the chart's reference, to see where it is deployed."
      />
    );
  }
  return <ChartDeployments names={names} />;
}

/**
 * The Deployments tab's count, as the Apps tab counts: `'loading'` until the
 * list has its answer, the number of rows once it has, and left out where
 * the apps could not be read, where none was found but an environment did
 * not answer or its OCI charts could not be read, or where the entity names
 * no chart.
 */
export function useEntityDeploymentsCount(
  entity: Entity,
): RouteTabCount | undefined {
  const { data, unlistedInstallations, incompleteInstallations } =
    useDeploymentsData();
  const { status } = useSoftwareAppsState();
  const names = useMemo(() => entityChartNames(entity), [entity]);
  const count = useMemo(
    () => entityDeploymentRows(data, names).length,
    [data, names],
  );
  if (!hasDeploymentsTab(entity) || names.length === 0) {
    return undefined;
  }
  switch (status) {
    case 'loading':
      return 'loading';
    case 'ready':
      // 0 would say it runs nowhere, where an environment did not answer
      // or its OCI charts could not be read.
      return count === 0 &&
        (unlistedInstallations.length > 0 || incompleteInstallations.length > 0)
        ? undefined
        : count;
    case 'empty':
    case 'no-installations':
      return count;
    default:
      return undefined;
  }
}
