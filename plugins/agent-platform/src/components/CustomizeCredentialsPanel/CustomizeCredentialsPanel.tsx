import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  Alert,
  Button,
  ButtonLink,
  Cell,
  type ColumnConfig,
  Flex,
  Link,
  Table,
  Text,
} from '@backstage/ui';
import {
  ALL_INSTALLATIONS,
  applyInstallationScope,
  useInstallationScope,
} from '@giantswarm/backstage-plugin-gs-react';
import {
  OWNER_FACET_ID,
  OWNER_LABEL,
  OwnerCell,
  PLATFORM_OWNER_LABEL,
  useLinkedOwners,
  useOwnerFilterAddress,
  useOwnersOfInstallation,
} from '@giantswarm/backstage-plugin-muster-react';
import { useSelfSubjectAccessReview } from '@giantswarm/backstage-plugin-kubernetes-react';
import { PLATFORM_OWNER_KEY } from '@giantswarm/backstage-plugin-gs-common';
import {
  type CatalogFacet,
  CatalogFilterBar,
  CatalogNoMatch,
  EmptyStateCard,
  type FittingTier,
  INITIAL_ROWS,
  LoadingIndicator,
  ShowMore,
  StackedRowList,
  type StackedRowItem,
  UnreachableInstallationsAlert,
  useCatalogFilters,
  useFittingColumns,
  useVisibleSort,
} from '@giantswarm/backstage-plugin-ui-react';

import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import { useConnectorCredentials } from '../../hooks/useConnectorCredentials';
import { useNetworkPolicies } from '../../hooks/useNetworkPolicies';
import { useReplaceOrganizationCredential } from '../../hooks/useReplaceOrganizationCredential';
import { listOf } from '../../lib/listOf';
import { newModelRouteRef } from '../../routes';
import { useCustomizeData } from '../CustomizeDataProvider';
import { useModelConfigs } from '../ModelConfigsProvider';
import { useOrganizationDirectory } from '../OrganizationDirectoryProvider';
import { areChangesOff } from '../OrganizationPage/OrganizationStatusAlert';
import {
  ReplaceCredentialDialog,
  type ReplaceCredentialTarget,
} from '../ReplaceCredentialDialog';
import {
  CREDENTIAL_STATUS_LABELS,
  CREDENTIAL_USE_LABELS,
  CREDENTIALS_DEFAULT_SORT,
  type CredentialRow,
  type CredentialUse,
  credentialOrganizationOf,
  credentialRowsOf,
  isOldStyleKeyName,
  OLD_STYLE_KEY_NOTE,
  searchCredentialRows,
  sortCredentialRows,
  usesText,
} from './credentialRows';

export type CustomizeCredentialsPanelProps = {
  search: string;
};

/** A Replace asked for, with the organization whose Secret it writes. */
type CredentialReplacementTarget = ReplaceCredentialTarget & {
  rowId: string;
  installation: string;
  organization: NonNullable<CredentialRow['organization']>;
};

const COLUMN_MIN_WIDTHS = {
  credential: 200,
  uses: 220,
  owner: 140,
  status: 155,
  installation: 150,
  replace: 170,
} as const;

/** Left out first; its value joins the owner under the credential. */
const DROPPED_FIRST = ['installation'] as const;

const STATUS_FACET_ID = 'status';
const USES_FACET_ID = 'uses';

