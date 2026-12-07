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

import type { AgentManagerErrorCode } from './agentManager';
import type {
  OrganizationDirectory,
  OrganizationListing,
} from './organizations';
import { tenantInSentence } from './tenants';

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
  /**
   * `false` while the agent's release has not rendered the Agent object (a
   * first install still running or failed). Absent, it is taken to exist.
   */
  exists?: boolean;
  /** The agent's release is being uninstalled. */
  deleting?: boolean;
  /** Why the release is not Ready, where it reports that (`InstallFailed`). */
  releaseReason?: string;
  /** The release's own words for that. */
  releaseMessage?: string;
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

/**
 * Who may make the agent writes the person may not (`writes`: "Editing and
 * deleting", "Editing", "Changing", …) in `namespace`, as a sentence. In a
 * public namespace ({@link publicOwnerOf} names its owner) only its
 * organization's admins write: the organization by its name, never the
 * platform team. Anywhere else, as before: the agent-platform:editor role,
 * which the platform team grants.
 */
export function agentWritesNeed(
  writes: string,
  namespace: string,
  {
    directory,
    platform,
    publicOwner,
  }: {
    directory: OrganizationDirectory;
    platform: string | undefined;
    publicOwner: PublicOwner | undefined;
  },
): string {
  if (publicOwner) {
    return `${writes} the agents that the ${publicOwnerName(publicOwner)} organization shares with everyone is up to its admins. Ask one of them.`;
  }
  return `${writes} the agents of ${tenantInSentence(
    namespace,
    directory,
    platform,
  )} needs the agent-platform:editor role in its namespace, which your platform team grants.`;
}

/**
 * A public namespace inside a sentence, as a model's page names the place
 * whose new agents start with its default model: `the public namespace of
 * <organization>`.
 */
export function publicNamespaceInSentence(owner: PublicOwner): string {
  return `the public namespace of ${publicOwnerName(owner)}`;
}

/** The badge an agent or a connector of a public namespace carries. */
export const PUBLIC_BADGE = 'Public';

/**
 * What of a public namespace a Public badge is on: an agent, a connector, the
 * model its agents run on, or the spend of its agents (the Usage page's
 * public line).
 */
export type PublicBadgeNoun = 'agent' | 'connector' | 'model' | 'spend';

/**
 * What the Public badge says, for its tooltip and its accessible
 * description: who shares the agent or the connector (`noun`), and that it
 * may use the organization's credentials (security review SR3: a static
 * credential in a public namespace is used by every person who runs its
 * agents).
 */
export function publicBadgeDescription(
  owner: PublicOwner,
  noun: PublicBadgeNoun = 'agent',
): string {
  const name = publicOwnerName(owner);
  // A public model is no shared choice: the public agents run on it.
  if (noun === 'model') {
    return `Public: ${name}'s public agents run on this model, with ${name}'s key, for everyone on the environment.`;
  }
  // The Usage page's public line: what those agents cost, and whose it is.
  if (noun === 'spend') {
    return `Public: what the agents ${name} shares with everyone on the environment spent, whoever ran them. It counts toward ${name}'s spend.`;
  }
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

/**
 * agent-manager's refusal of a write into an organization's public path in
 * mode commit while the organization's content path has no kustomization
 * file (`ContentNotKustomized` in its internal/agents/commit.go): Flux would
 * then apply the public path into the organization namespace too. An
 * organization created in mode apply has none.
 */
export type ContentNotKustomized = {
  /** The organization's content path, e.g. `organizations/acme`. */
  contentPath: string;
  /** The repository, `owner/name`. */
  repository: string;
};

// agent-manager reports this refusal only as a `conflict` in prose, so the
// message is parsed; the test pins agent-manager's exact wording. A rewording
// there leaves agent-manager's own words, nothing worse.
const CONTENT_NOT_KUSTOMIZED =
  /the content path (\S+) in (\S+) has no kustomization file/;

/**
 * Whether a refusal is agent-manager's missing kustomization file of the
 * content path, and of which path and repository; `undefined` for any other
 * refusal, which keeps its own words.
 */
export function contentNotKustomized(
  failure: { code?: AgentManagerErrorCode; message: string } | undefined,
): ContentNotKustomized | undefined {
  if (failure?.code !== 'conflict') {
    return undefined;
  }
  const match = failure.message.match(CONTENT_NOT_KUSTOMIZED);
  return match ? { contentPath: match[1], repository: match[2] } : undefined;
}

/**
 * {@link contentNotKustomized} in plain words, for every public write that
 * opens a pull request: a create, a model and a move.
 */
export function contentNotKustomizedReason(
  refusal: ContentNotKustomized,
): string {
  return `Nothing was written. The organization's folder ${refusal.contentPath} in ${refusal.repository} has no kustomization.yaml, so a pull request cannot add anything public to it yet. Someone who can change ${refusal.repository} adds a kustomization.yaml to ${refusal.contentPath} that lists its files and folders but not public/. Then try again.`;
}

/**
 * The plain words of a public write's refusal: the missing kustomization
 * file said simply, any other refusal in agent-manager's own words.
 */
export function publicWriteRefusal(error: unknown): string {
  const failure =
    error instanceof Error
      ? {
          code: (error as { code?: AgentManagerErrorCode }).code,
          message: error.message,
        }
      : { message: String(error) };
  const refusal = contentNotKustomized(failure);
  return refusal ? contentNotKustomizedReason(refusal) : failure.message;
}

/**
 * Where the New agent form creates an agent that an organization's page
 * started in its public namespace: the installation, the organization and
 * its public namespace, as `list_organizations` names it.
 */
export type PublicAgentTarget = {
  installation: string;
  organization: string;
  namespace: string;
};

/**
 * The router state the organization's page opens the New agent form with,
 * for an agent of its public namespace. In the state rather than the
 * address: the form's address is the create's own, never a query.
 */
export function newPublicAgentState(target: PublicAgentTarget): {
  publicAgent: PublicAgentTarget;
} {
  return { publicAgent: target };
}

/** The public target of {@link newPublicAgentState}, if `state` holds one. */
export function publicAgentTargetOf(
  state: unknown,
): PublicAgentTarget | undefined {
  if (!isRecord(state) || !isRecord(state.publicAgent)) {
    return undefined;
  }
  const { installation, organization, namespace } = state.publicAgent;
  return nonEmpty(installation) && nonEmpty(organization) && nonEmpty(namespace)
    ? { installation, organization, namespace }
    : undefined;
}

/**
 * The New agent form's problem when agent-manager does not offer the public
 * namespace an organization's page started the agent in: the person may not
 * create agents there.
 */
export function publicAgentRefused(organization: string): string {
  return `You may not create public agents for ${organization}: only its admins may. Choose another owner, or ask an admin of ${organization}.`;
}
