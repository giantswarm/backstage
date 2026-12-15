import { useApi } from '@backstage/core-plugin-api';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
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
 * Who writes a connector's tool settings for the person, and what is known
 * of their right to change it.
 */
export type ConnectorWriter =
  /** Not known yet: whether connector-manager is used, or the place. */
  | { kind: 'pending' }
  /**
   * muster (`core_mcpserver_set_approval`), in its own namespace: where
   * connector-manager is not used, and for a Platform server, which
   * connector-manager does not know. Nothing is known of the person's
   * right: a refused save says why.
   */
  | { kind: 'muster' }
  /**
   * connector-manager, at the connector's place. `updateConnector` is
   * `get_connector`'s hint: undefined while it is read, when it could not be,
   * and when connector-manager does not know it.
   */
  | {
      kind: 'connector-manager';
      place: ConnectorPlace;
      updateConnector: boolean | undefined;
      /** `get_connector` is still being asked. */
      permissionPending: boolean;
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

/**
 * Who writes `server`'s tool settings on `installation` for the person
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
  const description = useQuery({
    ...toolArgumentsQuery(musterApi, GET_CONNECTOR_TOOL, installation),
    enabled: on,
  });
  let used: boolean | undefined;
  if (description.isSuccess) {
    used = takesArgument(description.data.inputSchema, 'organization');
  } else if (description.isError) {
    // No connector-manager there, or one muster cannot describe.
    used = false;
  }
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
    if (!sent || !server) {
      return 'muster';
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
        permissionPending,
      };
    }
    if (kind === 'unplaced') {
      return { kind, namespace };
    }
    return kind === 'muster' ? MUSTER_WRITER : PENDING_WRITER;
  }, [
    kind,
    name,
    organization,
    inPublic,
    updateConnector,
    permissionPending,
    namespace,
  ]);
}
