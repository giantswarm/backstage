import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  Alert,
  Button,
  Cell,
  CellText,
  type ColumnConfig,
  Flex,
  Link,
  Table,
  Text,
} from '@backstage/ui';
import {
  DisabledAction,
  PageSection,
  tableRowId,
  usePhoneLayout,
} from '@giantswarm/backstage-plugin-ui-react';

import { useAgentManagerInfo } from '../../hooks/useAgentManager';
import { useAgentManagerModelConfigs } from '../../hooks/useAgentManagerModelConfigs';
import { usePublicNamespaceAccess } from '../../hooks/useOrganizationAccess';
import {
  useOrganizationAgents,
  type OrganizationAgentsRead,
} from '../../hooks/useOrganizationAgents';
import { moveModeOf, type OrganizationAgent } from '../../lib/agentMoves';
import type { OrganizationNamespace } from '../../lib/organizations';
import {
  newPublicAgentState,
  type PublicOwner,
} from '../../lib/publicNamespaces';
import { agentDetailRouteRef, newAgentRouteRef } from '../../routes';
import { PublicBadge } from '../PublicBadge';
import { MoveAgentDialog, type AgentMoveTarget } from './MoveAgentDialog';

type AgentRow = OrganizationAgent & { id: string };

/** Where an agent is on its way, if it is: its release going or not rendered yet. */
function stateOf(agent: OrganizationAgent): string | undefined {
  if (agent.deleting) {
    return 'Being removed';
  }
  return agent.exists === false ? 'Not running yet' : undefined;
}

/** A list's state before its rows: reading, or why it could not be read. */
function ListState({
  read,
  noun,
}: {
  read: OrganizationAgentsRead;
  noun: string;
}) {
  if (read.isLoading) {
    return <Text color="secondary">Reading the {noun}…</Text>;
  }
  if (read.failure) {
    return (
      <Alert
        status="warning"
        title={`Could not read the ${noun}`}
        description={read.failure.message}
      />
    );
  }
  return null;
}

/**
 * The agents of one of the organization's namespaces: each by its name,
 * linked to its page, with the Public badge in the public namespace, and the
 * move to the other namespace where the person may make it.
 */
function AgentList({
  installation,
  agents,
  owner,
  moveLabel,
  canMove,
  onMove,
  changesDisabledBy,
}: {
  installation: string;
  agents: OrganizationAgent[];
  /** The organization, for the Public badge of a public namespace's agents. */
  owner?: PublicOwner;
  /** The move's button, e.g. "Move to public". */
  moveLabel: string;
  /** Whether the person may move `agent`, and how it would go. */
  canMove: (agent: OrganizationAgent) => boolean;
  onMove: (agent: OrganizationAgent) => void;
  changesDisabledBy?: string;
}) {
  const agentLink = useRouteRef(agentDetailRouteRef);
  // At phone width the name and the move take the row: the description is
  // on the agent's page.
  const isPhone = usePhoneLayout();
  const columns: ColumnConfig<AgentRow>[] = [
    {
      id: 'name',
      label: 'Name',
      isRowHeader: true,
      defaultWidth: '3fr',
      cell: row => {
        const href = agentLink?.({
          installation,
          namespace: row.namespace,
          name: row.name,
        });
        const title = row.displayName || row.name;
        if (!owner) {
          return (
            <CellText
              title={title}
              description={
                (isPhone ? stateOf(row) : undefined) ??
                (row.displayName ? row.name : undefined)
              }
              href={href}
            />
          );
        }
        // A public agent's name keeps its badge beside it: the cell holds
        // the badge's own button, so it is no link as a whole.
        return (
          <Cell>
            <Flex align="center" gap="2" style={{ flexWrap: 'wrap' }}>
              {href ? <Link href={href}>{title}</Link> : <Text>{title}</Text>}
              <PublicBadge owner={owner} />
            </Flex>
          </Cell>
        );
      },
    },
    ...(isPhone
      ? []
      : [
          {
            id: 'description',
            label: 'Description',
            defaultWidth: '3fr',
            cell: (row: AgentRow) => (
              <CellText
                title={row.description || '—'}
                description={stateOf(row)}
              />
            ),
          } satisfies ColumnConfig<AgentRow>,
        ]),
    {
      id: 'move',
      label: '',
      defaultWidth: '2fr',
      // The button's whole label, on a phone too.
      minWidth: 190,
      cell: row => (
        <Cell>
          {!row.deleting && canMove(row) ? (
            <Button
              variant="tertiary"
              size="small"
              aria-label={`${moveLabel}: ${row.displayName || row.name}`}
              isDisabled={changesDisabledBy !== undefined}
              aria-describedby={changesDisabledBy}
              onPress={() => onMove(row)}
            >
              {moveLabel}
            </Button>
          ) : null}
        </Cell>
      ),
    },
  ];
  return (
    <Table<AgentRow>
      columnConfig={columns}
      data={agents.map(agent => ({
        ...agent,
        id: tableRowId('agent', agent.name),
      }))}
      pagination={{ type: 'none' }}
    />
  );
}

