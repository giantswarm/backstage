import { useApi } from '@backstage/core-plugin-api';
import { useMemo } from 'react';
import { type QueryClient, useQueries, useQuery } from '@tanstack/react-query';
import {
  isMusterAuthError,
  isOrganizationServer,
  type MCPServer,
  musterApiRef,
  type MusterApi,
  PLATFORM_OWNER_LABEL,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  type OwnerChoice,
  type Visibility,
  visibilityOf,
  withDistinctLabels,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  type ConnectorOwner,
  type ConnectorRef,
  connectorRefOf,
  GET_CONNECTOR_TOOL,
  isPlatformServer,
  LIST_ORGANIZATIONS_TOOL,
  type Connector,
  connectorQueryKey,
  type OrganizationNamespaces,
  PLATFORM_PUBLIC_NAMESPACE,
} from '../lib/connectorManager';
import { takesArgument } from '../lib/mcpServerDefinition';
import { ConnectorManagerClient } from '../apis/ConnectorManagerClient';
import { toolArgumentsQuery } from '../components/shared/hooks/useToolTakesArgument';

/**
 * Who writes a connector for the person, and what is known of their right
 * to change it.
 */
export type ConnectorWriter =
  /** Not known yet: whether connector-manager is used, or the owner. */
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
   * connector-manager, at the connector's owner. `updateConnector` and
   * `deleteConnector` are `get_connector`'s hints: undefined while it is
   * read, when it could not be, and when connector-manager does not know.
   */
  | {
      kind: 'connector-manager';
      ref: ConnectorRef;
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
   * could not be read: the owner is not known, so nothing is sent to either
   * writer.
   */
  | { kind: 'owner-unknown'; namespace: string };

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
    const { name, displayName, namespace, publicNamespace } = (entry ??
      {}) as Record<string, unknown>;
    return typeof name === 'string'
      ? [
          {
            name,
            ...(typeof displayName === 'string' &&
              displayName && { displayName }),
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
function takesOwnerArguments(inputSchema: unknown): boolean {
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
    return takesOwnerArguments(detail?.inputSchema);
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
    return takesOwnerArguments(description.data?.inputSchema);
  }
  // No connector-manager there, or one muster cannot describe.
  return description.isError ? false : undefined;
}

/** `list_organizations` as a connector's owner needs it. */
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

/** The platform as an owner, which New agent and New model offer first too. */
export const PLATFORM_OWNER: OwnerChoice = {
  id: 'platform',
  label: PLATFORM_OWNER_LABEL,
  isOrganization: false,
};

/**
 * The owner and visibility `choice` stands for, as connector-manager's tools
 * take them: none for the platform; an organization, with `public` for its
 * public namespace.
 */
export function connectorOwnerArguments(
  choice: OwnerChoice,
  visibility: Visibility | undefined,
): ConnectorOwner {
  if (!choice.isOrganization || !choice.name) {
    return {};
  }
  return {
    organization: choice.name,
    ...(visibilityOf(choice, visibility) === 'public' && {
      public: true as const,
    }),
  };
}

/**
 * The owners the person may add a connector for on `installation`, as New
 * agent and New model offer theirs: the platform, then each organization by
 * its display name ({@link withDistinctLabels}), each with the namespaces
 * `list_connectors` does not answer `permissions.createConnectors` false for
 * (not known keeps it: the create is checked as the person). An owner left
 * with none is not offered.
 */
export function useConnectorOwnerChoices(
  installation: string | undefined,
  enabled: boolean,
): { choices: OwnerChoice[]; isError: boolean } {
  const musterApi = useApi(musterApiRef);
  const organizations = useQuery({
    ...organizationsQuery(musterApi, installation),
    enabled,
  });
  const owners: ConnectorOwner[] = [
    {},
    ...(organizations.data ?? []).flatMap(organization => [
      ...(organization.namespace ? [{ organization: organization.name }] : []),
      ...(organization.publicNamespace
        ? [{ organization: organization.name, public: true as const }]
        : []),
    ]),
  ];
  const rights = useQueries({
    queries: owners.map(owner => ({
      queryKey: [
        'muster',
        'connector-manager',
        'list-permissions',
        installation,
        owner.organization ?? null,
        owner.public ?? false,
      ],
      queryFn: async () =>
        (
          await new ConnectorManagerClient(
            musterApi,
            installation,
          ).listConnectors(owner)
        ).permissions,
      enabled,
      staleTime: 60_000,
      retry: false,
    })),
  });
  const mayCreate = (owner: ConnectorOwner) =>
    rights[owners.indexOf(owner)]?.data?.createConnectors !== false;
  const choices: OwnerChoice[] = [];
  if (mayCreate(owners[0])) {
    choices.push(PLATFORM_OWNER);
  }
  for (const organization of organizations.data ?? []) {
    const own = owners.find(
      owner => owner.organization === organization.name && !owner.public,
    );
    const shared = owners.find(
      owner => owner.organization === organization.name && owner.public,
    );
    const namespace =
      own && mayCreate(own) ? organization.namespace : undefined;
    const publicNamespace =
      shared && mayCreate(shared) ? organization.publicNamespace : undefined;
    if (namespace || publicNamespace) {
      choices.push({
        id: `organization/${organization.name}`,
        label: organization.displayName ?? organization.name,
        name: organization.name,
        isOrganization: true,
        ...(namespace && { namespace }),
        ...(publicNamespace && { publicNamespace }),
      });
    }
  }
  return {
    choices: withDistinctLabels(choices),
    isError: organizations.isError,
  };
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
  const ref =
    sent && server ? connectorRefOf(server, organizations.data) : undefined;
  const connector = useQuery<Connector>({
    queryKey: connectorQueryKey(installation, ref),
    queryFn: () =>
      new ConnectorManagerClient(musterApi, installation).getConnector(ref!),
    enabled: Boolean(ref),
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
    if (!ref) {
      return organizations.isPending ? 'pending' : 'owner-unknown';
    }
    return 'connector-manager';
  })();
  const namespace = server?.getNamespace() ?? '';
  const name = ref?.name;
  const organization = ref?.organization;
  const inPublic = ref?.public;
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
        ref: {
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
    if (kind === 'owner-unknown') {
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
