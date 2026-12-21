import { useApi } from '@backstage/core-plugin-api';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import {
  musterApiRef,
  MUSTER_NAMESPACE,
  type MusterApi,
  isMusterAuthError,
  defaultPresetFor,
  musterServerListQueryKey,
} from '@giantswarm/backstage-plugin-muster-react';
import { MCP_SERVER_UPDATED } from '../../lib/connectorToolEvents';
import {
  takesArgument,
  withoutClientSecretRef,
  type ClientCredentials,
  type McpServerAuthMode,
  type McpServerDefinition,
} from '../../lib/mcpServerDefinition';
import {
  governanceModeOf,
  musterServerInfoQueryKey,
} from '../../lib/governanceMode';
import {
  CONNECTOR_UPDATE_TOOL,
  editTakesArgument,
} from '../../lib/connectorWrites';
import {
  connectToolSchema,
  toolArgumentsQuery,
  updateThroughConnectorManager,
  writeConnectorEdit,
} from '../shared/hooks';
import {
  connectorSpecOf,
  CREATE_CONNECTOR_TOOL,
  type ConnectorLocation,
  writeThroughConnectorManager,
} from '../../lib/connectorManager';
import { connectorManagerWrites } from '../../hooks/useConnectorWriter';

/**
 * Client credentials handed to exactly one write. React Query keeps a
 * mutation's variables after it settles (and shows them in its devtools), so
 * the values do not travel as plain variables: the write takes them out of
 * this holder, which is empty from then on. A private field, so neither
 * `JSON.stringify` nor an error serializer finds them on the variables.
 */
export class OneTimeClientCredentials {
  #value: ClientCredentials | undefined;

  constructor(value: ClientCredentials) {
    this.#value = value;
  }

  /** The credentials, once; `undefined` on every later call. */
  take(): ClientCredentials | undefined {
    const value = this.#value;
    this.#value = undefined;
    return value;
  }
}

export type McpServerRegistration = {
  definition: McpServerDefinition;
  installation: string | undefined;
  authMode: McpServerAuthMode;
  /**
   * Where connector-manager writes it: the organization, and `public` for its
   * public namespace; none for the platform's Public connectors.
   */
  location?: Omit<ConnectorLocation, 'name'>;
  /**
   * The version an update starts from (`get_connector`'s, or the last
   * save's), where connector-manager writes it.
   */
  etag?: string;
  /** The wizard run already registered the server: update it in place. */
  isEdit: boolean;
  /**
   * The run started from the server's Edit, so an update is an edit of a
   * registered server rather than a correction inside its registration.
   */
  startedFromEdit: boolean;
  /**
   * A client's ID and secret for muster to store in a Secret bound to the
   * server (`clientCredentials` of create and update). Sent to the write
   * only — never to validate — and then with the definition's own
   * `clientCredentialsSecretRef` left out, since muster sets that itself.
   */
  clientCredentials?: OneTimeClientCredentials;
};

/**
 * The installation's governance mode, for the preset a create carries: muster
 * stores only the preset's rule then (no tools are listed yet); the Test &
 * Tools step writes each tool's setting once it lists them. A mode that
 * cannot be read gives Recommended, never Allow all.
 */
async function installationGovernanceMode(
  queryClient: QueryClient,
  musterApi: MusterApi,
  installation: string | undefined,
) {
  const list = await queryClient
    .fetchQuery({
      queryKey: musterServerListQueryKey(installation),
      queryFn: () => musterApi.listServers(installation),
      staleTime: 30_000,
      retry: false,
    })
    .catch(() => undefined);
  const fromList = governanceModeOf(list);
  if (fromList) {
    return fromList;
  }
  return governanceModeOf(
    await queryClient
      .fetchQuery({
        queryKey: musterServerInfoQueryKey(installation),
        queryFn: () => musterApi.getServerInfo(installation),
        staleTime: 10 * 60_000,
        retry: false,
      })
      .catch(() => undefined),
  );
}

