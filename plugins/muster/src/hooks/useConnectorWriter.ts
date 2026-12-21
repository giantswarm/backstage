import { useApi } from '@backstage/core-plugin-api';
import { useMemo } from 'react';
import { type QueryClient, useQueries, useQuery } from '@tanstack/react-query';
import {
  isMusterAuthError,
  isOrganizationServer,
  type MCPServer,
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  type ConnectorLocation,
  connectorListPermissions,
  connectorLocationOf,
  getConnectorManagerConnector,
  GET_CONNECTOR_TOOL,
  isPlatformServer,
  LIST_ORGANIZATIONS_TOOL,
  type ConnectorManagerConnector,
  connectorManagerConnectorQueryKey,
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
  /** Not known yet: whether connector-manager is used, or the location. */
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
  | { kind: 'platform-server' }
  /**
   * connector-manager, at the connector's location. `updateConnector` and
   * `deleteConnector` are `get_connector`'s hints: undefined while it is
   * read, when it could not be, and when connector-manager does not know.
   */
  | {
      kind: 'connector-manager';
      location: ConnectorLocation;
      updateConnector: boolean | undefined;
      deleteConnector: boolean | undefined;
      /** `get_connector` is still being asked. */
      connectorReadPending: boolean;
      /**
       * The Flux Kustomization (`namespace/name`) that applies it from git:
       * its writes go in mode `commit`. Undefined while `get_connector` is
       * read.
       */
      kustomization: string | undefined;
      /**
       * The version `get_connector` last answered: an edit sends the one it
       * started from, so a change made since is refused.
       */
      etag: string | undefined;
    }
  /**
   * connector-manager is used, but no organization the person's
   * `list_organizations` names has the connector's namespace, or the list
   * could not be read: the location is not known, so nothing is sent to either
   * writer.
   */
  | { kind: 'location-unknown'; namespace: string };

/** muster writes the settings. */
export const MUSTER_WRITER: ConnectorWriter = { kind: 'muster' };

/** A Platform server where connector-manager writes: nothing writes it. */
export const PLATFORM_SERVER_WRITER: ConnectorWriter = {
  kind: 'platform-server',
};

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
function takesLocationArguments(inputSchema: unknown): boolean {
  return takesArgument(
    inputSchema as Parameters<typeof takesArgument>[0],
    'organization',
  );
}

/**
 * Whether connector-manager writes the connectors of `installation`
 * ({@link useConnectorManagerWrites}), asked from a write: a read that fails
 * means no connector-manager there, but a refused sign-in is thrown.
 */
export async function connectorManagerWrites(
  queryClient: QueryClient,
  musterApi: MusterApi,
  installation: string | undefined,
): Promise<boolean> {
  try {
    const detail = await queryClient.fetchQuery(
      toolArgumentsQuery(musterApi, GET_CONNECTOR_TOOL, installation),
    );
    return takesLocationArguments(detail?.inputSchema);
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
export function useConnectorManagerWrites(
  installation: string | undefined,
  { enabled = true }: { enabled?: boolean } = {},
): boolean | undefined {
  const musterApi = useApi(musterApiRef);
  const description = useQuery({
    ...toolArgumentsQuery(musterApi, GET_CONNECTOR_TOOL, installation),
    enabled: enabled && Boolean(installation),
  });
  if (description.isSuccess) {
    return takesLocationArguments(description.data?.inputSchema);
  }
  // No connector-manager there, or one muster cannot describe.
  return description.isError ? false : undefined;
}

/** `list_organizations` as the location of a connector needs it. */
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

/** A location a connector can be created at, as the wizard offers it. */
export type ConnectorLocationOption = {
  id: string;
  label: string;
  /**
   * The organization (`public` for its public namespace); undefined for the
   * platform's Public connectors.
   */
  location: { organization: string; public?: true } | undefined;
};

/** The platform's Public connectors, every installation's first location. */
export const PLATFORM_LOCATION_OPTION: ConnectorLocationOption = {
  id: 'platform',
  label: 'Platform public (everyone)',
  location: undefined,
};

/**
 * The locations the person may create a connector at on `installation`: the
 * platform's Public connectors, then each organization's own and public
 * namespace, without those where `list_connectors` answers that the person
 * may not create (`permissions.createConnectors` false; not known keeps
 * it: the create is checked as them).
 */
export function useConnectorLocationOptions(
  installation: string | undefined,
  enabled: boolean,
): { options: ConnectorLocationOption[]; isError: boolean } {
  const musterApi = useApi(musterApiRef);
  const organizations = useQuery({
    ...organizationsQuery(musterApi, installation),
    enabled,
  });
  const candidates: ConnectorLocationOption[] = (
    organizations.data ?? []
  ).flatMap(organization => [
    ...(organization.namespace
      ? [
          {
            id: `organization/${organization.name}`,
            label: `${organization.name} (members only)`,
            location: { organization: organization.name },
          },
        ]
      : []),
    ...(organization.publicNamespace
      ? [
          {
            id: `public/${organization.name}`,
            label: `${organization.name} public (everyone)`,
            location: {
              organization: organization.name,
              public: true as const,
            },
          },
        ]
      : []),
  ]);
  const rights = useQueries({
    queries: candidates.map(candidate => ({
      queryKey: [
        'muster',
        'connector-manager',
        'list-permissions',
        installation,
        candidate.id,
      ],
      queryFn: () =>
        connectorListPermissions(musterApi, candidate.location!, installation),
      enabled,
      staleTime: 60_000,
      retry: false,
    })),
  });
  const options = [
    PLATFORM_LOCATION_OPTION,
    ...candidates.filter(
      (_, index) => rights[index]?.data?.createConnectors !== false,
    ),
  ];
  return { options, isError: organizations.isError };
}

/**
 * Who writes `server` on `installation` for the person
 * ({@link ConnectorWriter}). connector-manager is used where muster serves a
 * `get_connector` that takes `organization`; a Platform server is never
 * sent to it. An organization's connector is located through agent-manager's
 * `list_organizations`, read only for one.
 */
export function useConnectorWriter(
  server: MCPServer | undefined,
  installation: string | undefined,
  { enabled = true }: { enabled?: boolean } = {},
): ConnectorWriter {
  const musterApi = useApi(musterApiRef);
  const on = enabled && Boolean(server && installation);
  const used = useConnectorManagerWrites(installation, { enabled: on });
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
  const location =
    sent && server
      ? connectorLocationOf(server, organizations.data)
      : undefined;
  const connector = useQuery<ConnectorManagerConnector>({
    queryKey: connectorManagerConnectorQueryKey(installation, location),
    queryFn: () =>
      getConnectorManagerConnector(musterApi, location!, installation),
    enabled: Boolean(location),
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
      return 'platform-server';
    }
    if (!location) {
      return organizations.isPending ? 'pending' : 'location-unknown';
    }
    return 'connector-manager';
  })();
  const namespace = server?.getNamespace() ?? '';
  const name = location?.name;
  const organization = location?.organization;
  const inPublic = location?.public;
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
  const kustomization = connector.data?.kustomization || undefined;
  const etag = connector.data?.etag || undefined;
  const connectorReadPending = connector.isPending;
  // One object while nothing in it changed: pages keep callbacks on it.
  return useMemo((): ConnectorWriter => {
    if (kind === 'connector-manager' && name !== undefined) {
      return {
        kind,
        location: {
          name,
          ...(organization !== undefined && { organization }),
          ...(inPublic && { public: true }),
        },
        updateConnector,
        deleteConnector,
        connectorReadPending,
        kustomization,
        etag,
      };
    }
    if (kind === 'location-unknown') {
      return { kind, namespace };
    }
    if (kind === 'platform-server') {
      return PLATFORM_SERVER_WRITER;
    }
    return kind === 'muster' ? MUSTER_WRITER : PENDING_WRITER;
  }, [
    kind,
    name,
    organization,
    inPublic,
    updateConnector,
    deleteConnector,
    connectorReadPending,
    kustomization,
    etag,
    namespace,
  ]);
}
