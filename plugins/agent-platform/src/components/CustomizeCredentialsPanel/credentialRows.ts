import type { SortDescriptor } from '@backstage/ui';
import { PLATFORM_OWNER_KEY } from '@giantswarm/backstage-plugin-gs-common';
import { organizationOwnerLabel } from '@giantswarm/backstage-plugin-muster-react';

import type { NetworkPolicyRow } from '../../hooks/useNetworkPolicies';
import type { CredentialConnectorRow } from '../../hooks/useConnectorCredentials';
import type {
  ListedOrganization,
  OrganizationListing,
  OrganizationNamespace,
} from '../../lib/organizations';
import type { ModelRow } from '../ModelsTable';
import { credentialPairsOf } from '../CustomizeNetworkPoliciesPanel/networkPolicyCredentials';

export type CredentialUseKind = 'model' | 'egressPolicy' | 'connector';

export function credentialOrganizationOf(
  listing: OrganizationListing | undefined,
  namespace: string,
): ListedOrganization | undefined {
  return listing?.organizations.find(
    organization =>
      organization.permissions?.member &&
      (namespace === organization.namespace ||
        namespace === organization.publicNamespace),
  );
}

/** One object that sends the credential. */
export type CredentialUse = {
  kind: CredentialUseKind;
  name: string;
  label: string;
  referenceStatus?: CredentialReferenceStatus;
  rotatable?: boolean;
};

export type CredentialReferenceStatus =
  | 'resolved'
  | 'connected'
  | 'applied'
  | 'secretMissing'
  | 'keyMissing'
  | 'unknown';

/** One Secret and key of one namespace, with every object that sends it. */
export type CredentialRow = {
  id: string;
  installation: string;
  namespace: string;
  secret: string;
  key: string;
  uses: CredentialUse[];
  /** The Owner filter's key: the namespace, or the platform's key. */
  owner: string;
  /** The owner as the list names it. */
  ownerLabel: string;
  /**
   * The organization whose admins replace it, with `public` for its public
   * namespace. Absent for platform references.
   */
  organization?: OrganizationNamespace & { public?: boolean };
  /** Its organization is Pending erase or Erasing: nothing is changed. */
  changesOff: boolean;
  status: CredentialReferenceStatus;
};

/** What the rows are built from, as the Customize screen reads it. */
export type CredentialSources = {
  models: readonly ModelRow[];
  policies: readonly NetworkPolicyRow[];
  connectors?: readonly CredentialConnectorRow[];
  organizationsOf: (installation: string) => OrganizationListing | undefined;
  platformNamespaceOf: (installation: string) => string | undefined;
  /** An organization Pending erase or Erasing, by installation and namespace. */
  changesOffOf: (installation: string, namespace: string) => boolean;
  platformLabel: string;
};

const rowId = (
  installation: string,
  namespace: string,
  secret: string,
  key: string,
) => `${installation}/${namespace}/${secret}/${key}`;

