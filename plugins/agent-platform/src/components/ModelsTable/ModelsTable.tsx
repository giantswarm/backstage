import { useCallback, useMemo } from 'react';
import {
  Cell,
  CellText,
  ColumnConfig,
  Table,
  Text,
  useTable,
} from '@backstage/ui';
import { Link } from '@backstage/core-components';
import { useNavigate } from 'react-router-dom';
import type {
  ModelConfig,
  ModelConfigCondition,
  ModelConfigReadiness,
} from '@giantswarm/backstage-plugin-kubernetes-react';

import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import {
  stopRowPress,
  useVisibleSort,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  servingShortcutFor,
  summarizeClientServing,
  type ClientServingState,
  type ClientServingSummary,
  type ServingBackend,
  type ServingCapabilities,
  type ServingShortcut,
} from '../../lib/serving';
import { ModelServingStatus } from '../ModelServingStatus';
import { ModelReadinessCell } from './readinessStatus';

/** The default order, and the one while the Installation column is hidden. */
const BY_INSTALLATION = {
  column: 'installation',
  direction: 'ascending',
} as const;
const BY_NAME = { column: 'name', direction: 'ascending' } as const;

/**
 * What the serving layer says about the model a ModelConfig's endpoint points
 * at, when the endpoint is the serving layer's — the link from the agents'
 * side of the Models tab to the serving side: the served model (a KServe
 * LLMInferenceService, an Ollama model) and its readiness, or `notServing` for a
 * model that is gone, plus the one-click fix the installation offers for it.
 * Plain data, so the row stays sortable and serialisable.
 */
export type ModelServedBy = ClientServingSummary & {
  shortcut?: ServingShortcut;
};

export function toModelServedBy(
  state: ClientServingState,
  capabilities: ServingCapabilities,
  operatingBackend?: ServingBackend,
): ModelServedBy {
  const shortcut = servingShortcutFor(state, capabilities, operatingBackend);
  return {
    ...summarizeClientServing(state),
    ...(shortcut ? { shortcut } : {}),
  };
}

/**
 * A ModelConfig whose model nothing answers for is still listed — deleting it
 * is the user's call — but reads as such: its text steps back, the status
 * label and its fix stay at full strength.
 */
export function isModelRowMuted(row: ModelRow): boolean {
  return row.servedBy?.readiness === 'notServing';
}

/** The muted look; opacity rather than colour so links keep reading as links. */
const MUTED_STYLE = { opacity: 0.55 } as const;

/** One list row — plain data derived once, so sorting works on strings. */
export type ModelRow = {
  /** Stable unique key: installation + namespace + resource name. */
  id: string;
  installation: string;
  name: string;
  namespace: string;
  displayName: string;
  provider: string;
  model: string;
  /** The configured base URL/host; empty = the provider's default endpoint. */
  endpoint: string;
  apiKeySecret?: string;
  /** The key of `apiKeySecret` the model reads. */
  apiKeySecretKey?: string;
  resolvedRefs?: Pick<ModelConfigCondition, 'status' | 'reason'>;
  readiness: ModelConfigReadiness;
  /** The controller's own explanation, for the status tooltip. */
  readinessMessage?: string;
  /**
   * The type of the condition that failed (`getFailedCondition`), e.g.
   * `ResolvedRefs` while `Accepted` holds: what the status label names.
   */
  failedCondition?: string;
  /**
   * The controller has not reconciled the latest change yet, so
   * `readinessMessage` describes the previous spec (see `modelStatus`).
   */
  isStale?: boolean;
  /** The in-cluster served model behind `endpoint`, when known. */
  servedBy?: ModelServedBy;
  /** Its namespace's default model (`defaultModelIds`). */
  isDefault?: boolean;
};

