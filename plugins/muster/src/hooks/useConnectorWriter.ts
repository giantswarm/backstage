import { useApi } from '@backstage/core-plugin-api';
import { useMemo } from 'react';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import {
  isMusterAuthError,
  isOrganizationServer,
  type MCPServer,
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  type ConnectorPlace,
  connectorPlaceOf,
  getManagedConnector,
  GET_CONNECTOR_TOOL,
  isPlatformServer,
  LIST_ORGANIZATIONS_TOOL,
  type ManagedConnector,
  managedConnectorQueryKey,
  type OrganizationNamespaces,
  PLATFORM_PUBLIC_NAMESPACE,
} from '../lib/connectorManager';
import { takesArgument } from '../lib/mcpServerDefinition';
import { toolArgumentsQuery } from '../components/shared/hooks/useToolTakesArgument';

/**
 * Who writes a connector for the person, and what is known of their right
 * to change it.
 */
export type ConnectorWriter =
  /** Not known yet: whether connector-manager is used, or the place. */
  | { kind: 'pending' }
  /**
   * muster (`core_mcpserver_*`, `core_service_*`), in its own namespace:
   * where connector-manager is not used. Nothing is known of the person's
   * right: a refused write says why.
   */
  | { kind: 'muster' }
  /**
   * connector-manager is used, and the connector is a Platform server,
   * which it does not write: its settings come from the agent-platform
   * chart's values, and nothing writes it here.
   */
  | { kind: 'platform' }
  /**
   * connector-manager, at the connector's place. `updateConnector` and
   * `deleteConnector` are `get_connector`'s hints: undefined while it is
   * read, when it could not be, and when connector-manager does not know.
   */
  | {
      kind: 'connector-manager';
      place: ConnectorPlace;
      updateConnector: boolean | undefined;
      deleteConnector: boolean | undefined;
      /** `get_connector` is still being asked. */
      permissionPending: boolean;
      /**
       * The Flux Kustomization that applies it from git: its writes go in
       * mode `commit`. Undefined while `get_connector` is read.
       */
      managedInGit: string | undefined;
    }
  /**
   * connector-manager is used, but no organization the person's
   * `list_organizations` names has the connector's namespace, or the list
   * could not be read: the place is not known, so nothing is sent to either
   * writer.
   */
  | { kind: 'unplaced'; namespace: string };

/** muster writes the settings. */
export const MUSTER_WRITER: ConnectorWriter = { kind: 'muster' };

/** A Platform server where connector-manager writes: nothing writes it. */
export const PLATFORM_WRITER: ConnectorWriter = { kind: 'platform' };

/** Not known yet who writes the settings: nothing is saved meanwhile. */
export const PENDING_WRITER: ConnectorWriter = { kind: 'pending' };

/** The names and namespaces of `list_organizations`' organizations. */
function organizationNamespacesOf(result: unknown): OrganizationNamespaces[] {
  const answer = (typeof result === 'string' ? JSON.parse(result) : result) as
    { organizations?: unknown } | undefined;
  const listed = Array.isArray(answer?.organizations)
    ? answer.organizations
    : [];
  return listed.flatMap(entry => {
    const { name, namespace, publicNamespace } = (entry ?? {}) as Record<
      string,
      unknown
    >;
    return typeof name === 'string'
      ? [
          {
            name,
            ...(typeof namespace === 'string' && { namespace }),
            ...(typeof publicNamespace === 'string' && { publicNamespace }),
          },
        ]
      : [];
  });
}

/**
 * Whether connector-manager writes the connectors of an installation: muster
 * serves a `get_connector` whose input schema takes `organization`. Picked
 * per installation, never after a write was refused.
 */
function connectorManagerTakesPlace(inputSchema: unknown): boolean {
  return takesArgument(
    inputSchema as Parameters<typeof takesArgument>[0],
    'organization',
  );
}

/**
 * Whether connector-manager writes the connectors of `installation`
 * ({@link useConnectorManagerUsed}), asked from a write: a read that fails
 * means no connector-manager there, but a refused sign-in is thrown.
 */
export async function connectorManagerUsed(
  queryClient: QueryClient,
  musterApi: MusterApi,
  installation: string | undefined,
): Promise<boolean> {
  try {
    const detail = await queryClient.fetchQuery(
      toolArgumentsQuery(musterApi, GET_CONNECTOR_TOOL, installation),
    );
    return connectorManagerTakesPlace(detail?.inputSchema);
  } catch (error) {
    if (isMusterAuthError(error)) {
      throw error;
    }
    return false;
  }
}

