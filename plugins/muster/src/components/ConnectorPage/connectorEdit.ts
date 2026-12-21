import {
  isOrganizationServer,
  type ServerPageRow,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  type ConnectorWriter,
  MUSTER_WRITER,
} from '../../hooks/useConnectorWriter';
import { isGitOpsManaged } from '../../lib/gitops';
import { wizardEditBlocker } from '../../lib/mcpServerDefinition';
/**
 * Why Edit (or the tool settings) is unavailable, by cause; the page's menu
 * offers what fits each. `location-unknown`: the tool settings of an
 * organization's connector whose organization is not known.
 */
export type ConnectorEditBlock = {
  cause:
    | 'gitops'
    | 'instances'
    | 'organization'
    | 'session'
    | 'wizard'
    | 'location-unknown'
    | 'platform-server';
  reason: string;
};

/**
 * Why a Platform server (`agent-platform.giantswarm.io/tool-group`) is not
 * changed here where connector-manager writes connectors: connector-manager
 * does not write it, its settings come from the agent-platform chart's values.
 */
export const PLATFORM_SERVER_EDIT_BLOCK: ConnectorEditBlock = {
  cause: 'platform-server',
  reason:
    "The Agent Platform installs this connector, so its settings come from the platform's configuration and can't be changed here.",
};

export const GITOPS_EDIT_REASON =
  'It is managed by GitOps, so change it in Git; a portal edit would be reverted. “Edit in Git…” in the menu shows where.';

export const GITOPS_FAMILY_EDIT_REASON =
  'It is managed by GitOps, so its instances are changed in Git, not here.';

export const INSTANCES_EDIT_REASON =
  'Each instance is configured on its own (see Instances).';

/**
 * Why an organization's connector is not edited here: muster's
 * `core_mcpserver_update` and `core_mcpserver_delete` change the connectors of
 * muster's own namespace only.
 */
export const ORGANIZATION_EDIT_REASON =
  "It belongs to its organization's namespace, where it is changed; Muster changes only its own connectors.";

/**
 * Why Edit and the tool settings are disabled when connector-manager's
 * review as the person (`get_connector`'s `permissions.updateConnector`)
 * says they may not update the connector. Who can: whoever may update
 * MCPServers in its namespace; the portal knows no names, so it names the
 * right to ask for.
 */
export function noEditRightsReason(namespace: string): string {
  return `You don't have rights to change this connector: that needs the right to update MCP servers in the namespace ${namespace}. Ask someone who has it.`;
}

/**
 * Why Remove is disabled when connector-manager's review as the person
 * (`permissions.deleteConnector`) says they may not delete the connector.
 */
export function noDeleteRightsReason(namespace: string): string {
  return `You don't have rights to remove this connector: that needs the right to delete MCP servers in the namespace ${namespace}. Ask someone who has it.`;
}

/** A save refused because the person may not update the connector. */
export function noEditRightsMessage(namespace: string): string {
  return `You don't have rights to change this connector, so nothing was saved: that needs the right to update MCP servers in the namespace ${namespace}. Ask someone who has it.`;
}

/**
 * Why an organization's connector's tool settings cannot be changed where
 * connector-manager writes them, but the organization of its namespace is
 * not among the person's organizations agent-manager lists (or the list
 * could not be read): connector-manager finds it only by its organization.
 */
export function unknownLocationReason(namespace: string): string {
  return `The portal can't find the organization of the namespace ${namespace} among your organizations, so it can't change this connector's tool settings.`;
}

export const SESSION_EDIT_REASON =
  'Editing needs your Muster session, which is not connected.';

/** Why the connector page's menu is empty while its writer is asked. */
export const ACTIONS_PENDING_REASON =
  'Checking which actions you can take on this connector…';

/** Why the connector page's menu is empty: its every action is a live write. */
export const SESSION_ACTIONS_REASON =
  'Reconnecting, turning off or removing needs your Muster session, which is not connected.';

/**
 * Why the connector page's Edit (and its tool settings) cannot open the
 * connector wizard for `row`, or undefined when it can. Mirrors what the
 * wizard's edit gate (NewMcpServerEditGate) accepts: one registered server
 * the wizard can represent, not applied from Git, that `writer` writes, plus
 * the live muster session the save runs through. Where connector-manager
 * writes, a Platform server is not written at all, and an organization's
 * connector is written at its location, or not at all while that location
 * is not known. Muster itself (`core`) has no Edit at all.
 */
export function connectorEditBlock(
  row: ServerPageRow,
  authenticated: boolean,
  writer: ConnectorWriter = MUSTER_WRITER,
): ConnectorEditBlock | undefined {
  if (row.kind === 'family') {
    return row.servers.some(isGitOpsManaged)
      ? { cause: 'gitops', reason: GITOPS_FAMILY_EDIT_REASON }
      : { cause: 'instances', reason: INSTANCES_EDIT_REASON };
  }
  if (row.kind !== 'server') {
    return undefined;
  }
  if (isGitOpsManaged(row.server)) {
    return { cause: 'gitops', reason: GITOPS_EDIT_REASON };
  }
  if (writer.kind === 'platform-server') {
    return PLATFORM_SERVER_EDIT_BLOCK;
  }
  if (writer.kind === 'location-unknown') {
    return {
      cause: 'location-unknown',
      reason: unknownLocationReason(writer.namespace),
    };
  }
  if (isOrganizationServer(row.server) && writer.kind !== 'connector-manager') {
    return { cause: 'organization', reason: ORGANIZATION_EDIT_REASON };
  }
  if (!authenticated) {
    return { cause: 'session', reason: SESSION_EDIT_REASON };
  }
  const blocker = wizardEditBlocker(row.server);
  return blocker ? { cause: 'wizard', reason: blocker } : undefined;
}
