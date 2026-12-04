import { useMemo, useState } from 'react';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- The connector page and its menu are muster's.
import {
  type ConnectorPageMenuItem,
  useConnectorPageMenuItems,
  useConnectorPageTarget,
} from '@giantswarm/backstage-plugin-muster';

import { useOrganizationConnectors } from '../../hooks/useOrganization';
import { useOrganizationAccess } from '../../hooks/useOrganizationAccess';
import { useOrganizationCredentialRequest } from '../../hooks/useOrganizationCredentialRequest';
import type {
  OrganizationConnector,
  OrganizationNamespace,
} from '../../lib/organizations';
import {
  OrganizationDirectoryProvider,
  useOrganizationDirectory,
} from '../OrganizationDirectoryProvider';
import { QueryClientProvider } from '../QueryClientProvider';
import {
  ReplaceCredentialDialog,
  type ReplaceCredentialTarget,
} from '../ReplaceCredentialDialog';

/** A credential Secret and key a connector reads, with the headers that send it. */
export type ConnectorCredentialPair = {
  secret: string;
  key: string;
  headers: string[];
};

/**
 * A connector's credential Secrets and keys, once each, with the headers
 * that send each: several headers may read the same pair.
 */
export function credentialPairsOf(
  connector: OrganizationConnector,
): ConnectorCredentialPair[] {
  const pairs = new Map<string, ConnectorCredentialPair>();
  for (const credential of connector.credentials) {
    const id = `${credential.secret}/${credential.key}`;
    const pair = pairs.get(id) ?? {
      secret: credential.secret,
      key: credential.key,
      headers: [],
    };
    pair.headers.push(credential.header);
    pairs.set(id, pair);
  }
  return [...pairs.values()];
}

/**
 * The menu items that replace a connector's credentials: one per Secret and
 * key, since a rotation writes that Secret only, for every object that reads
 * it; the connector is not sent. None for a connector the platform curates,
 * one without a credential, or a person who may not replace the
 * organization namespace's Secrets (`useOrganizationAccess`).
 */
export function replaceCredentialItems(
  connector: OrganizationConnector | undefined,
  mayReplace: boolean,
  open: (target: ReplaceCredentialTarget) => void,
  /** What the page calls the connector; its name without one. */
  displayName: string = connector?.name ?? '',
): ConnectorPageMenuItem[] {
  if (!connector || connector.curated || !mayReplace) {
    return [];
  }
  const pairs = credentialPairsOf(connector);
  return pairs.map(pair => {
    const headers = pair.headers.join(', ');
    const what =
      pairs.length === 1 ? displayName : `${displayName} (${headers})`;
    return {
      id: `replace-credential:${pair.secret}/${pair.key}`,
      label: pairs.length === 1 ? 'Replace credential…' : `Replace ${headers}…`,
      onAction: () =>
        open({
          label: what,
          request: { kind: 'credential', secret: pair.secret, key: pair.key },
        }),
    };
  });
}

function CredentialMenu({
  installation,
  organization,
  name,
  displayName,
}: {
  installation: string;
  organization: OrganizationNamespace;
  /** The connector's RemoteMCPServer name in the organization namespace. */
  name: string;
  displayName?: string;
}) {
  const connectors = useOrganizationConnectors(
    installation,
    organization.organization,
  );
  const access = useOrganizationAccess(installation, organization.namespace);
  const request = useOrganizationCredentialRequest(installation, organization);
  const [replacing, setReplacing] = useState<ReplaceCredentialTarget>();
  const connector = connectors.data?.find(listed => listed.name === name);
  const items = useMemo(
    () =>
      replaceCredentialItems(
        connector,
        access.credentials,
        setReplacing,
        displayName,
      ),
    [connector, access.credentials, displayName],
  );
  useConnectorPageMenuItems(items);
  return (
    <ReplaceCredentialDialog
      target={replacing}
      onClose={() => {
        setReplacing(undefined);
        request.reset();
      }}
      request={request}
    />
  );
}

/** The organization the connector's namespace is, once it is known. */
function OrganizationCredentialMenu({
  installation,
  namespace,
  name,
  displayName,
}: {
  installation: string;
  namespace: string;
  name: string;
  displayName?: string;
}) {
  const { directory } = useOrganizationDirectory();
  const organization = directory.get(namespace);
  // A namespace that is no organization (a public one, another) has no
  // credential an organization's admins replace here.
  return organization ? (
    <CredentialMenu
      installation={installation}
      organization={organization}
      name={name}
      displayName={displayName}
    />
  ) : null;
}

/**
 * Replace credential in the "More actions" menu of an organization
 * connector's page, for a person who may replace the organization's Secrets,
 * with the dialog it opens: the credential form then takes the new value.
 * Renders nothing outside an organization connector's page.
 */
export function ConnectorCredentialMenu() {
  const target = useConnectorPageTarget();
  const connector = target?.organizationConnector;
  if (!target || !connector) {
    return null;
  }
  return (
    <QueryClientProvider>
      <OrganizationDirectoryProvider>
        <OrganizationCredentialMenu
          installation={target.installation}
          namespace={connector.namespace}
          name={connector.name}
          displayName={target.displayName}
        />
      </OrganizationDirectoryProvider>
    </QueryClientProvider>
  );
}
