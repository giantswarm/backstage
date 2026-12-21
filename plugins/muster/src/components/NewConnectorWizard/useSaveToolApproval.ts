import { useApi } from '@backstage/core-plugin-api';
import { useQueryClient } from '@tanstack/react-query';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import {
  musterApiRef,
  type MCPServerApproval,
  musterServerListQueryKey,
  sameStoredApproval,
} from '@giantswarm/backstage-plugin-muster-react';
import { TOOL_APPROVAL_SAVED } from '../../lib/connectorToolEvents';
import {
  type ConnectorLocation,
  getConnectorManagerConnector,
  isPreconditionFailed,
  connectorManagerConnectorQueryKey,
  SET_CONNECTOR_APPROVAL_TOOL,
} from '../../lib/connectorManager';
/** muster's tool that writes a connector's approval settings. */
export const SET_APPROVAL_TOOL = 'core_mcpserver_set_approval';

export type ToolApprovalSave = {
  /** The connector's MCPServer name. */
  name: string;
  installation: string | undefined;
  /**
   * Who writes them: muster, for a connector of its own namespace, or
   * connector-manager at the connector's location. Never the other one when it
   * refuses.
   */
  writer:
    | { kind: 'muster'; takesExpectedGeneration: boolean }
    | {
        kind: 'connector-manager';
        location: ConnectorLocation;
        versionArgument: 'etag' | 'ifMatch' | undefined;
        /** The connector's namespace, which `get_connector` must answer. */
        namespace: string;
      };
  /** Explicit: a rule and every tool's own setting. */
  approval: Required<MCPServerApproval>;
  /**
   * The stored settings the draft was built on. Both writers replace
   * `spec.approval` whole, so the save reads the settings again right before
   * it and writes nothing when they changed since
   * ({@link ToolApprovalConflictError}).
   */
  base: MCPServerApproval | undefined;
};

/**
 * connector-manager answered for another connector than the one the step
 * shows (one older than 0.3.0 ignores the location and reads muster's
 * namespace): nothing was written.
 */
export class ToolApprovalOtherConnectorError extends Error {
  constructor(expected: string, answered: string) {
    super(
      `connector-manager read the connector ${answered}, not ${expected}, so nothing was saved. Reload the page and try again.`,
    );
    this.name = 'ToolApprovalOtherConnectorError';
  }
}

/**
 * muster's fresh list does not have the connector: its current settings
 * could not be checked, so nothing was written.
 */
export class ToolApprovalNotListedError extends Error {
  constructor(name: string) {
    super(
      `muster does not list the connector ${name} now, so its current settings could not be checked.`,
    );
    this.name = 'ToolApprovalNotListedError';
  }
}

/** muster's refusal of a write whose `expectedGeneration` is stale. */
const STALE_GENERATION =
  /^conflict: MCP server '[^']*' changed since it was read/;

/**
 * Someone changed the connector's settings since the draft was built: nothing
 * was saved. The fresh settings are in the server list's cache by then, so the
 * page shows them, with the person's own changes on top.
 */
export class ToolApprovalConflictError extends Error {
  constructor() {
    super(
      'Someone changed this connector since you opened its settings, so yours were not saved over theirs. The settings below are the current ones, with your own changes on top: check them and press Done again.',
    );
    this.name = 'ToolApprovalConflictError';
  }
}

/**
 * Saves a connector's tool approval as the person, so the connector-admin
 * check is Kubernetes RBAC on that write: through connector-manager's
 * `set_connector_approval` at the connector's location where it is used, else
 * through muster's `core_mcpserver_set_approval`. Always explicit settings,
 * never a `preset`: the wizard expanded the preset already and the person
 * saw each setting before saving.
 *
 * Both replace the settings whole. The save re-reads them (connector-manager's
 * `get_connector`; muster's `core_mcpserver_list`, the step's own query)
 * immediately before writing and refuses to overwrite a change made since
 * the draft was built; where the writer takes a precondition, the write
 * carries what that read returned (the `etag`, the generation), so the
 * writer also refuses a change made between the read and the write. A muster
 * without `expectedGeneration` leaves that moment open. A connector that
 * muster's fresh list does not have is not written
 * ({@link ToolApprovalNotListedError}).
 */
export function useSaveToolApproval() {
  const musterApi = useApi(musterApiRef);
  const queryClient = useQueryClient();
  return useTrackedMutation({
    mutationFn: async ({
      name,
      installation,
      writer,
      approval,
      base,
    }: ToolApprovalSave) => {
      if (writer.kind === 'connector-manager') {
        const read = await queryClient.fetchQuery({
          queryKey: connectorManagerConnectorQueryKey(
            installation,
            writer.location,
          ),
          queryFn: () =>
            getConnectorManagerConnector(
              musterApi,
              writer.location,
              installation,
            ),
          staleTime: 0,
        });
        // Written only to the connector the step shows: the etag and the
        // settings compared are that one's.
        if (read.namespace !== writer.namespace || read.name !== name) {
          throw new ToolApprovalOtherConnectorError(
            `${writer.namespace}/${name}`,
            `${read.namespace ?? '?'}/${read.name ?? '?'}`,
          );
        }
        if (!sameStoredApproval(read.spec?.approval, base)) {
          // The step shows the settings muster lists: read them again too.
          await queryClient.invalidateQueries({
            queryKey: musterServerListQueryKey(installation),
          });
          throw new ToolApprovalConflictError();
        }
        try {
          return await musterApi.callTool(
            SET_CONNECTOR_APPROVAL_TOOL,
            {
              ...writer.location,
              approval,
              ...(writer.versionArgument &&
                read.etag && { [writer.versionArgument]: read.etag }),
            },
            installation,
            { urlElicitation: true },
          );
        } catch (error) {
          if (isPreconditionFailed(error)) {
            await Promise.all([
              queryClient.invalidateQueries({
                queryKey: connectorManagerConnectorQueryKey(
                  installation,
                  writer.location,
                ),
              }),
              queryClient.invalidateQueries({
                queryKey: musterServerListQueryKey(installation),
              }),
            ]);
            throw new ToolApprovalConflictError();
          }
          throw error;
        }
      }
      const fresh = await queryClient.fetchQuery({
        queryKey: musterServerListQueryKey(installation),
        queryFn: () => musterApi.listServers(installation),
        staleTime: 0,
      });
      // muster's own connector: by its key, never an organization's of the
      // same name.
      const server = fresh.mcpServers?.find(
        entry => (entry.key ?? entry.name) === name,
      );
      if (!server) {
        throw new ToolApprovalNotListedError(name);
      }
      if (!sameStoredApproval(server.approval, base)) {
        throw new ToolApprovalConflictError();
      }
      const generation = server.generation;
      try {
        return await musterApi.callTool(
          SET_APPROVAL_TOOL,
          {
            name,
            approval,
            ...(writer.takesExpectedGeneration &&
              typeof generation === 'number' && {
                expectedGeneration: generation,
              }),
          },
          installation,
        );
      } catch (error) {
        if (error instanceof Error && STALE_GENERATION.test(error.message)) {
          await queryClient.invalidateQueries({
            queryKey: musterServerListQueryKey(installation),
          });
          throw new ToolApprovalConflictError();
        }
        throw error;
      }
    },
    event: () => TOOL_APPROVAL_SAVED,
    // The connector, its tools and their reported approval change.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['muster'] }),
  });
}
