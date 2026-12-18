import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Cell,
  type ColumnConfig,
  Flex,
  type SortDescriptor,
  Table,
  Text,
  useTable,
} from '@backstage/ui';
import {
  ALL_INSTALLATIONS,
  applyInstallationScope,
  useInstallationScope,
} from '@giantswarm/backstage-plugin-gs-react';
import {
  connectorOwnerLabels,
  musterInstallationsQueryKey,
  OWNER_FACET_ID,
  OWNER_LABEL,
  organizationOwnerLabel,
  OwnerCell,
  useLinkedOwners,
  useOwnerFilterAddress,
  useOwnersOfInstallation,
} from '@giantswarm/backstage-plugin-muster-react';
import { PLATFORM_OWNER_KEY } from '@giantswarm/backstage-plugin-gs-common';
import {
  type CatalogFacet,
  CatalogFilterBar,
  CatalogNoMatch,
  EmptyStateCard,
  type FittingTier,
  LoadingIndicator,
  StackedRowList,
  type StackedRowItem,
  useCatalogFilters,
  useFittingColumns,
} from '@giantswarm/backstage-plugin-ui-react';

import { useModelKeyAccess } from '../../hooks/useOrganizationAccess';
import {
  egressPolicyTargetKey,
  useEgressPolicyAccess,
} from '../../hooks/useEgressPolicyAccess';
import {
  type NetworkPolicyRow,
  useNetworkPolicies,
} from '../../hooks/useNetworkPolicies';
import { useReplaceOrganizationCredential } from '../../hooks/useReplaceOrganizationCredential';
import { useSortOnShownColumn } from '../../hooks/useSortOnShownColumn';
import { listOf } from '../../lib/listOf';
import { BlockedConnectionsNotice } from '../BlockedConnectionsNotice';
import { useOrganizationDirectory } from '../OrganizationDirectoryProvider';
import { areChangesOff } from '../OrganizationPage/OrganizationStatusAlert';
import {
  ReplaceCredentialDialog,
  type ReplaceCredentialTarget,
} from '../ReplaceCredentialDialog';
import {
  credentialPairNames,
  credentialPairsOf,
  originsText,
} from './networkPolicyCredentials';
import { EgressPolicyDialog } from './EgressPolicyDialog';

export type CustomizeNetworkPoliciesPanelProps = {
  search: string;
};

type Row = NetworkPolicyRow & {
  /** The owner as the list names it: its namespace where two read alike. */
  ownerLabel: string;
};

/** A Replace asked for, with the organization whose Secret it writes. */
type Replacing = ReplaceCredentialTarget & {
  installation: string;
  organization: NonNullable<NetworkPolicyRow['source']['organization']>;
};

const COLUMN_MIN_WIDTHS = {
  name: 160,
  owner: 140,
  origins: 240,
  installation: 120,
  // The button's whole label.
  actions: 200,
} as const;

/** Left out first; its value joins the owner under the name. */
const DROPPED_FIRST = ['installation'] as const;

const DEFAULT_SORT: SortDescriptor = { column: 'name', direction: 'ascending' };

const compareText = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

function compareDefault(a: Row, b: Row): number {
  return (
    compareText(a.name, b.name) ||
    compareText(a.ownerLabel, b.ownerLabel) ||
    compareText(a.installation, b.installation)
  );
}

function sortRows(rows: Row[], sort: SortDescriptor | undefined): Row[] {
  const column = String(sort?.column ?? DEFAULT_SORT.column);
  const sign = sort?.direction === 'descending' ? -1 : 1;
  const compareColumn = (a: Row, b: Row) => {
    switch (column) {
      case 'owner':
        return compareText(a.ownerLabel, b.ownerLabel);
      case 'installation':
        return compareText(a.installation, b.installation);
      default:
        return compareDefault(a, b);
    }
  };
  return [...rows].sort(
    (a, b) => sign * compareColumn(a, b) || compareDefault(a, b),
  );
}