/**
 * An organization's agents: those of its organization namespace, for its
 * members, and, apart from them and with the Public badge, those of its
 * public namespace, which every person on the installation finds and runs.
 * The public list, its New public agent and the moves between the two show
 * where the person's access reviews in the public namespace allow them:
 * today the organization's admins. A move asks first, with agent-manager's
 * dry run (`MoveAgentDialog`).
 */
export function AgentsTab({
  installation,
  organization,
  publicNamespace,
  owner,
  changesDisabledBy,
}: {
  installation: string;
  organization: OrganizationNamespace;
  /** The organization's public namespace, from `list_organizations`. */
  publicNamespace?: string;
  /** The organization as the Public badge names it. */
  owner: PublicOwner;
  changesDisabledBy?: string;
}) {
  const navigate = useNavigate();
  const newAgentLink = useRouteRef(newAgentRouteRef);
  const access = usePublicNamespaceAccess(
    installation,
    organization.namespace,
    publicNamespace,
  );
  const { info } = useAgentManagerInfo(installation);
  const offersCommit = info?.capabilities?.commit === true;
  const showsPublic = Boolean(publicNamespace) && access.createAgents;
  const own = useOrganizationAgents(
    installation,
    organization.organization,
    false,
  );
  const shared = useOrganizationAgents(
    installation,
    organization.organization,
    true,
    showsPublic,
  );
  // Public agents run on the public namespace's own model.
  const publicModels = useAgentManagerModelConfigs(
    installation,
    showsPublic ? (publicNamespace ?? '') : '',
  );
  const [moving, setMoving] = useState<AgentMoveTarget>();
  const label = owner.displayName || organization.organization;

  // A move goes the way the agent's other writes go: by pull request for
  // one applied from git, where agent-manager opens them.
  const moveMode = (agent: OrganizationAgent) => {
    const mode = moveModeOf(agent.managed);
    return mode === 'commit' && !offersCommit ? undefined : mode;
  };
  const startMove = (agent: OrganizationAgent, to: 'public' | 'private') => {
    const mode = moveMode(agent);
    setMoving({
      organization: organization.organization,
      name: agent.name,
      to,
      ...(mode === 'commit' ? { mode } : {}),
      label: agent.displayName || agent.name,
    });
  };
  const off = changesDisabledBy !== undefined;

  let newPublicAgent;
  if (showsPublic && newAgentLink && publicNamespace) {
    // An empty public namespace has no model to run an agent on yet. A read
    // that failed says nothing either way: the form reads the models again.
    const noModel =
      !publicModels.isLoading &&
      !publicModels.failure &&
      publicModels.modelConfigs.length === 0;
    const create = (describedBy?: string) => (
      <Button
        variant="secondary"
        isDisabled={off || noModel || publicModels.isLoading}
        aria-describedby={describedBy}
        onPress={() =>
          navigate(newAgentLink(), {
            state: newPublicAgentState({
              installation,
              organization: organization.organization,
              namespace: publicNamespace,
            }),
          })
        }
      >
        New public agent
      </Button>
    );
    newPublicAgent =
      !off && noModel ? (
        <DisabledAction reason="Add a public model on the Models tab first: public agents run on it.">
          {create}
        </DisabledAction>
      ) : (
        create(changesDisabledBy)
      );
  }

  const ownAgents = own.agents ?? [];
  const sharedAgents = shared.agents ?? [];

  return (
    <Flex direction="column" gap="5">
      <PageSection
        title="Organization agents"
        description={`The agents of ${label}, for its members.`}
      >
        {own.isLoading || own.failure ? (
          <ListState read={own} noun="organization's agents" />
        ) : (
          <>
            {ownAgents.length === 0 ? (
              <Text color="secondary">The organization has no agent yet.</Text>
            ) : (
              <AgentList
                installation={installation}
                agents={ownAgents}
                moveLabel="Move to public"
                canMove={agent =>
                  showsPublic &&
                  access.moveToPublic &&
                  moveMode(agent) !== undefined
                }
                onMove={agent => startMove(agent, 'public')}
                changesDisabledBy={changesDisabledBy}
              />
            )}
          </>
        )}
      </PageSection>
      {showsPublic && (
        <PageSection
          title="Public agents"
          description={`${label} shares these agents with everyone on ${installation}. Each person runs them as themselves, and they may use ${label}'s credentials.`}
          action={newPublicAgent}
        >
          {shared.isLoading || shared.failure ? (
            <ListState read={shared} noun="public agents" />
          ) : (
            <>
              {sharedAgents.length === 0 ? (
                <Text color="secondary">
                  {label} shares no agent yet. Create one with New public agent,
                  or move one of the organization’s agents here.
                </Text>
              ) : (
                <AgentList
                  installation={installation}
                  agents={sharedAgents}
                  owner={owner}
                  moveLabel={`Move to ${label}`}
                  canMove={agent =>
                    access.moveToPrivate && moveMode(agent) !== undefined
                  }
                  onMove={agent => startMove(agent, 'private')}
                  changesDisabledBy={changesDisabledBy}
                />
              )}
            </>
          )}
        </PageSection>
      )}
      <MoveAgentDialog
        installation={installation}
        organizationLabel={label}
        // Closed when the changes turn off: its confirm would write.
        target={off ? undefined : moving}
        onClose={() => setMoving(undefined)}
      />
    </Flex>
  );
}
