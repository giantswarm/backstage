import type { PortalEvent } from '@giantswarm/backstage-plugin-analytics-react';
import {
  type MCPServerAuth,
  authModeOf,
} from '@giantswarm/backstage-plugin-muster-react';
import { WIZARD_AUTH_MODES } from './mcpServerDefinition';
import {
  CREATE_CONNECTOR_TOOL,
  DELETE_CONNECTOR_TOOL,
  RESTART_CONNECTOR_TOOL,
  SET_CONNECTOR_APPROVAL_TOOL,
  SUSPEND_CONNECTOR_TOOL,
  UPDATE_CONNECTOR_TOOL,
} from './connectorManager';
/** An edit of a registered connector, however it was made. */
export const MCP_SERVER_UPDATED: PortalEvent = {
  name: 'Muster.mcpServerUpdated',
  attributes: {},
};

/** A connector's tool approval settings were saved. */
export const TOOL_APPROVAL_SAVED: PortalEvent = {
  name: 'Muster.toolApprovalSaved',
  attributes: {},
};

const DELETED: PortalEvent = {
  name: 'Muster.mcpServerDeleted',
  attributes: {},
};

const ACTIVATED: PortalEvent = {
  name: 'Muster.mcpServerConnectionChanged',
  attributes: { change: 'activated' },
};

const DEACTIVATED: PortalEvent = {
  name: 'Muster.mcpServerConnectionChanged',
  attributes: { change: 'deactivated' },
};

const RECONNECTED: PortalEvent = {
  name: 'Muster.mcpServerConnectionChanged',
  attributes: { change: 'reconnected' },
};

const CONNECTOR_TOOL_EVENTS: Record<string, PortalEvent> = {
  core_mcpserver_update: MCP_SERVER_UPDATED,
  core_mcpserver_set_approval: TOOL_APPROVAL_SAVED,
  core_mcpserver_delete: DELETED,
  core_service_start: ACTIVATED,
  core_service_stop: DEACTIVATED,
  core_service_restart: RECONNECTED,
  [UPDATE_CONNECTOR_TOOL]: MCP_SERVER_UPDATED,
  [SET_CONNECTOR_APPROVAL_TOOL]: TOOL_APPROVAL_SAVED,
  [DELETE_CONNECTOR_TOOL]: DELETED,
  [RESTART_CONNECTOR_TOOL]: RECONNECTED,
};

/**
 * The event a call of one of the connector writes (muster's own, or
 * connector-manager's) reports, so a connector's lifecycle counts the same
 * from its page and from the tool's. Undefined for any other tool, for a
 * dry run, which changes nothing, and for mode `commit`, which opens a pull
 * request and changes the connector only once it merges. A registration
 * reports its auth mode, read from the definition the way the wizard's
 * answer maps to it; one whose auth the wizard does not offer (token
 * exchange) has no such answer, and counts as a plain tool run.
 */
export function connectorToolEvent(
  tool: string,
  args: Record<string, unknown>,
): PortalEvent | undefined {
  if (args.dryRun === true || args.mode === 'commit') {
    return undefined;
  }
  if (tool === SUSPEND_CONNECTOR_TOOL) {
    return args.suspended === false ? ACTIVATED : DEACTIVATED;
  }
  if (tool === 'core_mcpserver_create' || tool === CREATE_CONNECTOR_TOOL) {
    const spec =
      tool === CREATE_CONNECTOR_TOOL
        ? ((args.spec as Record<string, unknown> | undefined) ?? {})
        : args;
    const authMode =
      WIZARD_AUTH_MODES[authModeOf(spec.auth as MCPServerAuth | undefined)];
    return authMode
      ? { name: 'Muster.mcpServerAdded', attributes: { authMode } }
      : undefined;
  }
  return Object.hasOwn(CONNECTOR_TOOL_EVENTS, tool)
    ? CONNECTOR_TOOL_EVENTS[tool]
    : undefined;
}