export function toModelRow(
  modelConfig: ModelConfig,
  servedBy?: ModelServedBy,
): ModelRow {
  const isStale = modelConfig.isStale();
  const condition = modelConfig.getCondition('ResolvedRefs');
  const generation = modelConfig.jsonData.metadata?.generation;
  const observedGeneration =
    condition?.observedGeneration ??
    modelConfig.jsonData.status?.observedGeneration;
  const resolvedRefs =
    !isStale && generation === observedGeneration ? condition : undefined;
  const failedCondition = modelConfig.getFailedCondition()?.type;
  return {
    id: `${modelConfig.cluster}/${modelConfig.getNamespace() ?? ''}/${modelConfig.getName()}`,
    installation: modelConfig.cluster,
    name: modelConfig.getName(),
    namespace: modelConfig.getNamespace() ?? '',
    displayName: modelConfig.getDisplayName(),
    provider: modelConfig.getProvider() ?? '',
    model: modelConfig.getModel() ?? '',
    endpoint: modelConfig.getEndpoint() ?? '',
    apiKeySecret: modelConfig.getApiKeySecret(),
    apiKeySecretKey: modelConfig.getApiKeySecretKey(),
    ...(resolvedRefs && { resolvedRefs }),
    readiness: modelConfig.getReadiness(),
    readinessMessage: modelConfig.getReadinessMessage(),
    ...(failedCondition ? { failedCondition } : {}),
    ...(isStale ? { isStale } : {}),
    ...(servedBy ? { servedBy } : {}),
  };
}

/**
 * Client-side sorting. Every column falls back to installation/namespace/name
 * as a tiebreaker so equal values keep a stable, readable order rather than
 * the arbitrary one the fleet queries happened to resolve in.
 */
export function sortModelsBy(
  rows: ModelRow[],
  sort: { column: unknown; direction: 'ascending' | 'descending' },
): ModelRow[] {
  const column = String(sort.column);
  const factor = sort.direction === 'ascending' ? 1 : -1;
  const value = (row: ModelRow): string => {
    switch (column) {
      case 'name':
        return row.displayName;
      case 'provider':
        return row.provider;
      case 'model':
        return row.model;
      case 'endpoint':
        return row.endpoint;
      case 'readiness':
        return row.readiness;
      case 'installation':
        return row.installation;
      default:
        return '';
    }
  };

  return [...rows].sort((a, b) => {
    const primary = value(a).localeCompare(value(b)) * factor;
    // The tiebreaker stays ascending regardless of direction, so reversing a
    // sort does not shuffle rows that compare equal.
    return primary !== 0 ? primary : a.id.localeCompare(b.id);
  });
}