function searchRows(rows: Row[], search: string): Row[] {
  const needle = search.trim().toLowerCase();
  if (!needle) {
    return rows;
  }
  return rows.filter(row =>
    [row.name, row.ownerLabel, row.installation, originsText(row)].some(value =>
      value.toLowerCase().includes(needle),
    ),
  );
}

function ReplaceButtons({
  row,
  onReplace,
}: {
  row: Row;
  onReplace: (replacing: Replacing) => void;
}) {
  const organization = row.source.organization;
  const { credentials } = useModelKeyAccess(
    row.installation,
    row.source.namespace,
    { enabled: organization !== undefined },
  );
  if (!organization || !credentials) {
    return null;
  }
  const pairs = credentialPairsOf(row);
  const names = credentialPairNames(pairs);
  return (
    <Flex gap="1" style={{ flexWrap: 'wrap' }}>
      {pairs.map((pair, index) => {
        const what =
          pairs.length === 1 ? row.name : `${row.name} (${names[index]})`;
        return (
          <Button
            key={`${pair.secret}/${pair.key}`}
            variant="tertiary"
            size="small"
            aria-label={`Replace the credential of ${what}`}
            onPress={() =>
              onReplace({
                installation: row.installation,
                organization,
                label: what,
                request: {
                  kind: 'credential',
                  secret: pair.secret,
                  key: pair.key,
                },
              })
            }
          >
            {pairs.length === 1
              ? 'Replace credential'
              : `Replace ${names[index]}`}
          </Button>
        );
      })}
    </Flex>
  );
}

/** The Replace dialog, with the request of the organization it is for. */
function ReplaceDialog({
  replacing,
  onClose,
}: {
  replacing: Replacing;
  onClose: () => void;
}) {
  const request = useReplaceOrganizationCredential(
    replacing.installation,
    replacing.organization,
  );
  return (
    <ReplaceCredentialDialog
      target={replacing}
      onClose={() => {
        onClose();
        request.reset();
      }}
      request={request}
    />
  );
}

/** A policy the person may replace a credential of, if they may. */
function isReplaceable(row: Row): boolean {
  return (
    row.source.organization !== undefined &&
    !row.source.changesOff &&
    credentialPairsOf(row).length > 0
  );
}

/**
 * The Network policies tab of the shell's Customize screen: every network
 * policy (kagent EgressPolicy) the person can read on the installations in
 * scope, the platform's and those of their organizations' own and public
 * namespaces, each with its owner and the origins its agents may reach, and
 * Replace credential where the person may replace an organization's
 * credentials; filtered by owner (`?owner=<namespace>`, as the Connectors
 * list). Must be mounted inside an `OrganizationDirectoryProvider`.
 *
 * Every column while their minimums fit; without Environment, named under
 * the owner, below that; a stacked row per policy below that and at phone
 * width.
 */