/** Indexes Secret key references by installation, namespace, Secret and key. */
export function credentialRowsOf(sources: CredentialSources): CredentialRow[] {
  const rows = new Map<string, CredentialRow>();
  const rowFor = (
    installation: string,
    namespace: string,
    secret: string,
    key: string,
    place: Pick<
      CredentialRow,
      'owner' | 'ownerLabel' | 'organization' | 'changesOff'
    >,
  ) => {
    const id = rowId(installation, namespace, secret, key);
    let row = rows.get(id);
    if (!row) {
      row = {
        id,
        installation,
        namespace,
        secret,
        key,
        uses: [],
        status: 'unknown',
        ...place,
      };
      rows.set(id, row);
    }
    return row;
  };

  for (const model of sources.models) {
    const { installation, namespace, apiKeySecret, apiKeySecretKey } = model;
    if (!apiKeySecret || !apiKeySecretKey) {
      continue;
    }
    const platform = sources.platformNamespaceOf(installation);
    const organization =
      namespace === platform
        ? undefined
        : credentialOrganizationOf(
            sources.organizationsOf(installation),
            namespace,
          );
    if (namespace !== platform && !organization) {
      continue;
    }
    const isPublic = organization?.publicNamespace === namespace;
    const owner = organization ? namespace : PLATFORM_OWNER_KEY;
    const organizationName = organization?.displayName || organization?.name;
    const ownerLabel = organizationName
      ? organizationOwnerLabel(organizationName, isPublic)
      : sources.platformLabel;
    const row = rowFor(installation, namespace, apiKeySecret, apiKeySecretKey, {
      owner,
      ownerLabel,
      ...(organization && {
        organization: {
          namespace,
          organization: organization.name,
          ...(organization.displayName && {
            displayName: organization.displayName,
          }),
          ...(isPublic && { public: true }),
        },
      }),
      changesOff: organization
        ? sources.changesOffOf(installation, namespace)
        : false,
    });
    row.uses.push({
      kind: 'model',
      name: model.name,
      label: model.displayName || model.name,
      referenceStatus: modelCredentialReferenceStatus(model),
    });
  }

  for (const policy of sources.policies) {
    const { source } = policy;
    if (
      source.kind !== 'platform' &&
      !credentialOrganizationOf(
        sources.organizationsOf(policy.installation),
        source.namespace,
      )
    ) {
      continue;
    }
    for (const pair of credentialPairsOf(policy)) {
      const row = rowFor(
        policy.installation,
        source.namespace,
        pair.secret,
        pair.key,
        {
          owner: source.owner,
          ownerLabel: organizationOwnerLabel(
            source.ownerName,
            source.kind === 'public',
          ),
          ...(source.organization && { organization: source.organization }),
          changesOff: Boolean(source.changesOff),
        },
      );
      row.uses.push({
        kind: 'egressPolicy',
        name: policy.name,
        label: policy.name,
      });
    }
  }

  for (const connector of sources.connectors ?? []) {
    const { installation, namespace } = connector;
    const organization = credentialOrganizationOf(
      sources.organizationsOf(installation),
      namespace,
    );
    if (!organization) {
      continue;
    }
    const isPublic = namespace === organization.publicNamespace;
    for (const reference of connector.credentialReferences ?? []) {
      const row = rowFor(
        installation,
        namespace,
        reference.secret,
        reference.key,
        {
          owner: namespace,
          ownerLabel: organizationOwnerLabel(
            organization.displayName || organization.name,
            isPublic,
          ),
          organization: {
            namespace,
            organization: organization.name,
            ...(organization.displayName && {
              displayName: organization.displayName,
            }),
            ...(isPublic && { public: true }),
          },
          changesOff: sources.changesOffOf(installation, namespace),
        },
      );
      if (
        !row.uses.some(
          use => use.kind === 'connector' && use.name === connector.name,
        )
      ) {
        row.uses.push({
          kind: 'connector',
          name: connector.name,
          label: connector.name,
          referenceStatus:
            reference.status === 'unconfirmed' ? 'unknown' : reference.status,
          rotatable:
            reference.rotatable &&
            connector.permissions?.updateConnector === true,
        });
      }
    }
  }

  return [...rows.values()].map(row => ({
    ...row,
    status: statusOf(row.uses),
  }));
}

function modelCredentialReferenceStatus(
  model: ModelRow,
): CredentialReferenceStatus {
  const condition = model.resolvedRefs;
  if (model.isStale || !condition) {
    return 'unknown';
  }
  if (condition.status === 'True') {
    return 'resolved';
  }
  if (condition.status === 'False') {
    if (condition.reason === 'APIKeySecretNotFound') {
      return 'secretMissing';
    }
    if (condition.reason === 'APIKeySecretKeyNotFound') {
      return 'keyMissing';
    }
  }
  return 'unknown';
}