function UsesCell({ row }: { row: CredentialRow }) {
  const { modelDetail, networkPolicies, connectors } = useCustomizePaths();
  const policiesHref = networkPolicies?.({
    installation: row.installation,
    owner: row.owner,
  });
  const kindLinks = {
    model: undefined,
    egressPolicy: policiesHref,
    connector: connectors,
  };
  const kinds = (['model', 'egressPolicy', 'connector'] as const).filter(kind =>
    row.uses.some(use => use.kind === kind),
  );
  return (
    <Flex direction="column" gap="0.5" style={{ minWidth: 0 }}>
      {kinds.map(kind => (
        <Text key={kind} as="p" variant="body-medium">
          <Text as="span" variant="body-medium" color="secondary">
            {kindLinks[kind] ? (
              <Link href={kindLinks[kind]}>{CREDENTIAL_USE_LABELS[kind]}</Link>
            ) : (
              CREDENTIAL_USE_LABELS[kind]
            )}
            :{' '}
          </Text>
          {row.uses
            .filter(use => use.kind === kind)
            .map((use, index) => {
              const href =
                use.kind === 'model'
                  ? modelDetail?.({
                      installation: row.installation,
                      namespace: row.namespace,
                      name: use.name,
                    })
                  : undefined;
              return (
                <span key={`${use.kind}/${use.name}`}>
                  {index > 0 && ', '}
                  {href ? <Link href={href}>{use.label}</Link> : use.label}
                </span>
              );
            })}
        </Text>
      ))}
    </Flex>
  );
}

function StatusText({ row }: { row: CredentialRow }) {
  const hint: Record<CredentialRow['status'], string> = {
    resolved:
      'The model controller found the referenced resources. The provider checks the key when the model is used.',
    connected: 'Muster connected with this header credential.',
    applied: 'Flux lists the Secret in its applied inventory.',
    secretMissing:
      'The model controller could not find this Secret. Reconfigure the model to supply a credential.',
    keyMissing: 'The model controller found the Secret without this key.',
    unknown:
      'The available status does not establish whether the credential is available.',
  };
  return (
    <Text
      variant="body-medium"
      color={row.status === 'unknown' ? 'secondary' : 'primary'}
      title={hint[row.status]}
    >
      {CREDENTIAL_STATUS_LABELS[row.status]}
    </Text>
  );
}

/**
 * The row's action: Replace credential for a person who may update the
 * organization's Secrets, otherwise why there is none.
 */
function RowAction({
  row,
  onReplace,
}: {
  row: CredentialRow;
  onReplace: (target: CredentialReplacementTarget) => void;
}) {
  const organization = row.organization;
  const secretMissing = row.status === 'secretMissing';
  const connectorUses = row.uses.filter(use => use.kind === 'connector');
  const connectorCredential = connectorUses.length > 0;
  const connectorCanRotate =
    !connectorCredential ||
    (connectorUses.length === row.uses.length &&
      connectorUses.every(use => use.rotatable));
  const { allowed, isLoading, isError } = useSelfSubjectAccessReview(
    row.installation,
    {
      group: '',
      resource: 'secrets',
      namespace: row.namespace,
      verb: 'update',
    },
    {
      enabled:
        organization !== undefined &&
        !row.changesOff &&
        !secretMissing &&
        connectorCanRotate,
    },
  );
  if (!organization) {
    return (
      <Text variant="body-medium" color="secondary">
        {row.owner === PLATFORM_OWNER_KEY
          ? 'Managed by the platform'
          : 'Read only'}
      </Text>
    );
  }
  if (row.changesOff) {
    return (
      <Text variant="body-medium" color="secondary">
        Organization is being erased
      </Text>
    );
  }
  if (isLoading) {
    return (
      <Text variant="body-medium" color="secondary">
        Checking access…
      </Text>
    );
  }
  if (secretMissing) {
    return (
      <Text variant="body-medium" color="secondary">
        Reconfigure the model
      </Text>
    );
  }
  if (!allowed) {
    return (
      <Text variant="body-medium" color="secondary">
        {isError
          ? 'Could not check replacement access'
          : 'Organization admins replace it'}
      </Text>
    );
  }
  const what = usesText(row);
  return (
    <Button
      variant="tertiary"
      size="small"
      aria-label={`Replace the credential ${row.secret}, key ${row.key}, used by ${what}`}
      onPress={() =>
        onReplace({
          rowId: row.id,
          installation: row.installation,
          organization,
          title: `Replace credentials in Secret ${row.secret}?`,
          request: connectorCredential
            ? { kind: 'connector-credential', secret: row.secret }
            : { kind: 'credential', secret: row.secret, key: row.key },
        })
      }
    >
      Replace credential
    </Button>
  );
}

