/**
 * connector-manager (giantswarm/connector-manager), the Agent Platform's
 * writer of connectors as the person, which muster serves as
 * `x_connector-manager_<tool>`. The portal uses it where muster serves a
 * `get_connector` whose input schema declares `organization` (0.3.0 and
 * later): there it reads the person's rights on a connector from
 * `get_connector`'s `permissions`, and writes the connector's tool settings
 * with `set_connector_approval`. Elsewhere (no connector-manager, or 0.2.x,
 * which ignores `organization` and `public` and acts in muster's namespace)
 * it sends connector-manager nothing.
 *
 * connector-manager finds a connector by its place, never by its namespace:
 * the platform's Public connectors (muster's namespace and the Platform
 * public namespace) by their name alone, an organization's by the
 * organization's name, with `public: true` for its public namespace. The
 * portal finds the organization of a namespace in agent-manager's
 * `list_organizations`, never in the namespace's name.
 */
import {
  AGENT_MANAGER_SERVER,
  CONNECTOR_MANAGER_SERVER,
} from '@giantswarm/backstage-plugin-gs-common';
import {
  isOrganizationServer,
  type MCPServer,
  type MCPServerApproval,
  type MusterApi,
  TOOL_GROUP_LABEL,
} from '@giantswarm/backstage-plugin-muster-react';

/** connector-manager's read of one connector, with the person's rights. */
export const GET_CONNECTOR_TOOL = `x_${CONNECTOR_MANAGER_SERVER}_get_connector`;

/** connector-manager's write of a connector's tool settings. */
export const SET_CONNECTOR_APPROVAL_TOOL = `x_${CONNECTOR_MANAGER_SERVER}_set_connector_approval`;

/** agent-manager's list of the person's organizations, with their namespaces. */
export const LIST_ORGANIZATIONS_TOOL = `x_${AGENT_MANAGER_SERVER}_list_organizations`;

/**
 * The Platform public namespace: the second place of the platform's Public
 * connectors, beside muster's own namespace.
 */
export const PLATFORM_PUBLIC_NAMESPACE = 'public-agents';

/**
 * Where connector-manager finds a connector: its name, and for an
 * organization's connector the organization (`public` for the
 * organization's public namespace).
 */
export type ConnectorPlace = {
  name: string;
  organization?: string;
  public?: true;
};

/** An organization as `list_organizations` names it, and its namespaces. */
export type OrganizationNamespaces = {
  name: string;
  namespace?: string;
  publicNamespace?: string;
};

/**
 * A Platform server (`agent-platform.giantswarm.io/tool-group`): one the
 * agent-platform chart registers, which connector-manager does not know.
 */
export function isPlatformServer(server: MCPServer): boolean {
  return server.findLabel(TOOL_GROUP_LABEL) !== undefined;
}

/**
 * The connector's place: by its name alone in muster's namespace or the
 * Platform public namespace; with its organization in the organization's
 * namespace or its public namespace, as `organizations` names them.
 * Undefined when no organization has the connector's namespace, or the
 * organizations are not read: the place is not known, and nothing is sent.
 */
export function connectorPlaceOf(
  server: MCPServer,
  organizations: readonly OrganizationNamespaces[] | undefined,
): ConnectorPlace | undefined {
  const name = server.getName();
  const namespace = server.getNamespace();
  if (
    !isOrganizationServer(server) ||
    namespace === PLATFORM_PUBLIC_NAMESPACE
  ) {
    return { name };
  }
  for (const organization of organizations ?? []) {
    if (organization.namespace === namespace) {
      return { name, organization: organization.name };
    }
    if (organization.publicNamespace === namespace) {
      return { name, organization: organization.name, public: true };
    }
  }
  return undefined;
}

/** A connector as `get_connector` answers it, the parts the portal reads. */
export type ManagedConnector = {
  name: string;
  namespace: string;
  spec?: { approval?: MCPServerApproval };
  /** Opaque version used to refuse writes after the connector changes. */
  etag?: string;
  /**
   * The person's rights, each a Kubernetes access review as them; one left
   * out is not known. A hint: the write is checked as them again.
   */
  permissions?: { updateConnector?: boolean; deleteConnector?: boolean };
};

/** The query key of `get_connector` for a connector at its place. */
export function managedConnectorQueryKey(
  installation: string | undefined,
  place: ConnectorPlace | undefined,
) {
  return [
    'muster',
    'connector-manager',
    'connector',
    installation,
    place?.organization ?? null,
    place?.public ?? false,
    place?.name,
  ] as const;
}

function parsed<T>(result: unknown): T {
  return (typeof result === 'string' ? JSON.parse(result) : result) as T;
}

/** `get_connector` for the connector at `place`, as the person. */
export async function getManagedConnector(
  api: MusterApi,
  place: ConnectorPlace,
  installation: string | undefined,
): Promise<ManagedConnector> {
  return parsed<ManagedConnector>(
    await api.callTool(GET_CONNECTOR_TOOL, { ...place }, installation),
  );
}

/** connector-manager's refusal by its code (`<code>: <text>`). */
function refusedWith(error: unknown, code: string): boolean {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' && message.startsWith(`${code}: `);
}

/** The connector changed after the read, with either version argument. */
export function isPreconditionFailed(error: unknown): boolean {
  return (
    refusedWith(error, 'conflict') || refusedWith(error, 'precondition_failed')
  );
}

/** A write the person may not make (`you may not update connectors …`). */
export function isConnectorManagerForbidden(error: unknown): boolean {
  return refusedWith(error, 'forbidden');
}