function statusOf(uses: readonly CredentialUse[]): CredentialReferenceStatus {
  const models = uses.filter(use => use.kind === 'model');
  if (models.some(use => use.referenceStatus === 'secretMissing')) {
    return 'secretMissing';
  }
  if (models.some(use => use.referenceStatus === 'keyMissing')) {
    return 'keyMissing';
  }
  if (!models.length) {
    if (uses.some(use => use.referenceStatus === 'connected')) {
      return 'connected';
    }
    if (uses.some(use => use.referenceStatus === 'applied')) {
      return 'applied';
    }
  }
  return models.length > 0 &&
    models.every(use => use.referenceStatus === 'resolved')
    ? 'resolved'
    : 'unknown';
}

/**
 * Whether an organization key's name does not say which kind uses it:
 * `tenant-credential-<name>` instead of `tenant-credential-<kind>-…`.
 * Nothing new may start using such a key, and the ones in use stop being
 * accepted in a coming release (giantswarm/giantswarm#40002).
 */
export function isOldStyleKeyName(secret: string): boolean {
  return (
    secret.startsWith('tenant-credential-') &&
    !/^tenant-credential-(model|modelconfig|egresspolicy|connector|remotemcpserver)-/.test(
      secret,
    )
  );
}

/** What the Credentials page says under an old-style key's name. */
export const OLD_STYLE_KEY_NOTE =
  "Old-style key: its name doesn't say what uses it. Nothing new can use it, and it will stop working in a coming release. Move what uses it to a new key.";

export const CREDENTIAL_STATUS_LABELS: Record<
  CredentialReferenceStatus,
  string
> = {
  resolved: 'Model references found',
  connected: 'Resolved by Muster',
  applied: 'Applied by Flux',
  secretMissing: 'Secret missing',
  keyMissing: 'Key missing',
  unknown: 'Unconfirmed',
};

/** Labels follow the Customize tabs. */
export const CREDENTIAL_USE_LABELS: Record<CredentialUseKind, string> = {
  model: 'Models',
  egressPolicy: 'Network policies',
  connector: 'Connectors',
};

/** The objects that send it, in a line: "claude-sonnet, claude-haiku". */
export function usesText(row: CredentialRow): string {
  return row.uses.map(use => use.label).join(', ');
}

export const CREDENTIALS_DEFAULT_SORT: SortDescriptor = {
  column: 'credential',
  direction: 'ascending',
};

const compareText = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

function compareDefault(a: CredentialRow, b: CredentialRow): number {
  return (
    compareText(a.secret, b.secret) ||
    compareText(a.key, b.key) ||
    compareText(a.ownerLabel, b.ownerLabel) ||
    compareText(a.installation, b.installation)
  );
}

/** The list's order: by the sorted column, then by Secret, key and owner. */
export function sortCredentialRows(
  rows: CredentialRow[],
  sort: SortDescriptor | undefined,
): CredentialRow[] {
  const column = String(sort?.column ?? CREDENTIALS_DEFAULT_SORT.column);
  const sign = sort?.direction === 'descending' ? -1 : 1;
  const compareColumn = (a: CredentialRow, b: CredentialRow) => {
    switch (column) {
      case 'owner':
        return compareText(a.ownerLabel, b.ownerLabel);
      case 'installation':
        return compareText(a.installation, b.installation);
      case 'status':
        return compareText(
          CREDENTIAL_STATUS_LABELS[a.status],
          CREDENTIAL_STATUS_LABELS[b.status],
        );
      default:
        return compareDefault(a, b);
    }
  };
  return [...rows].sort(
    (a, b) => sign * compareColumn(a, b) || compareDefault(a, b),
  );
}

/** The rows the search keeps: by Secret, key, owner, environment or consumer. */
export function searchCredentialRows(
  rows: CredentialRow[],
  search: string,
): CredentialRow[] {
  const needle = search.trim().toLowerCase();
  if (!needle) {
    return rows;
  }
  return rows.filter(row =>
    [row.secret, row.key, row.ownerLabel, row.installation, usesText(row)].some(
      value => value.toLowerCase().includes(needle),
    ),
  );
}