function getColumnConfig(
  hrefFor: (row: ModelRow) => string | undefined,
): ColumnConfig<ModelRow>[] {
  return [
    {
      id: 'name',
      label: 'Model config',
      isSortable: true,
      isRowHeader: true,
      // What a row is found by, so it takes the room the short columns give up.
      defaultWidth: '3fr',
      minWidth: 220,
      cell: row => {
        const href = hrefFor(row);

        // A real anchor on the name, *as well as* the whole-row onClick below —
        // same two affordances (and the same colour handling) as AgentsTable's
        // name cell.
        return (
          <Cell style={isModelRowMuted(row) ? MUTED_STYLE : undefined}>
            {href ? (
              <Link
                to={href}
                title={row.displayName}
                onPointerDown={stopRowPress}
                onPointerUp={stopRowPress}
                onClick={stopRowPress}
              >
                <Text
                  as="p"
                  variant="body-medium"
                  truncate
                  style={{ color: 'inherit' }}
                >
                  {row.displayName}
                </Text>
              </Link>
            ) : (
              <Text
                as="p"
                variant="body-medium"
                truncate
                title={row.displayName}
              >
                {row.displayName}
              </Text>
            )}
            {row.isDefault && (
              <Text variant="body-small" color="secondary">
                Default
              </Text>
            )}
            {row.displayName !== row.name && (
              <Text
                variant="body-small"
                color="secondary"
                truncate
                title={row.name}
              >
                {row.name}
              </Text>
            )}
          </Cell>
        );
      },
    },
    {
      id: 'readiness',
      label: 'Status',
      isSortable: true,
      // Sized for the longest label, "Not accepted".
      defaultWidth: '1fr',
      minWidth: 140,
      cell: row => <ModelReadinessCell row={row} />,
    },
    {
      id: 'provider',
      label: 'Provider',
      isSortable: true,
      defaultWidth: '0.75fr',
      minWidth: 110,
      cell: row => (
        <CellText
          title={row.provider || '—'}
          color={isModelRowMuted(row) ? 'secondary' : undefined}
        />
      ),
    },
    {
      id: 'model',
      label: 'Model',
      isSortable: true,
      defaultWidth: '1.5fr',
      minWidth: 140,
      cell: row => (
        <CellText
          title={row.model || '—'}
          color={isModelRowMuted(row) ? 'secondary' : undefined}
        />
      ),
    },
    {
      id: 'endpoint',
      label: 'Endpoint',
      isSortable: true,
      defaultWidth: '2fr',
      minWidth: 180,
      // Empty means the provider's own default endpoint, which is worth saying
      // rather than leaving a blank that reads as "unknown". When the endpoint
      // is the serving layer's, say which model answers there and whether it
      // does — that is the link between a ModelConfig and the
      // LLMInferenceService or Ollama model behind it, with the fix inline
      // where there is one.
      cell: row => (
        <Cell>
          <Text
            as="p"
            variant="body-medium"
            truncate
            title={row.endpoint || undefined}
            style={isModelRowMuted(row) ? MUTED_STYLE : undefined}
          >
            {row.endpoint || 'Provider default'}
          </Text>
          {row.servedBy && (
            <ModelServingStatus
              serving={row.servedBy}
              shortcut={row.servedBy.shortcut}
            />
          )}
        </Cell>
      ),
    },
    {
      id: 'installation',
      label: 'Environment',
      isSortable: true,
      // Room for the label beside the sort arrow: it is the initial sort.
      defaultWidth: '0.75fr',
      minWidth: 130,
      cell: row => (
        <CellText
          title={row.installation}
          color={isModelRowMuted(row) ? 'secondary' : undefined}
        />
      ),
    },
  ];
}

/** Columns the page may drop because every row would repeat the same value. */
export type HideableModelColumn = 'installation';

export type ModelsTableProps = {
  rows: ModelRow[];
  /** Columns to leave out. */
  hideColumns?: ReadonlyArray<HideableModelColumn>;
};

/**
 * Presentational table of ModelConfigs. The page owns loading and the
 * unreachable-installations notice; this only renders the rows and the empty
 * state. Pagination stays off for the same reason as AgentsTable.
 */
export function ModelsTable({ rows, hideColumns }: ModelsTableProps) {
  const navigate = useNavigate();
  const { modelDetail: modelDetailRoute } = useCustomizePaths();

  // All three parameters are needed: a ModelConfig name is only unique within
  // a namespace on one installation. Undefined when the route isn't bound, in
  // which case rows render as plain text rather than as links that go nowhere.
  const hrefFor = useCallback(
    (row: ModelRow) =>
      modelDetailRoute?.({
        installation: row.installation,
        namespace: row.namespace,
        name: row.name,
      }),
    [modelDetailRoute],
  );

  const columnConfig = useMemo(
    () =>
      getColumnConfig(hrefFor).filter(
        column =>
          !hideColumns?.includes(String(column.id) as HideableModelColumn),
      ),
    [hrefFor, hideColumns],
  );

  const { sort, onSortChange } = useVisibleSort(
    BY_INSTALLATION,
    BY_NAME,
    hideColumns,
  );
  const { tableProps } = useTable<ModelRow>({
    mode: 'complete',
    data: rows,
    sortFn: sortModelsBy,
    sort,
    onSortChange,
    paginationOptions: { type: 'none' },
  });

  return (
    <Table<ModelRow>
      {...tableProps}
      columnConfig={columnConfig}
      rowConfig={{
        // Whole-row click as a convenience, on top of the anchor on the name.
        // `onClick` + navigate rather than `getHref` — without BUIProvider a
        // bui href does a full page reload (see AgentsTable).
        onClick: row => {
          const href = hrefFor(row);
          if (href) {
            navigate(href);
          }
        },
      }}
      emptyState={
        <Text variant="body-medium" color="secondary">
          No models found.
        </Text>
      }
    />
  );
}