/** The Replace dialog, with the request of the organization it is for. */
function ReplaceDialog({
  replacing,
  onClose,
}: {
  replacing: CredentialReplacementTarget;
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

/** Credential references in the installation scope from CustomizeDataProvider. */
export function CustomizeCredentialsPanel({
  search,
}: CustomizeCredentialsPanelProps) {
  const { scope } = useInstallationScope();
  const directory = useOrganizationDirectory();
  const { modelRows } = useCustomizeData();
  const models = useModelConfigs();
  const installations = useMemo(
    () => applyInstallationScope(directory.installations, scope),
    [directory.installations, scope],
  );
  const keepsOwner = useCallback(
    (owner: string) => {
      if (owner === PLATFORM_OWNER_KEY || scope === ALL_INSTALLATIONS) {
        return true;
      }
      return (
        credentialOrganizationOf(directory.organizationsOf(scope), owner) !==
        undefined
      );
    },
    [directory, scope],
  );
  useOwnersOfInstallation(scope, keepsOwner);
  const policies = useNetworkPolicies(installations, { membersOnly: true });
  const connectorCredentials = useConnectorCredentials(installations);

  const changesOffOf = useCallback(
    (installation: string, namespace: string) => {
      const listed = credentialOrganizationOf(
        directory.organizationsOf(installation),
        namespace,
      );
      return listed ? areChangesOff(listed) : false;
    },
    [directory],
  );
  const listRows = useMemo<CredentialRow[]>(
    () =>
      credentialRowsOf({
        models: modelRows.filter(
          row => scope === ALL_INSTALLATIONS || row.installation === scope,
        ),
        policies: policies.rows,
        connectors: connectorCredentials.rows,
        organizationsOf: directory.organizationsOf,
        platformNamespaceOf: directory.platformNamespaceOf,
        changesOffOf,
        platformLabel: PLATFORM_OWNER_LABEL,
      }),
    [
      modelRows,
      scope,
      policies.rows,
      connectorCredentials.rows,
      directory,
      changesOffOf,
    ],
  );
  const showsInstallation =
    scope === ALL_INSTALLATIONS &&
    new Set(listRows.map(row => row.installation)).size > 1;

  const linkedOwners = useLinkedOwners();
  const facets = useMemo<CatalogFacet<CredentialRow>[]>(() => {
    const labels = new Map(listRows.map(row => [row.owner, row.ownerLabel]));
    return [
      {
        id: OWNER_FACET_ID,
        label: OWNER_LABEL,
        value: row => row.owner,
        optionLabel: key => labels.get(key) ?? key,
        order: [PLATFORM_OWNER_KEY],
      },
      {
        id: USES_FACET_ID,
        label: 'Used by',
        value: row => [...new Set(row.uses.map(use => use.kind))],
        optionLabel: key =>
          CREDENTIAL_USE_LABELS[key as CredentialUse['kind']] ?? key,
      },
      {
        id: STATUS_FACET_ID,
        label: 'Status',
        value: row => row.status,
        optionLabel: key =>
          CREDENTIAL_STATUS_LABELS[key as CredentialRow['status']] ?? key,
      },
    ];
  }, [listRows]);
  const searched = useMemo(
    () => searchCredentialRows(listRows, search),
    [listRows, search],
  );
  const filters = useCatalogFilters({
    items: listRows,
    searched,
    facets,
    initialSelection: linkedOwners.key
      ? { [OWNER_FACET_ID]: linkedOwners.owners }
      : undefined,
  });
  const { onSelect, onClear } = useOwnerFilterAddress(filters, linkedOwners);

  const [replacing, setReplacing] = useState<CredentialReplacementTarget>();
  const replacementRow =
    replacing && listRows.find(row => row.id === replacing.rowId);
  const replacementUnavailable =
    !replacementRow?.organization ||
    replacementRow.changesOff ||
    replacementRow.status === 'secretMissing';
  useEffect(() => {
    if (replacementUnavailable) {
      setReplacing(undefined);
    }
  }, [replacementUnavailable]);
  const actionCell = useCallback(
    (row: CredentialRow): ReactNode => (
      <RowAction row={row} onReplace={setReplacing} />
    ),
    [],
  );

  const columnsFor = useCallback(
    (tier: FittingTier): ColumnConfig<CredentialRow>[] => [
      {
        id: 'credential',
        label: 'Credential',
        isRowHeader: true,
        isSortable: true,
        defaultWidth: '1.5fr',
        cell: row => {
          const under = [
            `Key ${row.key}`,
            tier !== 'full' && showsInstallation && row.installation,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <Cell>
              <Flex direction="column" gap="0.5" style={{ minWidth: 0 }}>
                <Text
                  as="p"
                  variant="body-medium"
                  style={{ overflowWrap: 'anywhere' }}
                >
                  {row.secret}
                </Text>
                <Text
                  as="p"
                  variant="body-medium"
                  color="secondary"
                  style={{ overflowWrap: 'anywhere' }}
                >
                  {under}
                </Text>
                {row.organization && isOldStyleKeyName(row.secret) && (
                  <Text as="p" variant="body-medium" color="warning">
                    {OLD_STYLE_KEY_NOTE}
                  </Text>
                )}
              </Flex>
            </Cell>
          );
        },
      },
      {
        id: 'uses',
        label: 'Used by',
        defaultWidth: '2fr',
        cell: row => (
          <Cell>
            <UsesCell row={row} />
          </Cell>
        ),
      },
      {
        id: 'owner',
        label: 'Owner',
        isSortable: true,
        defaultWidth: '1.2fr',
        cell: row => (
          <OwnerCell label={row.ownerLabel} namespace={row.namespace} />
        ),
      },
      {
        id: 'status',
        label: 'Status',
        isSortable: true,
        defaultWidth: '0.8fr',
        cell: row => (
          <Cell>
            <StatusText row={row} />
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
              cell: (row: CredentialRow) => (
                <Cell>
                  <Text variant="body-medium" truncate title={row.installation}>
                    {row.installation}
                  </Text>
                </Cell>
              ),
            },
          ] satisfies ColumnConfig<CredentialRow>[])
        : []),
      {
        id: 'replace',
        label: 'Action',
        defaultWidth: '1fr',
        cell: (row: CredentialRow) => <Cell>{actionCell(row)}</Cell>,
      },
    ],
    [showsInstallation, actionCell],
  );
  const fit = useFittingColumns(columnsFor, {
    minWidths: COLUMN_MIN_WIDTHS,
    dropFirst: DROPPED_FIRST,
  });
  const { sort, onSortChange } = useVisibleSort(
    CREDENTIALS_DEFAULT_SORT,
    CREDENTIALS_DEFAULT_SORT,
    fit.hiddenIds,
  );
  const sorted = useMemo(
    () =>
      sortCredentialRows(
        filters.filtered,
        fit.isCompact ? CREDENTIALS_DEFAULT_SORT : sort,
      ),
    [filters.filtered, fit.isCompact, sort],
  );
  const stackedRowOf = (row: CredentialRow): StackedRowItem => ({
    id: row.id,
    title: row.secret,
    facts: [
      `Key ${row.key}`,
      row.ownerLabel,
      CREDENTIAL_STATUS_LABELS[row.status],
      showsInstallation && row.installation,
    ],
    details: <UsesCell row={row} />,
    actions: actionCell(row),
  });

  const newModelLink = useRouteRef(newModelRouteRef);
  const policyFailures = [
    ...policies.failures.map(failure =>
      showsInstallation
        ? `${failure.source.ownerName} on ${failure.source.installation}`
        : failure.source.ownerName,
    ),
    ...policies.installationFailures.map(failure => failure.installation),
  ];
  const policyFailureMessages = [
    ...new Set([
      ...policies.failures.map(failure => failure.message),
      ...policies.installationFailures.map(failure => failure.message),
    ]),
  ];
  const incompletePolicyReferences = policies.rows.some(
    policy =>
      (policy.source.kind === 'platform' ||
        credentialOrganizationOf(
          directory.organizationsOf(policy.installation),
          policy.source.namespace,
        )) &&
      policy.destinations.some(
        destination =>
          destination.credentialHeader &&
          (!destination.credentialSecret || !destination.credentialKey),
      ),
  );
  const isLoading =
    directory.isLoading ||
    models.isLoading ||
    policies.isLoading ||
    connectorCredentials.isLoading;
  const shown = filters.filtered.length;

  let body;
  if (listRows.length === 0 && isLoading) {
    body = <LoadingIndicator label="Reading your credentials…" />;
  } else if (!models.hasInstallations) {
    body = (
      <EmptyStateCard
        title="No environments configured"
        description="Credentials are read from your environments, and this portal knows none."
      />
    );
  } else if (listRows.length === 0) {
    body =
      models.unreachableInstallations.length > 0 ||
      policyFailures.length > 0 ? null : (
        <EmptyStateCard
          title="No credentials yet"
          description="A credential is added with what uses it: add a model with its API key, and it is listed here."
          actions={
            newModelLink && (
              <ButtonLink href={newModelLink()} variant="secondary">
                Add a model
              </ButtonLink>
            )
          }
        />
      );
  } else if (shown === 0) {
    body = (
      <CatalogNoMatch
        plural="credentials"
        search={search}
        isFiltered={filters.isFiltered}
        onClearFilters={onClear}
      />
    );
  } else {
    body = (
      <ShowMore items={sorted} initial={INITIAL_ROWS} noun="credential">
        {page =>
          fit.isCompact ? (
            <StackedRowList
              aria-label="Credentials"
              rows={page.map(stackedRowOf)}
            />
          ) : (
            <Table<CredentialRow>
              aria-label="Credentials"
              columnConfig={fit.columns}
              data={page}
              sort={{ descriptor: sort, onSortChange }}
              pagination={{ type: 'none' }}
            />
          )
        }
      </ShowMore>
    );
  }

  return (
    <Flex direction="column" gap="5">
      <CatalogFilterBar
        dimensions={filters.dimensions}
        onSelect={onSelect}
        onClear={shown > 0 ? onClear : undefined}
      />
      <UnreachableInstallationsAlert
        installations={models.unreachableInstallations}
        resourceName="model credentials"
        isLoading={models.isLoading}
      />
      {connectorCredentials.hasError && (
        <Alert
          status="warning"
          title="Some connector credentials could not be listed"
          description={
            connectorCredentials.hasStaleRows
              ? 'Those shown from an earlier load may be out of date.'
              : undefined
          }
        />
      )}
      {policyFailures.length > 0 && (
        <Alert
          status="warning"
          title={`Could not read the network policy credentials of ${listOf(
            policyFailures,
          )}`}
          description={`Model credentials are listed. ${policyFailureMessages.join(
            ' ',
          )}`}
          customActions={
            <Button variant="secondary" onPress={policies.recheck}>
              Check again
            </Button>
          }
        />
      )}
      {policies.unsupportedInstallations.length > 0 && (
        <Alert
          status="info"
          title={`agent-manager on ${listOf(
            policies.unsupportedInstallations,
          )} does not support network policies`}
          description="Network policy credentials are unavailable on it."
        />
      )}
      {incompletePolicyReferences && (
        <Alert
          status="info"
          title="Some network policy credentials could not be listed"
          description="An agent-manager returned a credential header without its Secret and key names."
        />
      )}
      <div ref={fit.ref}>{body}</div>
      {replacing && !replacementUnavailable && (
        <ReplaceDialog
          key={`${replacing.installation}/${replacing.organization.namespace}`}
          replacing={replacing}
          onClose={() => setReplacing(undefined)}
        />
      )}
    </Flex>
  );
}
