import { useCallback } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  musterApiRef,
  type MusterApi,
  isMusterAuthError,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  CONNECTOR_CONNECT_TOOL,
  CONNECTOR_UPDATE_TOOL,
  connectorEditWrites,
  editTakesArgument,
  type WriteToolSchema,
} from '../../../lib/connectorWrites';
import {
  type ConnectorLocation,
  type ConnectorWriteResult,
  connectorSpecOf,
  connectorManagerConnectorQueryKey,
  UPDATE_CONNECTOR_TOOL,
  writeThroughConnectorManager,
} from '../../../lib/connectorManager';
import { toolArgumentsQuery } from './useToolTakesArgument';

/**
 * Updates the spec of the connector at `location` through connector-manager's
 * `update_connector`, as the person: the fields `spec` holds replace theirs,
 * others stay. `etag` is the version the person edited from: a change made
 * since is refused (`conflict`), never overwritten. A refusal rejects with
 * connector-manager's own text.
 */
export async function updateThroughConnectorManager(
  queryClient: QueryClient,
  musterApi: MusterApi,
  location: ConnectorLocation,
  spec: Record<string, unknown>,
  etag: string | undefined,
  installation: string | undefined,
): Promise<ConnectorWriteResult> {
  const result = await writeThroughConnectorManager(
    musterApi,
    UPDATE_CONNECTOR_TOOL,
    location,
    { spec, ...(etag && { etag }) },
    installation,
  );
  await queryClient.invalidateQueries({
    queryKey: connectorManagerConnectorQueryKey(installation, location),
  });
  return result;
}

/**
 * `core_mcpserver_connect`'s input schema, or undefined on a muster that has
 * no such tool (one write, `core_mcpserver_update`, takes everything there).
 * A read that fails for another reason reads the same way: the one update
 * then carries the connection fields, and a muster that has `connect` refuses
 * them before it writes anything, naming `connect`. A refused sign-in is
 * thrown, as everywhere.
 */
export async function connectToolSchema(
  queryClient: QueryClient,
  musterApi: MusterApi,
  installation: string | undefined,
): Promise<WriteToolSchema | undefined> {
  try {
    const detail = await queryClient.fetchQuery(
      toolArgumentsQuery(musterApi, CONNECTOR_CONNECT_TOOL, installation),
    );
    return detail.inputSchema ?? {};
  } catch (error) {
    if (isMusterAuthError(error)) {
      throw error;
    }
    return undefined;
  }
}

/**
 * The connector an edit goes to where connector-manager writes it: its
 * location and the version (`etag`) the person edited from.
 */
export type ConnectorManagerEdit = {
  location: ConnectorLocation;
  etag: string | undefined;
};

/**
 * Writes an edit of a registered connector, in muster's flat argument shape.
 * With `connectorManagerEdit`, through connector-manager's `update_connector` at its
 * location (the spec of `args`); else through muster's split write tools
 * ({@link connectorEditWrites}): the connection through
 * `core_mcpserver_connect`, the rest through `core_mcpserver_update`. When
 * muster's second write fails after the first went through, the error says
 * which part was saved, so the person does not take the whole edit for lost.
 * Resolves to the last call's result.
 */
export async function writeConnectorEdit(
  queryClient: QueryClient,
  musterApi: MusterApi,
  args: Record<string, unknown>,
  installation: string | undefined,
  connectorManagerEdit?: ConnectorManagerEdit,
): Promise<unknown> {
  if (connectorManagerEdit) {
    return updateThroughConnectorManager(
      queryClient,
      musterApi,
      connectorManagerEdit.location,
      connectorSpecOf(args),
      connectorManagerEdit.etag,
      installation,
    );
  }
  const writes = connectorEditWrites(
    args,
    await connectToolSchema(queryClient, musterApi, installation),
  );
  let result: unknown;
  for (const [index, write] of writes.entries()) {
    try {
      result = await musterApi.callTool(write.tool, write.args, installation);
    } catch (error) {
      if (index === 0 || isMusterAuthError(error)) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `The connection settings were saved, but the rest of the edit (${Object.keys(
          write.args,
        )
          .filter(key => key !== 'name')
          .join(', ')}) was not: ${message}`,
      );
    }
  }
  return result;
}

/**
 * {@link writeConnectorEdit} against `installation`, for a save callback;
 * with `connectorManagerEdit`, through connector-manager.
 */
export function useConnectorEditWrite(
  installation: string | undefined,
  connectorManagerEdit?: ConnectorManagerEdit,
): (args: Record<string, unknown>) => Promise<unknown> {
  const musterApi = useApi(musterApiRef);
  const queryClient = useQueryClient();
  return useCallback(
    (args: Record<string, unknown>) =>
      writeConnectorEdit(
        queryClient,
        musterApi,
        args,
        installation,
        connectorManagerEdit,
      ),
    [queryClient, musterApi, installation, connectorManagerEdit],
  );
}

/**
 * Whether an edit of a connector can carry `argument`: `core_mcpserver_connect`
 * takes it, or the one `core_mcpserver_update` of an older muster does.
 * Undefined until muster says.
 */
export function useEditArgumentSupport(
  installation: string | undefined,
  argument: string,
  { enabled = true }: { enabled?: boolean } = {},
): boolean | undefined {
  const musterApi = useApi(musterApiRef);
  const on = enabled && Boolean(installation);
  const update = useQuery({
    ...toolArgumentsQuery(musterApi, CONNECTOR_UPDATE_TOOL, installation),
    enabled: on,
  });
  const connect = useQuery({
    ...toolArgumentsQuery(musterApi, CONNECTOR_CONNECT_TOOL, installation),
    enabled: on,
  });
  let connectSchema: WriteToolSchema | null | undefined;
  if (connect.isSuccess) {
    connectSchema = connect.data.inputSchema ?? {};
  } else if (connect.isError) {
    connectSchema = null;
  }
  return editTakesArgument(argument, {
    update: update.isSuccess ? (update.data.inputSchema ?? {}) : undefined,
    connect: connectSchema,
  });
}
