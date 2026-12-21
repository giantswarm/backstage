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
  type ConnectorPlace,
  type ConnectorWriteResult,
  connectorSpecOf,
  getManagedConnector,
  managedConnectorQueryKey,
  UPDATE_CONNECTOR_TOOL,
  writeManagedConnector,
} from '../../../lib/connectorManager';
import { connectorManagerUsed } from '../../../hooks/useConnectorWriter';
import { toolArgumentsQuery } from './useToolTakesArgument';

/**
 * Updates the spec of the connector at `place` through connector-manager's
 * `update_connector`, as the person: the fields `spec` holds replace theirs,
 * others stay. Sent with the `etag` of a read made right before, so a change
 * made since is refused, and as a dry run first, which the API server checks
 * as the person without writing. A refusal rejects with connector-manager's
 * own text.
 */
export async function updateManagedConnector(
  queryClient: QueryClient,
  musterApi: MusterApi,
  place: ConnectorPlace,
  spec: Record<string, unknown>,
  installation: string | undefined,
): Promise<ConnectorWriteResult> {
  const read = await queryClient.fetchQuery({
    queryKey: managedConnectorQueryKey(installation, place),
    queryFn: () => getManagedConnector(musterApi, place, installation),
    staleTime: 0,
  });
  const args = { spec, ...(read.etag && { etag: read.etag }) };
  await writeManagedConnector(
    musterApi,
    UPDATE_CONNECTOR_TOOL,
    place,
    { ...args, dryRun: true },
    installation,
  );
  const result = await writeManagedConnector(
    musterApi,
    UPDATE_CONNECTOR_TOOL,
    place,
    args,
    installation,
  );
  await queryClient.invalidateQueries({
    queryKey: managedConnectorQueryKey(installation, place),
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
 * Writes an edit of a registered connector of muster's own namespace, in
 * muster's flat argument shape. Where connector-manager writes the
 * installation's connectors, through its `update_connector` (the spec of
 * `args`, by the connector's name: one of the platform's Public
 * connectors); else through muster's split write tools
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
): Promise<unknown> {
  if (await connectorManagerUsed(queryClient, musterApi, installation)) {
    return updateManagedConnector(
      queryClient,
      musterApi,
      { name: String(args.name) },
      connectorSpecOf(args),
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

/** {@link writeConnectorEdit} against `installation`, for a save callback. */
export function useConnectorEditWrite(
  installation: string | undefined,
): (args: Record<string, unknown>) => Promise<unknown> {
  const musterApi = useApi(musterApiRef);
  const queryClient = useQueryClient();
  return useCallback(
    (args: Record<string, unknown>) =>
      writeConnectorEdit(queryClient, musterApi, args, installation),
    [queryClient, musterApi, installation],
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
