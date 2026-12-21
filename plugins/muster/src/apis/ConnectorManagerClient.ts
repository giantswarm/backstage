import {
  callManagerTool,
  type ManagerErrors,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';
import { CONNECTOR_MANAGER_SERVER } from '@giantswarm/backstage-plugin-gs-common';
import type {
  Connector,
  ConnectorListing,
  ConnectorOwner,
  ConnectorRef,
  ConnectorWriteMode,
  ConnectorWriteResult,
} from '../lib/connectorManager';
import type { MCPServerApproval } from '@giantswarm/backstage-plugin-muster-react';

/** connector-manager's tools, by the name it gives them. */
export type ConnectorManagerTool =
  | 'list_connectors'
  | 'get_connector'
  | 'create_connector'
  | 'update_connector'
  | 'set_connector_approval'
  | 'suspend_connector'
  | 'restart_connector'
  | 'delete_connector';

/** A connector-manager tool as muster serves it: `x_connector-manager_<tool>`. */
export function connectorManagerToolName(tool: ConnectorManagerTool): string {
  return `x_${CONNECTOR_MANAGER_SERVER}_${tool}`;
}

/**
 * connector-manager's refusals keep muster's error, whose message is
 * connector-manager's own `<code>: <text>` (`isPreconditionFailed`,
 * `isConnectorManagerForbidden`).
 */
const CONNECTOR_MANAGER_ERRORS: ManagerErrors = {
  classify: error =>
    error instanceof Error ? error : new Error(String(error)),
  notJSON: message => new Error(message),
};

/** How a write lands, and whether it is a dry run. */
export type ConnectorWriteOptions = {
  mode?: ConnectorWriteMode;
  dryRun?: boolean;
};

/**
 * connector-manager on one installation, through its muster as the
 * signed-in person: a method per tool, named as the tool. Reads are plain
 * calls; every write declares URL elicitation, so muster's approval of it
 * is put to the person in the consent dialog and the call is sent again
 * with their answer (MCP 2025-11-25, URL mode elicitation).
 */
export class ConnectorManagerClient {
  constructor(
    private readonly musterApi: MusterApi,
    readonly installation: string | undefined,
  ) {}

  private call<T>(
    tool: ConnectorManagerTool,
    args: Record<string, unknown>,
    write: boolean,
  ): Promise<T> {
    return callManagerTool<T>(
      this.musterApi,
      this.installation as string,
      connectorManagerToolName(tool),
      args,
      CONNECTOR_MANAGER_ERRORS,
      write ? { urlElicitation: true } : undefined,
    );
  }

  /** The connectors of `owner`, with what the person may do there. */
  listConnectors(owner: ConnectorOwner): Promise<ConnectorListing> {
    return this.call('list_connectors', { ...owner }, false);
  }

  getConnector(ref: ConnectorRef): Promise<Connector> {
    return this.call('get_connector', { ...ref }, false);
  }

  createConnector(
    ref: ConnectorRef,
    args: {
      spec: Record<string, unknown>;
      preset?: string;
      approval?: MCPServerApproval;
    } & ConnectorWriteOptions,
  ): Promise<ConnectorWriteResult> {
    return this.call('create_connector', { ...ref, ...args }, true);
  }

  /** The fields `spec` holds replace the connector's; `etag` is the version edited. */
  updateConnector(
    ref: ConnectorRef,
    args: {
      spec: Record<string, unknown>;
      etag?: string;
    } & ConnectorWriteOptions,
  ): Promise<ConnectorWriteResult> {
    return this.call('update_connector', { ...ref, ...args }, true);
  }

  setConnectorApproval(
    ref: ConnectorRef,
    args: Record<string, unknown> & ConnectorWriteOptions,
  ): Promise<ConnectorWriteResult> {
    return this.call('set_connector_approval', { ...ref, ...args }, true);
  }
}