/**
 * The wizard's write. Where connector-manager writes the installation's
 * connectors, through it as the person at the selected location:
 * `create_connector` with the spec and the preset the governance mode
 * pre-selects, or `update_connector` of the fields the wizard owns with the
 * `etag` of the version the run started from. muster's approval of the write
 * is asked in the consent dialog. It takes no display name, tags or client
 * secret: the wizard does not offer them there. Resolves to what was written,
 * with the namespace connector-manager wrote it in and its new `etag`.
 * Elsewhere through muster's own core tools over the per-user MCP
 * session — the same live write path the raw-JSON dialog and the CLI use.
 * Validate runs as a dry-run first, so the definition is checked by the
 * authority that will apply it; then create, or an edit when this wizard run
 * registered the server already (never a delete-and-recreate), through
 * muster's split writes: the connection through `core_mcpserver_connect`, the
 * rest through `core_mcpserver_update` (`writeConnectorEdit`; one update on
 * an older muster). A create is
 * reported as `Muster.mcpServerAdded`, an update in a run started from the
 * server's Edit as `Muster.mcpServerUpdated`; an update later in an Add run is
 * part of the registration, and reports nothing.
 *
 * The definition's `displayName` goes only to a tool whose input schema
 * declares it (muster v5.43.0 and later); an older muster refuses unknown
 * fields, so it gets the definition without it — the connector is then named
 * by its resource name, as before. Its `tags` likewise go only to a tool that
 * declares them. Each tool's schema is checked on its own. When a schema
 * cannot be read, nothing is written: dropping the name or the tags then
 * would lose them without a word. Resolves to the definition the write tool was
 * sent.
 */
