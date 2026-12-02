/**
 * Public namespaces (giantswarm/giantswarm#39343): every organization with the
 * Agent Platform has a second namespace beside its organization namespace,
 * where it shares agents and MCP servers with every person on the
 * installation. Its admins write it; every person runs its agents as
 * themselves, without membership.
 *
 * The portal names a public namespace's organization only from
 * agent-manager's answers, never from the namespace's name: `publicNamespace`
 * of `list_organizations` for the person's own organizations, and
 * `list_agents` with `public: true` (and no `organization`) for every other
 * one. agent-manager names there each public namespace that holds an agent or
 * an MCP server, so an empty one is named nowhere, and neither is it here.
 *
 * Every agent tool reaches a public namespace by the organization's name and
 * `public: true`: agent-manager refuses `namespace: <public namespace>`.
 */

import type { OrganizationListing } from './organizations';

/** A public namespace, with the organization whose it is. */
export type PublicNamespace = {
  namespace: string;
  /** The organization's name: the name of its `Organization`. */
  organization: string;
};

/**
 * An agent of a public namespace as `list_agents` with `public: true` lists
 * it: agent-manager's summary of the agent, with the organization whose public
 * namespace it is in.
 */
export type PublicAgentSummary = {
  name: string;
  namespace: string;
  organization: string;
  displayName?: string;
  description?: string;
  tags?: string[];
  createdBy?: string;
  createdByName?: string;
  /** `<namespace>/<name>`; absent, none. */
  defaultWorkspace?: string;
  defaultToolchains?: string[];
  /** `defaultToolchains` is the installation's default: the agent names none. */
  defaultToolchainsImplicit?: boolean;
  modelConfig?: string;
  harness?: string;
  /** The declared toolset; absent for an agent without one. */
  toolset?: string[];
  /** No toolset declared, muster bound: every tool the gateway exposes. */
  implicitFullAccess?: boolean;
  /** The Agent's verdict; `null` while it has not reported. */
  ready: boolean | null;
};

/** `list_agents` with `public: true` and no `organization`, as the portal reads it. */
export type PublicAgentListing = {
  /** The agents of every public namespace the person may list. */
  agents: PublicAgentSummary[];
  /** The public namespaces that hold an agent or an MCP server. */
  publicNamespaces: PublicNamespace[];
};

/** No public namespace: what an agent-manager without them answers. */
export const NO_PUBLIC_LISTING: PublicAgentListing = {
  agents: [],
  publicNamespaces: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/**
 * The public listing in `list_agents`' answer, or none. An agent-manager
 * older than public namespaces takes `public` for an unknown argument and
 * answers the agents of its default namespace, without `public: true`: that
 * answer names no public namespace. An agent is kept only where the answer
 * names its namespace as its organization's public namespace.
 */
export function publicListingOf(answer: unknown): PublicAgentListing {
  if (!isRecord(answer) || answer.public !== true) {
    return NO_PUBLIC_LISTING;
  }
  const publicNamespaces = (
    Array.isArray(answer.publicNamespaces) ? answer.publicNamespaces : []
  ).flatMap((entry: unknown): PublicNamespace[] =>
    isRecord(entry) && nonEmpty(entry.namespace) && nonEmpty(entry.organization)
      ? [{ namespace: entry.namespace, organization: entry.organization }]
      : [],
  );
  const organizationOf = new Map(
    publicNamespaces.map(entry => [entry.namespace, entry.organization]),
  );
  const agents = (Array.isArray(answer.agents) ? answer.agents : []).filter(
    (agent: unknown): agent is PublicAgentSummary =>
      isRecord(agent) &&
      agent.public === true &&
      nonEmpty(agent.name) &&
      nonEmpty(agent.namespace) &&
      nonEmpty(agent.organization) &&
      organizationOf.get(agent.namespace) === agent.organization,
  );
  return { agents, publicNamespaces };
}

/**
 * Who a public namespace belongs to, as the portal names it: the
 * organization, and whether the person is a member of it.
 */
export type PublicOwner = {
  /** The organization's name, as agent-manager's tools take it. */
  organization: string;
  /** Its display name, where `list_organizations` gives one. */
  displayName?: string;
  /**
   * The person is a member of the organization (`list_organizations`'
   * `member`): `undefined` while that is not known.
   */
  member?: boolean;
};

/**
 * The owner of `namespace` when it is a public namespace: the person's own
 * organization whose `publicNamespace` it is, else the organization
 * `list_agents` names it for. `undefined` for any other namespace, and while
 * neither answer names it. Membership is known once `list_organizations`
 * answered: an organization it does not list is one the person is no member
 * of.
 */
export function publicOwnerOf(
  namespace: string,
  listing: OrganizationListing | undefined,
  publicListing: PublicAgentListing | undefined,
): PublicOwner | undefined {
  if (!namespace) {
    return undefined;
  }
  const own = listing?.organizations.find(
    organization => organization.publicNamespace === namespace,
  );
  const organization =
    own?.name ??
    publicListing?.publicNamespaces.find(entry => entry.namespace === namespace)
      ?.organization;
  if (!organization) {
    return undefined;
  }
  const listed =
    own ?? listing?.organizations.find(entry => entry.name === organization);
  return {
    organization,
    ...(listed?.displayName ? { displayName: listed.displayName } : {}),
    ...(listing ? { member: listed?.permissions.member === true } : {}),
  };
}

/** How the portal names a public namespace's owner to a person. */
export function publicOwnerName(owner: PublicOwner): string {
  return owner.displayName || owner.organization;
}

/** The badge an agent or a connector of a public namespace carries. */
export const PUBLIC_BADGE = 'Public';

/**
 * What the Public badge says, for its tooltip and its accessible
 * description: who shares the agent or the connector (`noun`), and that it
 * may use the organization's credentials (security review SR3: a static
 * credential in a public namespace is used by every person who runs its
 * agents).
 */
export function publicBadgeDescription(
  owner: PublicOwner,
  noun: 'agent' | 'connector' = 'agent',
): string {
  const name = publicOwnerName(owner);
  return `Public: ${name} shares this ${noun} with everyone on the environment. It may use ${name}'s credentials.`;
}

/**
 * The namespace in muster's key of a server outside muster's own namespace
 * (`<namespace>/<name>`); `undefined` for the bare key of one of muster's
 * own servers.
 */
export function namespaceOfServerKey(key: string): string | undefined {
  const separator = key.indexOf('/');
  return separator > 0 ? key.slice(0, separator) : undefined;
}

/**
 * The owner of the muster server `key` when it is a server of a public
 * namespace, as `ownerOfNamespace` names the namespace's organization (the
 * organization directory's `publicOwnerOf`, from agent-manager's answers);
 * `undefined` for any other server.
 */
export function publicServerOwnerOf(
  key: string,
  ownerOfNamespace: (namespace: string) => PublicOwner | undefined,
): PublicOwner | undefined {
  const namespace = namespaceOfServerKey(key);
  return namespace === undefined ? undefined : ownerOfNamespace(namespace);
}
