/**
 * connector-manager (giantswarm/connector-manager), the Agent Platform's
 * writer of connectors as the person, which muster serves as
 * `x_connector-manager_<tool>`. The portal uses it where muster serves a
 * `get_connector` whose input schema declares `organization` (0.3.0 and
 * later): there it reads the person's rights on a connector from
 * `get_connector`'s `permissions`, and makes every connector write through
 * it (create, update, tool settings, suspend, restart, delete), never
 * through muster's `core_mcpserver_*` or `core_service_*`. Elsewhere (no
 * connector-manager, or 0.2.x, which ignores `organization` and `public` and
 * acts in muster's namespace) it sends connector-manager nothing and muster
 * writes.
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
  type GitOpsCommit,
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

/** connector-manager's create of a connector; needs `preset` or `approval`. */
export const CREATE_CONNECTOR_TOOL = `x_${CONNECTOR_MANAGER_SERVER}_create_connector`;

/** connector-manager's change of the spec fields passed; others stay. */
export const UPDATE_CONNECTOR_TOOL = `x_${CONNECTOR_MANAGER_SERVER}_update_connector`;

/** connector-manager's delete of a connector. */
export const DELETE_CONNECTOR_TOOL = `x_${CONNECTOR_MANAGER_SERVER}_delete_connector`;

/** connector-manager's suspend (`suspended`, default true) or resume. */
export const SUSPEND_CONNECTOR_TOOL = `x_${CONNECTOR_MANAGER_SERVER}_suspend_connector`;

/** connector-manager's request that muster reconnect a connector. */
export const RESTART_CONNECTOR_TOOL = `x_${CONNECTOR_MANAGER_SERVER}_restart_connector`;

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
   * The Flux Kustomization that applies the connector from git: a live write
   * is refused, mode `commit` opens a pull request instead.
   */
  managedInGit?: string;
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

/** How a connector-manager write lands: live, or as a pull request. */
export type ConnectorWriteMode = 'apply' | 'commit';

/** A connector-manager write's answer, the parts the portal reads. */
export type ConnectorWriteResult = {
  mode?: ConnectorWriteMode;
  dryRun?: boolean;
  /** As written, or as the API server admitted it on a dry run. */
  connector?: ManagedConnector;
  deleted?: boolean;
  /** The pull request of mode `commit`; none on a dry run. */
  commit?: Partial<GitOpsCommit>;
  /** What the caller may not expect. */
  note?: string;
  /** What follows. */
  next?: string;
};

/**
 * A connector-manager write of the connector at `place`, as the person:
 * `args` beside the place (`spec`, `etag`, `suspended`, `dryRun`, `mode`,
 * ...). Resolves to its answer; a refusal rejects with connector-manager's
 * own `<code>: <text>`.
 */
export async function writeManagedConnector(
  api: MusterApi,
  tool: string,
  place: ConnectorPlace,
  args: Record<string, unknown>,
  installation: string | undefined,
): Promise<ConnectorWriteResult> {
  return (
    parsed<ConnectorWriteResult | undefined>(
      await api.callTool(tool, { ...place, ...args }, installation),
    ) ?? {}
  );
}

/**
 * The arguments of muster's flat definition that are not MCPServer spec
 * fields: connector-manager takes the spec alone, with strict field
 * validation, and refuses credential values.
 */
const NOT_SPEC_ARGUMENTS = new Set([
  'name',
  'displayName',
  'tags',
  'clientCredentials',
  'preset',
  'approval',
]);

/** The MCPServer spec of a definition in muster's flat argument shape. */
export function connectorSpecOf(
  definition: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(definition).filter(([key]) => !NOT_SPEC_ARGUMENTS.has(key)),
  );
}

/** The pull request a commit-mode write opened, if any. */
export function pullRequestOf(
  result: ConnectorWriteResult | undefined,
): string | undefined {
  return result?.mode === 'commit' && !result.dryRun
    ? result.commit?.pullRequest || undefined
    : undefined;
}