export function useRegisterMcpServer() {
  const musterApi = useApi(musterApiRef);
  const queryClient = useQueryClient();

  return useTrackedMutation({
    mutationFn: async ({
      definition: composed,
      installation,
      isEdit,
      location,
      etag,
      clientCredentials: handedOver,
    }: McpServerRegistration): Promise<
      McpServerDefinition & { namespace?: string; etag?: string }
    > => {
      // Taken at once, so the values live only in this call's scope.
      const clientCredentials = handedOver?.take();
      if (await connectorManagerWrites(queryClient, musterApi, installation)) {
        if (clientCredentials) {
          throw new Error(
            "Connectors on this installation don't store a client typed in here. Nothing was saved; choose Existing Secret to name a Secret that holds the client instead.",
          );
        }
        const connectorLocation = {
          ...location,
          name: String(composed.name),
        };
        const spec = connectorSpecOf(composed);
        const result = isEdit
          ? await updateThroughConnectorManager(
              queryClient,
              musterApi,
              connectorLocation,
              spec,
              etag,
              installation,
            )
          : await writeThroughConnectorManager(
              musterApi,
              CREATE_CONNECTOR_TOOL,
              connectorLocation,
              {
                spec,
                preset: defaultPresetFor(
                  await installationGovernanceMode(
                    queryClient,
                    musterApi,
                    installation,
                  ),
                ),
              },
              installation,
            );
        const written = result.connector;
        return {
          ...spec,
          name: connectorLocation.name,
          // Any namespace but muster's own is part of the connector's key.
          ...(written?.namespace &&
            written.namespace !== MUSTER_NAMESPACE && {
              namespace: written.namespace,
            }),
          ...(written?.etag && { etag: written.etag }),
        } as McpServerDefinition & { namespace?: string; etag?: string };
      }
      if (location?.organization) {
        throw new Error(
          "This installation doesn't run Connector Manager, so connectors can't be added to an organization.",
        );
      }
      const tool = isEdit ? CONNECTOR_UPDATE_TOOL : 'core_mcpserver_create';
      const definition = clientCredentials
        ? withoutClientSecretRef(composed)
        : composed;
      const { displayName, tags } = definition;
      // `retry`: asked once more after a failure, for a read every create
      // needs now (the preset) that a transient fault should not stop.
      const schemaOf = (name: string, asking: string, retry = 0) =>
        queryClient
          .fetchQuery({
            ...toolArgumentsQuery(musterApi, name, installation),
            retry,
            retryDelay: 500,
          })
          .then(detail => detail.inputSchema)
          .catch(error => {
            if (isMusterAuthError(error)) {
              throw error;
            }
            throw new Error(
              `Muster could not be asked whether it ${asking} (${
                (error as Error)?.message ?? error
              }). Nothing was saved; try again.`,
            );
          });
      // A create carries the preset the governance mode pre-selects, where
      // muster takes one (it requires one once it has tool approval).
      const preset =
        tool === 'core_mcpserver_create'
          ? defaultPresetFor(
              await installationGovernanceMode(
                queryClient,
                musterApi,
                installation,
              ),
            )
          : undefined;
      const definitionFor = async (
        name: string,
      ): Promise<McpServerDefinition> => {
        const asksPreset = preset !== undefined && name === tool;
        if (displayName === undefined && tags === undefined && !asksPreset) {
          return definition;
        }
        let asking = 'takes a tool approval preset';
        if (displayName !== undefined) {
          asking = "keeps the connector's name";
        } else if (tags !== undefined) {
          asking = "keeps the connector's tags";
        }
        // Only the preset asks: every create reads the schema for it, where
        // none did before, so a transient fault is asked about once more.
        const onlyPreset =
          displayName === undefined && tags === undefined && asksPreset;
        const inputSchema = await schemaOf(name, asking, onlyPreset ? 1 : 0);
        const sent: McpServerDefinition & { preset?: string } = {
          ...definition,
        };
        if (!takesArgument(inputSchema, 'displayName')) {
          delete sent.displayName;
        }
        if (!takesArgument(inputSchema, 'tags')) {
          delete sent.tags;
        }
        if (asksPreset && takesArgument(inputSchema, 'preset')) {
          sent.preset = preset;
        }
        return sent;
      };
      // An older muster refuses the argument as unknown, after the person
      // typed a client: say what it cannot do instead (the sign-in step
      // hides the fields once it knows).
      const takesClient = async () => {
        if (!clientCredentials) {
          return;
        }
        const asking = 'can store a client';
        // An edit stores it through `core_mcpserver_connect`, or the one
        // update of a muster without it.
        const takes = isEdit
          ? editTakesArgument('clientCredentials', {
              update: await schemaOf(tool, asking),
              connect:
                (await connectToolSchema(
                  queryClient,
                  musterApi,
                  installation,
                )) ?? null,
            })
          : takesArgument(await schemaOf(tool, asking), 'clientCredentials');
        if (!takes) {
          throw new Error(
            'Muster on this installation cannot store a client yet. Nothing was saved; choose Existing Secret to name a Secret that holds the client instead.',
          );
        }
      };
      const [validated, sent] = await Promise.all([
        definitionFor('core_mcpserver_validate'),
        definitionFor(tool),
        takesClient(),
      ]);
      await musterApi.callTool(
        'core_mcpserver_validate',
        validated,
        installation,
      );
      const args = clientCredentials ? { ...sent, clientCredentials } : sent;
      if (isEdit) {
        await writeConnectorEdit(queryClient, musterApi, args, installation);
      } else {
        await musterApi.callTool(tool, args, installation);
      }
      // What was written, without the credentials or the preset (a create's
      // only): the caller keeps it as the base of later saves.
      const { preset: _preset, ...written } = sent as McpServerDefinition & {
        preset?: string;
      };
      return written;
    },
    event: (_data, { isEdit, startedFromEdit, authMode }) => {
      if (!isEdit) {
        return { name: 'Muster.mcpServerAdded', attributes: { authMode } };
      }
      return startedFromEdit ? MCP_SERVER_UPDATED : null;
    },
    // The CR exists now — refresh every muster read (server lists, tools) so
    // the verify step opens on live data.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['muster'] }),
  });
}