export function CustomizeNetworkPoliciesPanel({
  search,
}: CustomizeNetworkPoliciesPanelProps) {
  const { scope } = useInstallationScope();
  const directory = useOrganizationDirectory();
  const installations = useMemo(
    () => applyInstallationScope(directory.installations, scope),
    [directory.installations, scope],
  );
  const unchecked = useMemo(
    () =>
      directory.uncheckedInstallations.filter(
        entry => scope === ALL_INSTALLATIONS || entry.installation === scope,
      ),
    [directory.uncheckedInstallations, scope],
  );
  // All keeps every owner picked; one installation those that are there.
  const keepsOwner = useCallback(
    (owner: string) => {
      if (owner === PLATFORM_OWNER_KEY || scope === ALL_INSTALLATIONS) {
        return true;
      }
      // Unread there, no organization is known to be there.
      const listing = directory.organizationsOf(scope);
      return (
        listing !== undefined &&
        listing.organizations.some(
          organization =>
            organization.namespace === owner ||
            organization.publicNamespace === owner,
        )
      );
    },
    [directory, scope],
  );
  useOwnersOfInstallation(scope, keepsOwner);
  const policies = useNetworkPolicies(installations);
  const { createTargets, editTargets } = useEgressPolicyAccess(
    policies.sources,
  );
  const [editor, setEditor] = useState<{ policy?: Row }>();
  // Where nothing could be read, and where only the platform's policies were.
  const installationFailures = [
    ...unchecked.map(({ installation, message }) => ({
      installation,
      message,
    })),
    ...policies.installationFailures.filter(
      failure => failure.what === 'installation',
    ),
  ];
  const organizationFailures = policies.installationFailures.filter(
    failure => failure.what === 'organizations',
  );
  const listingError = directory.listingError;
  const showsInstallation =
    scope === ALL_INSTALLATIONS && policies.supportedInstallations.length > 1;

  const linkedOwners = useLinkedOwners();
  const linkedOwnersKey = linkedOwners.key;
  const listRows = useMemo<Row[]>(() => {
    const labels = connectorOwnerLabels(
      new Map(
        policies.rows.map(({ source }) => [
          source.owner,
          organizationOwnerLabel(source.ownerName, source.kind === 'public'),
        ]),
      ),
    );
    return policies.rows.map(row => ({
      ...row,
      ownerLabel: labels.get(row.source.owner) ?? row.source.ownerName,
    }));
  }, [policies.rows]);
  const facets = useMemo<CatalogFacet<Row>[]>(() => {
    const labels = new Map(
      listRows.map(row => [row.source.owner, row.ownerLabel]),
    );
    return [
      {
        id: OWNER_FACET_ID,
        label: OWNER_LABEL,
        value: row => row.source.owner,
        // A picked owner no policy has reads as its namespace.
        optionLabel: key => labels.get(key) ?? key,
        // The platform first, as on the Connectors list.
        order: [PLATFORM_OWNER_KEY],
      },
    ];
  }, [listRows]);
  const searched = useMemo(
    () => searchRows(listRows, search),
    [listRows, search],
  );
  const filters = useCatalogFilters({
    items: listRows,
    searched,
    facets,
    initialSelection: linkedOwnersKey
      ? { [OWNER_FACET_ID]: linkedOwners.owners }
      : undefined,
  });
  const { onSelect, onClear } = useOwnerFilterAddress(filters, linkedOwners);

  const { tableProps } = useTable<Row>({
    mode: 'complete',
    data: filters.filtered,
    sortFn: sortRows,
    initialSort: DEFAULT_SORT,
    paginationOptions: { type: 'none' },
  });

  const [replacing, setReplacing] = useState<Replacing>();
  // The organization turned Pending erase or Erasing: its Replace closes,
  // so its confirm can't write, and stays closed.
  const replacingOff = useMemo(() => {
    if (!replacing) {
      return false;
    }
    const listed = directory
      .organizationsOf(replacing.installation)
      ?.organizations.find(
        organization =>
          organization.namespace === replacing.organization.namespace ||
          organization.publicNamespace === replacing.organization.namespace,
      );
    return listed ? areChangesOff(listed) : false;
  }, [directory, replacing]);
  useEffect(() => {
    if (replacingOff) {
      setReplacing(undefined);
    }
  }, [replacingOff]);
  const canEdit = useCallback(
    (row: Row) =>
      editTargets.has(egressPolicyTargetKey(row.source)) &&
      row.destinations.every(
        destination =>
          !destination.credentialHeader ||
          Boolean(destination.credentialSecret && destination.credentialKey),
      ),
    [editTargets],
  );
  const withActions = listRows.some(row => canEdit(row) || isReplaceable(row));
  const actionsCell = useCallback(
    (row: Row) => (
      <Flex direction="column" gap="1" align="start">
        {canEdit(row) && (
          <Button
            variant="tertiary"
            size="small"
            aria-label={`Edit network policy ${row.name}`}
            onPress={() => setEditor({ policy: row })}
          >
            Edit
          </Button>
        )}
        {isReplaceable(row) && (
          <ReplaceButtons row={row} onReplace={setReplacing} />
        )}
      </Flex>
    ),
    [canEdit],
  );

  const columnsFor = useCallback(
    (tier: FittingTier): ColumnConfig<Row>[] => [
      {
        id: 'name',
        label: 'Name',
        isRowHeader: true,
        isSortable: true,
        defaultWidth: '1.5fr',
        cell: row => {
          const under =
            tier === 'full' || !showsInstallation
              ? undefined
              : row.installation;
          return (
            <Cell>
              <Flex direction="column" gap="0.5" style={{ minWidth: 0 }}>
                <Text variant="body-medium" truncate title={row.name}>
                  {row.name}
                </Text>
                {under && (
                  <Text
                    variant="body-medium"
                    color="secondary"
                    truncate
                    title={under}
                  >
                    {under}
                  </Text>
                )}
              </Flex>
            </Cell>
          );
        },
      },
      {
        id: 'owner',
        label: 'Owner',
        isSortable: true,
        defaultWidth: '1.2fr',
        cell: row => (
          <OwnerCell label={row.ownerLabel} namespace={row.source.namespace} />
        ),
      },
      {
        id: 'origins',
        label: 'Origins',
        defaultWidth: '3fr',
        // Every origin, read whole: the line wraps.
        cell: row => (
          <Cell>
            <Text
              as="p"
              variant="body-medium"
              style={{ overflowWrap: 'anywhere' }}
            >
              {originsText(row)}
            </Text>
          </Cell>
        ),
      },
      ...(showsInstallation
        ? ([
            {
              id: 'installation',
              label: 'Environment',
              isSortable: true,
              defaultWidth: '1fr',
              cell: (row: Row) => (
                <Cell>
                  <Text variant="body-medium" truncate title={row.installation}>
                    {row.installation}
                  </Text>
                </Cell>
              ),
            },
          ] satisfies ColumnConfig<Row>[])
        : []),
      ...(withActions
        ? ([
            {
              id: 'actions',
              label: '',
              defaultWidth: '1fr',
              cell: (row: Row) => <Cell>{actionsCell(row)}</Cell>,
            },
          ] satisfies ColumnConfig<Row>[])
        : []),
    ],
    [showsInstallation, withActions, actionsCell],
  );
  const fit = useFittingColumns(columnsFor, {
    minWidths: COLUMN_MIN_WIDTHS,
    dropFirst: DROPPED_FIRST,
  });
  useSortOnShownColumn(tableProps.sort, fit.columns, DEFAULT_SORT);

  const stackedRows = useMemo<StackedRowItem[]>(
    () =>
      fit.isCompact
        ? sortRows(filters.filtered, DEFAULT_SORT).map(row => ({
            id: row.id,
            title: row.name,
            facts: [row.ownerLabel, showsInstallation && row.installation],
            description: originsText(row),
            actions: actionsCell(row),
          }))
        : [],
    [fit.isCompact, filters.filtered, showsInstallation, actionsCell],
  );

  const readFailures = policies.failures;
  const queryClient = useQueryClient();
  const checkAgain = () => {
    if (listingError) {
      void queryClient.refetchQueries({
        queryKey: musterInstallationsQueryKey(),
      });
    }
    policies.recheck();
    unchecked.forEach(({ installation }) => {
      void directory.recheck(installation);
    });
  };
  const checkAgainButton = (
    <Button variant="secondary" onPress={checkAgain}>
      Check again
    </Button>
  );
  const isLoading = directory.isLoading || policies.isLoading;
  const shown = filters.filtered.length;
  const nothingRead =
    policies.supportedInstallations.length === 0 && !isLoading;

  let body;
  if (listRows.length === 0 && isLoading) {
    body = <LoadingIndicator label="Reading your network policies…" />;
  } else if (
    nothingRead &&
    (listingError !== undefined || installationFailures.length > 0)
  ) {
    // What failed, and where agent-manager serves no network policies.
    const unsupported = policies.unsupportedInstallations;
    body = (
      <EmptyStateCard
        title="Could not read the network policies"
        description={[
          listingError && `The environments could not be read: ${listingError}`,
          ...installationFailures.map(failure => failure.message),
          unsupported.length > 0 &&
            `agent-manager on ${listOf(unsupported)} does not support network policies.`,
        ]
          .filter(Boolean)
          .join(' ')}
        actions={checkAgainButton}
      />
    );
  } else if (nothingRead) {
    const unsupported = policies.unsupportedInstallations;
    body = (
      <EmptyStateCard
        title="Network policies are not available here"
        description={
          unsupported.length > 0
            ? `agent-manager on ${listOf(unsupported)} does not support network policies.`
            : 'No environment in scope has agent-manager with organizations.'
        }
      />
    );
  } else if (
    listRows.length === 0 &&
    readFailures.length === 0 &&
    installationFailures.length === 0 &&
    organizationFailures.length === 0
  ) {
    body = (
      <EmptyStateCard
        title="No network policies"
        description="Neither the platform nor your organizations have a network policy here."
      />
    );
  } else if (listRows.length === 0) {
    // The alerts above say what could not be read.
    body = null;
  } else if (shown === 0) {
    body = (
      <CatalogNoMatch
        plural="network policies"
        search={search}
        isFiltered={filters.isFiltered}
        onClearFilters={onClear}
      />
    );
  } else if (fit.isCompact) {
    body = <StackedRowList aria-label="Network policies" rows={stackedRows} />;
  } else {
    body = (
      <Table<Row>
        {...tableProps}
        aria-label="Network policies"
        columnConfig={fit.columns}
      />
    );
  }

  // Beside rows (or an empty list), what could not be read and where
  // network policies are not served: never "no policies" for those.
  const partial = !nothingRead;
  return (
    <Flex direction="column" gap="5">
      <BlockedConnectionsNotice />
      {createTargets.length > 0 && (
        <Flex justify="end">
          <Button variant="primary" onPress={() => setEditor({})}>
            Add network policy
          </Button>
        </Flex>
      )}
      <CatalogFilterBar
        dimensions={filters.dimensions}
        onSelect={onSelect}
        // While nothing matches, the message below offers the way back: one
        // "Clear filters", not two.
        onClear={shown > 0 ? onClear : undefined}
      />
      {partial && readFailures.length > 0 && (
        <Alert
          status="warning"
          title={`Could not read the network policies of ${listOf(
            readFailures.map(failure =>
              showsInstallation
                ? `${failure.source.ownerName} on ${failure.source.installation}`
                : failure.source.ownerName,
            ),
          )}`}
          description={[...new Set(readFailures.map(f => f.message))].join(' ')}
          customActions={checkAgainButton}
        />
      )}
      {partial && installationFailures.length > 0 && (
        <Alert
          status="warning"
          title={`Could not read the network policies on ${listOf(
            installationFailures.map(failure => failure.installation),
          )}`}
          description={installationFailures
            .map(failure => failure.message)
            .join(' ')}
          customActions={checkAgainButton}
        />
      )}
      {partial && organizationFailures.length > 0 && (
        <Alert
          status="warning"
          title={`Could not read the network policies of your organizations on ${listOf(
            organizationFailures.map(failure => failure.installation),
          )}`}
          description={`The platform's are listed. ${organizationFailures
            .map(failure => failure.message)
            .join(' ')}`}
          customActions={checkAgainButton}
        />
      )}
      {partial && policies.unsupportedInstallations.length > 0 && (
        <Alert
          status="info"
          title={`agent-manager on ${listOf(
            policies.unsupportedInstallations,
          )} does not support network policies`}
          description="None are listed for it."
        />
      )}
      {/* Measured whatever it holds, so the layout is known before the
          rows arrive. */}
      <div ref={fit.ref}>{body}</div>
      {replacing && !replacingOff && (
        <ReplaceDialog
          key={`${replacing.installation}/${replacing.organization.namespace}`}
          replacing={replacing}
          onClose={() => setReplacing(undefined)}
        />
      )}
      {editor && (
        <EgressPolicyDialog
          targets={
            editor.policy
              ? policies.sources.flatMap(source =>
                  source.organization &&
                  source.installation === editor.policy?.installation &&
                  source.namespace === editor.policy?.namespace &&
                  canEdit(editor.policy)
                    ? [{ ...source, organization: source.organization }]
                    : [],
                )
              : createTargets
          }
          policy={editor.policy}
          policies={policies.rows}
          onClose={() => setEditor(undefined)}
        />
      )}
    </Flex>
  );
}
