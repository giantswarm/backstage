import { useState } from 'react';
import {
  Alert,
  Button,
  Cell,
  CellText,
  type ColumnConfig,
  Flex,
  Table,
  Text,
} from '@backstage/ui';
import { PageSection, tableRowId } from '@giantswarm/backstage-plugin-ui-react';

import { useAgentManagerEgressPolicies } from '../../hooks/useAgentManagerEgressPolicies';
import { useOrganizationAccess } from '../../hooks/useOrganizationAccess';
import { useOrganizationCredentialRequest } from '../../hooks/useOrganizationCredentialRequest';
import type { AgentManagerEgressPolicy } from '../../lib/agentManager';
import type { OrganizationNamespace } from '../../lib/organizations';
import {
  ReplaceCredentialDialog,
  type ReplaceCredentialTarget,
} from '../ReplaceCredentialDialog';

type TabProps = {
  installation: string;
  organization: OrganizationNamespace;
};

/**
 * A tab that writes: with `changesDisabledBy` (the id of the line that says
 * why, on Pending erase and while Erasing) its rows stay listed and every
 * change is off.
 */
type WritingTabProps = TabProps & { changesDisabledBy?: string };

/** A read's state before its rows: reading, or why it could not be read. */
function ReadState({
  isLoading,
  failure,
  noun,
}: {
  isLoading: boolean;
  failure?: { message: string };
  noun: string;
}) {
  if (isLoading) {
    return <Text color="secondary">Reading the {noun}…</Text>;
  }
  if (failure) {
    return (
      <Alert
        status="warning"
        title={`Could not read the ${noun}`}
        description={failure.message}
      />
    );
  }
  return null;
}

type EgressRow = AgentManagerEgressPolicy & { id: string };

/**
 * An egress policy's credential Secrets and keys, once each, with the
 * headers and origins that send each: several destinations may read the same
 * pair. A destination that names no Secret and key (none, or an
 * agent-manager older than giantswarm/agent-manager#371) gives none.
 */
function egressCredentialPairsOf(
  policy: AgentManagerEgressPolicy,
): { secret: string; key: string; headers: string[]; origins: string[] }[] {
  const pairs = new Map<
    string,
    { secret: string; key: string; headers: string[]; origins: string[] }
  >();
  for (const destination of policy.destinations) {
    const { credentialSecret: secret, credentialKey: key } = destination;
    if (!secret || !key) {
      continue;
    }
    const id = `${secret}/${key}`;
    const pair = pairs.get(id) ?? { secret, key, headers: [], origins: [] };
    if (
      destination.credentialHeader &&
      !pair.headers.includes(destination.credentialHeader)
    ) {
      pair.headers.push(destination.credentialHeader);
    }
    pair.origins.push(destination.origin);
    pairs.set(id, pair);
  }
  return [...pairs.values()];
}

/**
 * What tells a policy's pairs apart: their headers, as on the Connectors
 * tab, or their origins when two pairs have the same headers.
 */
function egressPairNames(
  pairs: ReturnType<typeof egressCredentialPairsOf>,
): string[] {
  const byHeaders = pairs.map(pair => pair.headers.join(', '));
  return byHeaders.every(
    (name, index) => name && byHeaders.indexOf(name) === index,
  )
    ? byHeaders
    : pairs.map(pair => pair.origins.join(', '));
}

/** An organization's egress policies: the origins its agents may reach. */
export function EgressTab({
  installation,
  organization,
  changesDisabledBy,
}: WritingTabProps) {
  const policies = useAgentManagerEgressPolicies(
    installation,
    organization.namespace,
  );
  const request = useOrganizationCredentialRequest(installation, organization);
  const access = useOrganizationAccess(installation, organization.namespace);
  const [replacing, setReplacing] = useState<ReplaceCredentialTarget>();
  if (policies.isLoading || access.isLoading || policies.failure) {
    return (
      <ReadState
        isLoading={policies.isLoading || access.isLoading}
        failure={policies.failure}
        noun="egress policies"
      />
    );
  }
  // One Replace per Secret and key: a rotation writes that Secret only, for
  // every object that reads it; the policy and its destinations are not
  // sent. `managedBy` (app.kubernetes.io/managed-by, Helm for one) does not
  // say the platform owns the policy: agent-manager refuses a copy the
  // platform curates, and the dialog says why.
  const replaceable = (row: AgentManagerEgressPolicy) =>
    access.credentials ? egressCredentialPairsOf(row) : [];
  const columns: ColumnConfig<EgressRow>[] = [
    {
      id: 'name',
      label: 'Name',
      isRowHeader: true,
      defaultWidth: '1fr',
      cell: row => <CellText title={row.name} />,
    },
    {
      id: 'origins',
      label: 'Origins',
      defaultWidth: '3fr',
      cell: row => (
        <CellText
          title={row.destinations
            .map(destination =>
              destination.credentialHeader
                ? `${destination.origin} (adds ${destination.credentialHeader})`
                : destination.origin,
            )
            .join(', ')}
        />
      ),
    },
  ];
  // Without a credential to replace, the tab stays as it was: no empty
  // column.
  if (policies.egressPolicies.some(row => replaceable(row).length > 0)) {
    columns.push({
      id: 'replace',
      label: '',
      defaultWidth: '1fr',
      // The button's whole label, on a phone too.
      minWidth: 160,
      cell: row => {
        const pairs = replaceable(row);
        const names = egressPairNames(pairs);
        return (
          <Cell>
            <Flex gap="1" style={{ flexWrap: 'wrap' }}>
              {pairs.map((pair, index) => {
                const what =
                  pairs.length === 1
                    ? row.name
                    : `${row.name} (${names[index]})`;
                return (
                  <Button
                    key={`${pair.secret}/${pair.key}`}
                    variant="tertiary"
                    size="small"
                    aria-label={`Replace the credential of ${what}`}
                    isDisabled={changesDisabledBy !== undefined}
                    aria-describedby={changesDisabledBy}
                    onPress={() =>
                      setReplacing({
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
          </Cell>
        );
      },
    });
  }
  return (
    <PageSection
      title="Egress"
      description="The origins the organization's agents may reach besides their own, and the credential header the egress gateway adds."
    >
      {policies.egressPolicies.length === 0 ? (
        <Text color="secondary">The organization has no egress policy.</Text>
      ) : (
        <Table<EgressRow>
          columnConfig={columns}
          data={policies.egressPolicies.map(policy => ({
            ...policy,
            id: tableRowId('egress-policy', policy.name),
          }))}
          pagination={{ type: 'none' }}
        />
      )}
      <ReplaceCredentialDialog
        // Closed when the changes turn off: its confirm would write.
        target={changesDisabledBy === undefined ? replacing : undefined}
        onClose={() => {
          setReplacing(undefined);
          request.reset();
        }}
        request={request}
      />
    </PageSection>
  );
}