/**
 * Whether connector-manager writes the connectors of `installation`:
 * undefined until muster says.
 */
export function useConnectorManagerUsed(
  installation: string | undefined,
  { enabled = true }: { enabled?: boolean } = {},
): boolean | undefined {
  const musterApi = useApi(musterApiRef);
  const description = useQuery({
    ...toolArgumentsQuery(musterApi, GET_CONNECTOR_TOOL, installation),
    enabled: enabled && Boolean(installation),
  });
  if (description.isSuccess) {
    return connectorManagerTakesPlace(description.data?.inputSchema);
  }
  // No connector-manager there, or one muster cannot describe.
  return description.isError ? false : undefined;
}

/** `list_organizations` as the place of a connector needs it. */
function organizationsQuery(
  musterApi: MusterApi,
  installation: string | undefined,
) {
  return {
    queryKey: ['muster', 'connector-manager', 'organizations', installation],
    queryFn: async () =>
      organizationNamespacesOf(
        await musterApi.callTool(LIST_ORGANIZATIONS_TOOL, {}, installation),
      ),
    staleTime: 5 * 60_000,
    retry: false,
  };
}

export function useConnectorOrganizations(
  installation: string | undefined,
  enabled: boolean,
) {
  const musterApi = useApi(musterApiRef);
  return useQuery({ ...organizationsQuery(musterApi, installation), enabled });
}

/**
 * Who writes `server` on `installation` for the person
 * ({@link ConnectorWriter}). connector-manager is used where muster serves a
 * `get_connector` that takes `organization`; a Platform server is never
 * sent to it. An organization's connector is placed through agent-manager's
 * `list_organizations`, read only for one.
 */
export function useConnectorWriter(
  server: MCPServer | undefined,
  installation: string | undefined,
  { enabled = true }: { enabled?: boolean } = {},
): ConnectorWriter {
  const musterApi = useApi(musterApiRef);
  const on = enabled && Boolean(server && installation);
  const used = useConnectorManagerUsed(installation, { enabled: on });
  const sent = Boolean(on && used && server && !isPlatformServer(server));
  const ofOrganization = Boolean(
    server &&
    isOrganizationServer(server) &&
    server.getNamespace() !== PLATFORM_PUBLIC_NAMESPACE,
  );
  const organizations = useQuery({
    ...organizationsQuery(musterApi, installation),
    enabled: sent && ofOrganization,
  });
  const place =
    sent && server ? connectorPlaceOf(server, organizations.data) : undefined;
  const connector = useQuery<ManagedConnector>({
    queryKey: managedConnectorQueryKey(installation, place),
    queryFn: () => getManagedConnector(musterApi, place!, installation),
    enabled: Boolean(place),
    retry: false,
  });

  const kind: ConnectorWriter['kind'] = (() => {
    if (!on || used === undefined) {
      return 'pending';
    }
    if (!used || !server) {
      return 'muster';
    }
    if (!sent) {
      return 'platform';
    }
    if (!place) {
      return organizations.isPending ? 'pending' : 'unplaced';
    }
    return 'connector-manager';
  })();
  const namespace = server?.getNamespace() ?? '';
  const name = place?.name;
  const organization = place?.organization;
  const inPublic = place?.public;
  // A failed read is not known, never a refusal, even after an earlier
  // answer.
  const granted = connector.isError
    ? undefined
    : connector.data?.permissions?.updateConnector;
  const updateConnector = typeof granted === 'boolean' ? granted : undefined;
  const deletable = connector.isError
    ? undefined
    : connector.data?.permissions?.deleteConnector;
  const deleteConnector =
    typeof deletable === 'boolean' ? deletable : undefined;
  const managedInGit = connector.data?.managedInGit || undefined;
  const permissionPending = connector.isPending;
  // One object while nothing in it changed: pages keep callbacks on it.
  return useMemo((): ConnectorWriter => {
    if (kind === 'connector-manager' && name !== undefined) {
      return {
        kind,
        place: {
          name,
          ...(organization !== undefined && { organization }),
          ...(inPublic && { public: true }),
        },
        updateConnector,
        deleteConnector,
        permissionPending,
        managedInGit,
      };
    }
    if (kind === 'unplaced') {
      return { kind, namespace };
    }
    if (kind === 'platform') {
      return PLATFORM_WRITER;
    }
    return kind === 'muster' ? MUSTER_WRITER : PENDING_WRITER;
  }, [
    kind,
    name,
    organization,
    inPublic,
    updateConnector,
    deleteConnector,
    permissionPending,
    managedInGit,
    namespace,
  ]);
}
