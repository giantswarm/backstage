/**
 * agent-manager's tool contract, as the portal calls it through muster.
 *
 * agent-manager is the Agent Platform's write surface for agents: it composes a
 * Flux `HelmRelease` of the Generic agent chart (1.x) plus the shared
 * per-namespace `OCIRepository`, validates the values against the chart's
 * `values.schema.json`, pins every skill to a commit and writes as the caller.
 * It speaks MCP only; the portal reaches it as the signed-in person through the
 * installation's muster, where its tools appear as `x_agent-manager_<tool>`.
 * The shapes here mirror `internal/agents/types.go` of giantswarm/agent-manager
 * — the portal composes nothing of its own.
 */

import {
  looksNotConnected,
  AGENT_MANAGER_REFUSAL_CODES,
  type AgentManagerRefusalCode,
  parseToolErrorCode,
  AGENT_MANAGER_SERVER,
} from '@giantswarm/backstage-plugin-gs-common';
import {
  type MusterServerPresence,
  musterSignInRequiredOf,
} from '@giantswarm/backstage-plugin-muster-react';
import type { GitOpsCommit } from '@giantswarm/backstage-plugin-muster-react';
import {
  isPortalSessionRefusal,
  PortalSessionEndedError,
} from '@giantswarm/backstage-plugin-muster-react';

/** The MCPServer name muster registers agent-manager under. */
export { AGENT_MANAGER_SERVER };

/**
 * Why agent-manager cannot be used on an installation, in one sentence, from
 * its presence (`useAgentManagerAvailability`): muster lists no agent-manager,
 * or muster has no per-user sign-in in this portal, so muster-backend refuses
 * agent-manager's tools rather than run them under muster's shared identity.
 * `undefined` for any other presence: available, or not known yet.
 */
export function agentManagerBlocker(
  presence: MusterServerPresence,
  installation: string,
): string | undefined {
  switch (presence) {
    case 'missing':
      return `Muster on ${installation} lists no agent-manager.`;
    case 'sharedIdentity':
      return `Muster on ${installation} has no per-user sign-in in this portal, so agent-manager would act under muster's shared identity instead of as you. A platform admin can give the installation's muster entry an authProvider.`;
    case 'available':
    case 'unknown':
      return undefined;
    default: {
      const unhandled: never = presence;
      return unhandled;
    }
  }
}

/** The tools this plugin calls, by their agent-manager name. */
export const AGENT_MANAGER_TOOLS = {
  getInfo: 'get_info',
  validateAgent: 'validate_agent',
  createAgent: 'create_agent',
  getAgentStatus: 'get_agent_status',
  getAgent: 'get_agent',
  updateAgent: 'update_agent',
  updateAgentAccess: 'update_agent_access',
  setAgentApproval: 'set_agent_approval',
  listApprovalGrants: 'list_approval_grants',
  deleteAgent: 'delete_agent',
  listModelConfigs: 'list_model_configs',
  listEgressPolicies: 'list_egress_policies',
  setOrganizationEgressPolicy: 'set_organization_egress_policy',
  startSession: 'start_session',
  getToolchainUsage: 'toolchain_users',
  listAgents: 'list_agents',
  moveAgent: 'move_agent',
  listOrganizations: 'list_organizations',
  getOrganization: 'get_organization',
  createOrganization: 'create_organization',
  updateOrganization: 'update_organization',
  deleteOrganization: 'delete_organization',
  listOrganizationMembers: 'list_organization_members',
  addOrganizationMember: 'add_organization_member',
  removeOrganizationMember: 'remove_organization_member',
  listOrganizationConnectors: 'list_organization_connectors',
  setOrganizationModel: 'set_organization_model',
  deleteOrganizationObject: 'delete_organization_object',
  replaceOrganizationCredential: 'replace_organization_credential',
} as const;

export type ToolchainUsage = {
  agents: { namespace: string; name: string; toolchain: string }[];
  sessions: { id: string; namespace: string; agent: string; image: string }[];
  unreadable?: string[];
};

export type AgentManagerTool =
  (typeof AGENT_MANAGER_TOOLS)[keyof typeof AGENT_MANAGER_TOOLS];

/** `x_<server>_<tool>`: how muster exposes an aggregated server's tool. */
export function agentManagerToolName(tool: AgentManagerTool): string {
  return `x_${AGENT_MANAGER_SERVER}_${tool}`;
}

/** A git skill, pinned: the repository and the full commit id. */
export type GitSkillSource = {
  url: string;
  commit: string;
};

/**
 * One `skills[]` entry of the create contract (and of the chart 1.x values):
 * a name, a subdirectory and exactly one source. The portal only ever writes
 * git skills pinned to the commit the skills step showed; the OCI shape is
 * part of the contract and rendered when agent-manager reports it back.
 */
export type AgentSkillEntry =
  | { name: string; path?: string; git: GitSkillSource }
  | { name: string; oci: string };

/**
 * One `plugins[]` entry of the create contract (and of the chart values): a
 * plugin directory at exactly one immutable source and, for an Agent Plugins
 * package, the names of the skills it enables. A Claude Code plugin loads
 * whole and carries no selection. The portal writes git plugins pinned to the
 * commit the skills step showed; agent-manager reports OCI ones by digest.
 */
export type AgentPluginEntry = {
  path?: string;
  git?: { url: string; ref?: string; commit?: string };
  oci?: string;
  skills?: string[];
};

/**
 * What the portal sends to `validate_agent` and `create_agent` — the form
 * model. Everything but `name`, `modelConfig` and `toolset` is optional and an
 * omitted field keeps the chart's default. There is no per-skill credential.
 */
export type AgentSpec = {
  /** The ModelConfig's namespace: where the release and the Agent land. */
  namespace: string;
  /** DNS-1123 technical name: the HelmRelease and Agent object name. */
  name: string;
  displayName: string;
  description?: string;
  /** Keywords to find the agent by (the `ui.giantswarm.io/tags` annotation). */
  tags?: string[];
  systemMessage?: string;
  /** Name of an existing ModelConfig in `namespace`. */
  modelConfig: string;
  /**
   * The name of a Harness in `namespace` the agent runs on (chart
   * `agent.harness`, the Agent's `spec.harnessRef.name`). Omitted, the
   * platform Harness. Fixed at create.
   */
  harness?: string;
  /** Avatar URL (chart `agent.iconUrl`, rendered as an annotation). */
  iconUrl?: string;
  skills?: AgentSkillEntry[];
  plugins?: AgentPluginEntry[];
  /**
   * The toolset selectors exactly as the Tools step composed them, for an
   * agent-manager without tool approval. One with it takes {@link tools}
   * instead (both are refused).
   */
  toolset?: string[];
  /**
   * The agent's tool list with its approval settings (tool approval): each entry a selector, or `{selector: Allow|Ask|Block}`.
   * `create_agent` refuses an `Allow` over a connector's `Ask`; those are
   * granted afterwards with `set_agent_approval`.
   */
  tools?: AgentToolEntry[];
  /** The list's default: `Ask` or `Block` here; `Allow` only by `set_agent_approval`. */
  default?: AgentApprovalSetting;
  /**
   * HTTP(S) origins the agent may reach besides what its revision compiles
   * (`Agent.spec.egress`), such as `https://github.com:443`.
   */
  egress?: string[];
  /**
   * Names of EgressPolicies in `namespace` whose origins the agent may reach
   * too (`Agent.spec.egressPolicyRefs`). Never on a coding Harness.
   */
  egressPolicyRefs?: string[];
  /**
   * Names of the organization's own connectors (kagent RemoteMCPServers of
   * `namespace`, `list_organization_connectors`) the agent binds beside
   * muster. Only an agent-manager whose `create_agent` schema has
   * `connectors` takes it (`takesConnectors`); never on a coding Harness.
   */
  connectors?: string[];
  /**
   * The workspace, `<namespace>/<name>` in the agent's namespace, its
   * Sessions start in unless the person picks another or none
   * (`agent-platform.giantswarm.io/default-workspace`). Omitted, no default.
   */
  defaultWorkspace?: string;
};

export type AgentManagerChart = {
  /** The chart's OCI URL as the OCIRepository carries it. */
  ociUrl: string;
  /** The range the OCIRepository tracks (`1.x`). */
  semver: string;
  /** The newest published version inside that range, when the registry answered. */
  latestVersion?: string;
  /** The chart version whose `values.schema.json` validates right now. */
  schemaVersion: string;
  schemaSource: string;
};

/** `get_info`: what this installation's agent-manager composes and can do. */
export type AgentManagerInfo = {
  version: string;
  chart: AgentManagerChart;
  namespaces: { default: string; managed: string[] };
  /**
   * Explicit flags. `commit` is the one this plugin gates on: `true` once
   * agent-manager can land the manifests as a pull request in the owning
   * GitOps repository (`mode: commit`, giantswarm/agent-manager#24).
   */
  capabilities: Record<string, boolean>;
  /** `caller` when every write runs as the signed-in person. */
  identity: string;
  apiVersions: {
    agent: string;
    agentTemplate: string;
    harness: string;
    remoteMcpServer: string;
    modelConfig: string;
    helmRelease: string;
    ociRepository: string;
  };
  flux: {
    helmReleaseInterval: string;
    ociRepositoryInterval: string;
    serviceAccountName?: string;
  };
  /** The platform Harness every agent runs on. */
  harness: { name: string };
  /** The muster MCP URL composed into every agent; empty = the chart default. */
  muster: { url: string };
  /** A URL, or `{ url, ref?, path?, readOnly? }`. */
  skillsRepositories: Array<
    string | { url: string; ref?: string; path?: string; readOnly?: boolean }
  >;
  /**
   * The installation's default agent, `<namespace>/<name>`: where a new
   * session starts unless the person picks another. Empty or absent (an
   * agent-manager before giantswarm/agent-manager#290) when there is none.
   */
  defaultAgent?: string;
  /**
   * The installation's skills credential: the Secret (key `token`) in the
   * agent's namespace every agent with a git skill fetches its skills with,
   * unless it names its own `gitAuthSecretName`. Absent: such agents fetch
   * anonymously, which a private repository refuses (and older agent-manager
   * builds, which predate the credential, do the same).
   */
  skillsGitAuthSecretName?: string;
  /** When agent-manager keeps that Secret filled with a minted App token. */
  skillsGitAuthMint?: {
    secretName: string;
    refreshedAt?: string;
    expiresAt?: string;
    /** The last refresh's failure; empty after a success. */
    error?: string;
  };
  /**
   * The installation's credential for each Git host besides github.com, per
   * namespace: an agent there with a git skill on the host fetches it with
   * this Secret, unless it names its own. Absent without one, and before
   * agent-manager had them.
   */
  skillsGitHosts?: SkillsGitHost[];
};

/** The installation's credential for a Git host in one namespace. */
export type SkillsGitHost = {
  /** With its port unless that is 443. */
  host: string;
  namespace: string;
  secretName: string;
  /** `unknown`: agent-manager could not ask the host, and refuses nothing. */
  state: 'ok' | 'missing' | 'rejected' | 'insufficient_scope' | 'unknown';
  /** The day the token expires, YYYY-MM-DD. */
  expiresAt?: string;
  /** What is wrong and what an operator does about it. */
  message?: string;
};

/** An approval setting of an agent's tool list entry, as agent-manager writes it. */
export type AgentApprovalSetting = 'Allow' | 'Ask' | 'Block';

/**
 * One entry of an agent's tool list (the agent chart's `tools`): a selector,
 * or an object with exactly that one selector as its key and its setting.
 */
export type AgentToolEntry = string | Record<string, AgentApprovalSetting>;

/**
 * A connector admin's `Allow` over that connector's `Ask` for one entry of an
 * agent's tool list, as agent-manager records it (`get_agent`'s `grants`,
 * `list_approval_grants`).
 */
export type AgentApprovalGrant = {
  /** The entry it is for, or `default`. */
  entry: string;
  /** muster's server key of the connector. */
  server: string;
  /** The MCPServer's namespace. */
  namespace?: string;
  connectorUid?: string;
  /**
   * The server's own names of the tools it covered when it was granted:
   * muster lifts only those (a grant without them lifts nothing).
   */
  tools?: string[];
  /** Who saved it: email, else subject. */
  grantedBy?: string;
  grantedAt?: string;
  generation?: number;
  /** `list_approval_grants` only: the agent it is for. */
  agent?: { namespace: string; name: string; uid?: string };
  /** `list_approval_grants` only: the agent's name as people see it. */
  agentDisplayName?: string;
};

/** A grant a save removed, as the write tools answer it (`dropped`). */
export type DroppedApprovalGrant = {
  entry: string;
  server: string;
  reason?: string;
};

/**
 * `set_agent_approval`'s arguments: a setting per existing entry (`""`
 * removes it) and the list's default (`""` removes it).
 */
export type AgentApprovalChange = {
  settings?: Record<string, AgentApprovalSetting | ''>;
  default?: AgentApprovalSetting | '';
  /** As {@link AgentUpdate.expectedGeneration}. */
  expectedGeneration?: number;
  /** As {@link AgentUpdate.etag}. */
  etag?: string;
};

/** `set_agent_approval`: the list after it, the grants that hold, the ones dropped. */
export type SetAgentApprovalResult = {
  toolSettings?: AgentToolEntry[];
  defaultApproval?: string | null;
  grants?: AgentApprovalGrant[];
  dropped?: DroppedApprovalGrant[];
  sessionsUpdated?: boolean;
  warnings?: string[];
};

/** One MCP binding of the agent's kagent template, as `get_agent` reports it (`tools`). */
export type AgentToolBinding = {
  server: string;
  tools?: string[];
};

/** The objects a create applies, as YAML, plus the values they carry. */
export type AgentManifests = {
  ociRepository: string;
  helmRelease: string;
  values: Record<string, unknown>;
};

/** `validate_agent`: a dry run. Nothing was written. */
export type ValidateAgentResult = {
  valid: boolean;
  approvalChecked?: boolean;
  dropped?: DroppedApprovalGrant[];
  refused?: string[];
  mode: 'create' | 'update';
  /** Every schema violation and precondition failure, in agent-manager's words. */
  errors?: string[];
  /**
   * Checks the dry run could not make, such as the name-clash check for a
   * person who may not read the namespace's HelmReleases. They do not block
   * the write.
   */
  notes?: string[];
  schemaVersion: string;
  schemaSource: string;
  manifests: AgentManifests;
};

export type AgentStatusVerdict = 'ready' | 'progressing' | 'failed' | 'unknown';

/**
 * The Agent object's own status as agent-manager reads it: the Harness it
 * names (`spec.harnessRef.name`) and the controller's verdict on it.
 */
export type AgentObjectStatus = {
  /** False while the HelmRelease has not rendered the Agent yet. */
  exists: boolean;
  generation?: number;
  observedGeneration?: number;
  harness?: string;
  ready: boolean | null;
  accepted: boolean | null;
  resolvedRefs: boolean | null;
  compatible: boolean | null;
  desiredRevision?: string;
  latestSuccessfulRevision?: string;
  warnings?: string[];
};

/** `get_agent_status`: one verdict with a one-line summary. */
export type AgentStatus = {
  name: string;
  namespace: string;
  verdict: AgentStatusVerdict;
  summary: string;
  releaseWithheld?: string;
  agent?: AgentObjectStatus;
  helmRelease?: {
    exists: boolean;
    ready: boolean | null;
    suspended: boolean;
    gitOpsOwned: boolean;
    deleting: boolean;
  };
};

/** `create_agent`: what was applied, as the caller. */
export type CreateAgentResult = {
  agent: { name: string; namespace: string; skills?: AgentSkillEntry[] };
  manifests: AgentManifests;
  created: { ociRepository: boolean; helmRelease: boolean };
  status?: AgentStatus;
  /** The authenticated caller the write ran as. */
  requestedBy?: string;
};

/**
 * `start_session`'s input: the Agent by namespace and technical name and the
 * idempotency key of the submission. Without `message` agent-manager only
 * creates the session, and the caller sends the first message itself; with
 * one, agent-manager sends it as the first turn. `workspaceGrant` starts the
 * session in a workspace; absent, it is the plain session, which the client
 * says with `noWorkspace`: agent-manager would otherwise start a call that
 * names no workspace in the agent's default one.
 */
export type StartSessionRequest = {
  namespace: string;
  name: string;
  message?: string;
  requestId: string;
  sessionName?: string;
  workspaceGrant?: string;
  /**
   * The toolchains the session mounts, `name[@version]` each; an empty list
   * mounts none. Absent, the agent's default toolchains.
   */
  toolchains?: string[];
};

/**
 * `start_session`'s answer: the new session (proto3 JSON of kagent's
 * `Session`), the first event of its first turn when a message was sent (A2A's
 * `StreamResponse`), and the workspace when it was started with a grant.
 */
export type StartSessionResult = {
  session: { id?: string; contextId?: string; name?: string };
  turn?: unknown;
  workspace?: string;
};

/**
 * How agent-manager writes: `apply` live as the person, `commit` as a pull
 * request in the GitOps repository that owns the release.
 */
export type WriteMode = 'apply' | 'commit';

/**
 * What a write in mode `commit` answers: `commit`, the pull request. Without
 * the person's GitHub authorization the write is refused with `auth_required`
 * instead (an `AgentManagerError`), never answered here.
 */
export type CommitAgentResult = {
  mode?: string;
  dryRun?: boolean;
  commit?: GitOpsCommit;
  /**
   * The pull requests an earlier write of the same save opened: an
   * agent-manager with tool approval writes what an agent is, what it can
   * reach and its approval settings with a tool each, each its own pull
   * request in mode `commit`.
   */
  earlier?: CommitAgentResult[];
};

/**
 * The verdict a create is done at: the Agent is ready on its Harness, or it
 * failed. `progressing` and `unknown` keep polling.
 */
export function isSettledVerdict(verdict: AgentStatusVerdict): boolean {
  return verdict === 'ready' || verdict === 'failed';
}

/**
 * Whether a status describes the revision a write produced, rather than the one
 * that was already there.
 *
 * A verdict alone cannot say: agent-manager writes the **HelmRelease**, and
 * helm-controller re-renders the Agent a few seconds later, so the
 * first `get_agent_status` after an `update_agent` on an agent that was already
 * `ready` answers `ready` — for the revision before the write. Comparing
 * against the generation read immediately before the write is what tells them
 * apart: the Agent's generation has to have moved past it, and the
 * controller has to have caught up with the new one.
 *
 * `observedGeneration` is optional in the status (the same caveat the Agent
 * readiness derivation makes: not every installation sets it), so its absence
 * is not read as "behind" — a generation past the baseline is then the whole
 * signal.
 *
 * With no baseline — the create flow, where there is no earlier generation, and
 * every read not made on behalf of a write — there is nothing to compare and
 * the verdict stands on its own.
 */
export function hasReachedWrittenRevision(
  status: AgentStatus | undefined,
  fromGeneration: number | undefined,
): boolean {
  if (fromGeneration === undefined) {
    return true;
  }
  const generation = status?.agent?.generation;
  if (typeof generation !== 'number' || generation <= fromGeneration) {
    return false;
  }
  const observed = status?.agent?.observedGeneration;
  return typeof observed !== 'number' || observed >= generation;
}

/**
 * agent-manager's error codes, as its MCP tools prefix them
 * (`<code>: <message>`): its refusals (`AGENT_MANAGER_REFUSAL_CODES`, which
 * the backend answers with a 4xx), and `auth_required` a write in mode
 * `commit` without the person's GitHub authorization, `unauthenticated` and
 * `backend_error`.
 */
export type AgentManagerErrorCode =
  | AgentManagerRefusalCode
  | 'auth_required'
  | 'unauthenticated'
  | 'backend_error'
  | 'unknown';

const ERROR_CODES: readonly AgentManagerErrorCode[] = [
  ...AGENT_MANAGER_REFUSAL_CODES,
  'auth_required',
  'unauthenticated',
  'backend_error',
];

/** A refusal agent-manager answered, in its own words. */
export class AgentManagerError extends Error {
  readonly name = 'AgentManagerError';
  constructor(
    readonly code: AgentManagerErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** What a proposal refusal after earlier proposals of the same change begins with. */
export const PROPOSED_BEFORE_REFUSAL_PREFIX = 'Proposed:';

/**
 * A refusal in mode `commit` after earlier writes of the same change opened
 * their pull requests: nothing changed live, and those pull requests stay
 * open (`opened`), so the page shows them beside the refusal.
 */
export class PartialProposalError extends AgentManagerError {
  constructor(
    code: AgentManagerErrorCode,
    /** The tool that refused. */
    failedTool: string,
    /** agent-manager's refusal. */
    reason: string,
    /** What the earlier writes answered, each with its pull request. */
    readonly opened: CommitAgentResult[],
    options?: ErrorOptions,
  ) {
    super(
      code,
      `${PROPOSED_BEFORE_REFUSAL_PREFIX} ${opened.length === 1 ? 'one pull request' : `${opened.length} pull requests`} with part of the change, listed below; nothing changed live. Not proposed (${failedTool} refused it): the rest of the change. ${reason}`,
      options,
    );
  }
}

const OPENED_BEFORE = Symbol('openedBefore');

/**
 * A failure in mode `commit` after earlier writes of the same change opened
 * their pull requests, whatever it is: an agent-manager refusal becomes a
 * {@link PartialProposalError}; anything else (muster not connected, the
 * portal session ended, the network) stays what it is, so the page still
 * offers the sign-in, and carries the pull requests ({@link openedBefore}).
 */
export function proposalFailure(
  error: unknown,
  failedTool: string,
  answered: CommitAgentResult[],
): unknown {
  // Only an answer naming its pull request opened one: Git may already hold
  // a write's part (a commit without a pull request), or a write may name no
  // commit at all; neither leaves anything to show or to keep from retrying.
  const opened = answered.filter(answer => Boolean(answer.commit?.pullRequest));
  if (opened.length === 0) {
    return error;
  }
  if (error instanceof PartialProposalError) {
    return error;
  }
  if (error instanceof AgentManagerError) {
    return new PartialProposalError(
      error.code,
      failedTool,
      refusalReason(error),
      opened,
      { cause: error },
    );
  }
  if (error instanceof Error) {
    Object.defineProperty(error, OPENED_BEFORE, { value: opened });
  }
  return error;
}

/** The pull requests a proposal opened before it failed, if any. */
export function openedBefore(error: unknown): CommitAgentResult[] | undefined {
  if (error instanceof PartialProposalError) {
    return error.opened;
  }
  if (error instanceof Error) {
    return (error as Error & { [OPENED_BEFORE]?: CommitAgentResult[] })[
      OPENED_BEFORE
    ];
  }
  return undefined;
}

/** Whether a refusal came after earlier pull requests of the same change opened. */
export function proposedBeforeRefusal(
  failure: { message: string } | undefined,
): boolean {
  return failure?.message.startsWith(PROPOSED_BEFORE_REFUSAL_PREFIX) ?? false;
}

/**
 * agent-manager's refusal to change a release applied from git through a pull
 * request: it edits a release only in its own file, `<directory>/<name>.yaml`,
 * and that file is not on the repository's base branch (`requireReleaseFile`
 * in agent-manager's internal/agents/commit.go). It checks that one path and
 * nothing else: the release may be defined anywhere else in the repository, or
 * in its directory under another name.
 */
export type MissingReleaseFile = {
  /** The HelmRelease, `namespace/name`. */
  release: string;
  /** agent-manager's directory, e.g. `management-clusters/gazelle/extras/agent-manager`. */
  directory: string;
  /** The repository, `owner/name`. */
  repository: string;
  /** The file agent-manager looked for and did not find. */
  path: string;
};

// agent-manager reports this refusal only as a `conflict` in prose, so the
// message is parsed; the test pins agent-manager's exact wording. A rewording
// there turns this back into the raw conflict on confirm, nothing worse.
const MISSING_RELEASE_FILE =
  /HelmRelease (\S+) is not in agent-manager's directory (\S+) of (\S+) \(no (\S+) there\)/;

/**
 * Whether a refusal is agent-manager's missing-release-file conflict, and if so
 * for which release, directory, repository and path. `undefined` for any other
 * refusal, which keeps its own message.
 */
export function missingReleaseFile(
  failure: { code?: AgentManagerErrorCode; message: string } | undefined,
): MissingReleaseFile | undefined {
  if (failure?.code !== 'conflict') {
    return undefined;
  }
  const match = failure.message.match(MISSING_RELEASE_FILE);
  if (!match) {
    return undefined;
  }
  return {
    release: match[1],
    directory: match[2],
    repository: match[3],
    path: match[4],
  };
}

// agent-manager's `auth_required` for a commit whose call carries no GitHub
// authorization at all (`gitHubToken` in agent-manager's
// internal/agents/commit.go). Its other `auth_required`, "GitHub refused your
// token on …", also covers an App not installed on the repository or no push
// access, which no sign-in fixes. The test pins the exact wording.
const MISSING_GITHUB_AUTHORIZATION =
  /with your GitHub authorization, and this call carries none/;

/**
 * Whether a refusal is agent-manager's `auth_required` for a call that carried
 * no GitHub authorization: the one form of it that signing in to
 * agent-manager in muster fixes.
 */
export function missingGitHubAuthorization(
  failure: { code?: AgentManagerErrorCode; message: string } | undefined,
): boolean {
  return (
    failure?.code === 'auth_required' &&
    MISSING_GITHUB_AUTHORIZATION.test(failure.message)
  );
}

/**
 * agent-manager's refusal of an extra egress origin on a coding Harness: such
 * an agent reaches its Harness's platform list only (`guardCoding` in
 * agent-manager's internal/agents/harness_guard.go), and `validate_agent`
 * names each other origin requested.
 */
export type CodingEgressRefusal = {
  /** The origin refused, as requested. */
  origin: string;
  /** The Harness's name. */
  harness: string;
};

// `validate_agent` reports violations in prose only (structured codes are
// giantswarm/agent-manager#144), so the message is parsed; the test pins
// agent-manager's exact wording. A rewording there turns this back into the
// generic refusal, nothing worse.
const CODING_EGRESS_REFUSAL =
  /egress origin "([^"]+)" is not one of Harness (\S+?)'s origins \(.*\): a coding agent reaches its Harness's origins only/;

/**
 * Whether a `validate_agent` violation is the refusal of an egress origin on
 * a coding Harness, and if so which. `undefined` for any other violation.
 */
export function codingEgressRefusal(
  violation: string,
): CodingEgressRefusal | undefined {
  const match = violation.match(CODING_EGRESS_REFUSAL);
  if (!match) {
    return undefined;
  }
  return { origin: match[1], harness: match[2] };
}

/**
 * The person's muster session holds no connection to agent-manager yet: the
 * tool is not in the session's tool set, or muster refuses to open the
 * connection. A sign-in to the server in muster fixes it; the review page
 * offers that step (the frontend counterpart of gs-node's
 * `MusterServerNotConnectedError`).
 */
export class AgentManagerNotConnectedError extends Error {
  readonly name = 'AgentManagerNotConnectedError';

  /**
   * muster asked for the person's sign-in to the server (its 401 with
   * `server_sign_in_required`, kept as the cause), rather than answering
   * "not connected" some other way (a tool not found, a server down), which
   * a sign-in may not fix.
   */
  get signInRequired(): boolean {
    return Boolean(musterSignInRequiredOf(this.cause));
  }
}

/**
 * Classifies what a tool call threw. muster's "not connected" answers become
 * {@link AgentManagerNotConnectedError}, its 401 asking for the person's
 * sign-in first: that one reads `auth_required: …` like agent-manager's own
 * refusal of a commit without a GitHub authorization, and would otherwise be
 * taken for it and shown in muster's words. agent-manager's refusals become
 * {@link AgentManagerError} with their code; anything else is passed on.
 */
export function classifyAgentManagerError(error: unknown): Error {
  if (
    error instanceof AgentManagerError ||
    error instanceof AgentManagerNotConnectedError ||
    error instanceof PortalSessionEndedError
  ) {
    return error;
  }
  // The portal refused the person's session token before muster-backend
  // ran: no sign-in to agent-manager fixes it, a sign-in to the portal does.
  if (isPortalSessionRefusal(error)) {
    return new PortalSessionEndedError({ cause: error });
  }
  const message = error instanceof Error ? error.message : String(error);
  if (musterSignInRequiredOf(error)) {
    return new AgentManagerNotConnectedError(message, { cause: error });
  }
  // The parser gs-node's MusterMcpClient reads a refusal's code with.
  const parsed = parseToolErrorCode(message);
  if (parsed && (ERROR_CODES as readonly string[]).includes(parsed.code)) {
    return new AgentManagerError(
      parsed.code as AgentManagerErrorCode,
      parsed.text || message,
      { cause: error },
    );
  }
  if (looksNotConnected(message)) {
    return new AgentManagerNotConnectedError(message, { cause: error });
  }
  return error instanceof Error ? error : new Error(message);
}

/** The manual fallback: install the chart yourself, from the same values. */
export function helmInstallCommand(
  spec: Pick<AgentSpec, 'name' | 'namespace'>,
  chart: Pick<AgentManagerChart, 'ociUrl' | 'latestVersion' | 'semver'>,
): string {
  // A concrete version installs the same chart the release would resolve
  // today; when the registry did not answer, helm resolves the range itself.
  const version = chart.latestVersion ?? chart.semver;
  return `helm install ${spec.name} \\
  ${chart.ociUrl} \\
  --version ${version} \\
  --namespace ${spec.namespace} \\
  --values ${spec.name}-values.yaml`;
}

/**
 * How agent-manager manages an agent: `helmrelease` — a HelmRelease it can
 * write live; `gitops` — the release is applied by a Flux Kustomization, its
 * desired state lives in git and a live write is refused; `unconfirmed` — the
 * release's Flux labels name a Kustomization that cannot confirm them
 * (`helmRelease.gitOpsUnconfirmed` says why), so Flux may apply it and a live
 * write is refused; `platform` — the platform's own agent (labelled
 * `agent-platform.giantswarm.io/managed-by: agent-platform`), refused in every
 * mode, a pull request too; `none` — a bare `Agent` object with no release
 * behind it, refused as well; `unknown` means Flux details are withheld, with
 * the reason in `releaseWithheld`.
 */
export type AgentManagedBy =
  'helmrelease' | 'gitops' | 'unconfirmed' | 'platform' | 'none' | 'unknown';

/**
 * Whether the portal cannot tell how an agent is written: agent-manager's
 * `managed: 'unconfirmed'`, or a value this portal does not know (a newer
 * agent-manager's). Such an agent is read-only here — no live write and no
 * pull request either, never a write path on a guess. Not for an agent whose
 * reading settled without an answer (`undefined`): its writes stay offered,
 * and agent-manager refuses on confirm if it must.
 *
 * "Uncertain", not "unconfirmed": agent-manager's `unconfirmed` is one value,
 * this set is wider. Giving `unconfirmed` a pull request later means taking
 * it out of this set, never giving the set one: a value the portal does not
 * know stays read-only.
 */
export function isOwnershipUncertain(managed: string | undefined): boolean {
  switch (managed) {
    case undefined:
    case 'helmrelease':
    case 'gitops':
    case 'platform':
    case 'none':
    case 'unknown':
      return false;
    default:
      return true;
  }
}

/**
 * Why an agent whose ownership is uncertain (`isOwnershipUncertain`) is
 * read-only, in one sentence: for `unconfirmed`, that Flux may apply its
 * release but its Kustomization cannot confirm it; for a value this portal
 * does not know, just that. Absent for any other agent.
 */
export function ownershipUncertainReason(
  managed: string | undefined,
): string | undefined {
  if (!isOwnershipUncertain(managed)) {
    return undefined;
  }
  return managed === 'unconfirmed'
    ? 'Flux may apply its release, but the Flux Kustomization that the release’s labels name cannot confirm that, so it is read-only here.'
    : 'agent-manager reports an ownership that this portal does not know, so it is read-only here.';
}

/** What `get_agent` says about the release that owns the agent. */
export type AgentHelmReleaseRef = {
  name: string;
  namespace: string;
  ready: boolean | null;
  reason?: string;
  message?: string;
  chartVersion?: string;
  suspended: boolean;
  gitOpsOwned: boolean;
  /**
   * Why the release's Flux labels cannot be confirmed (`managed:
   * 'unconfirmed'`): the Kustomization they name is gone, has recorded no
   * inventory yet, or cannot be read. Absent otherwise.
   */
  gitOpsUnconfirmed?: string;
  deleting: boolean;
};

/**
 * `get_agent`: one agent as agent-manager reads it back — the fields the edit
 * form is pre-filled from, the skills as pinned (a git commit or an OCI
 * digest), the declared toolset, the Agent object's status and the HelmRelease
 * values (the chart contract). Mirrors `Agent` in `internal/agents/types.go`.
 */
export type AgentManagerAgent = {
  name: string;
  namespace: string;
  /** False while the release has not rendered the Agent object (yet). */
  exists: boolean;
  displayName?: string;
  description?: string;
  tags?: string[];
  modelConfig?: string;
  iconUrl?: string;
  systemMessage?: string;
  skills?: AgentSkillEntry[];
  /** The plugins as pinned (a git commit or an OCI digest). */
  plugins?: AgentPluginEntry[];
  /** The declared toolset; absent for an agent without one. */
  toolset?: string[];
  /** The kagent template's MCP bindings, as agent-manager has always reported them. */
  tools?: AgentToolBinding[];
  /**
   * The agent's tool list as stored, with its approval settings (tool
   * approval). Read through `agentToolListOf`,
   * which names the field once.
   */
  toolSettings?: unknown;
  /** The list's default approval setting; absent when unset. */
  defaultApproval?: string;
  /** The agent's grants that hold. */
  grants?: AgentApprovalGrant[];
  /**
   * The HelmRelease's `metadata.generation` as read: what a write's
   * `expectedGeneration` names on an agent-manager without `etag`. Read
   * through `agentPreconditionOf`.
   */
  generation?: number;
  /**
   * The release's opaque etag as read (giantswarm/agent-manager#705): what a
   * write's `etag` names, in place of `expectedGeneration`. Read through
   * `agentPreconditionOf`.
   */
  etag?: string;
  /** True when the agent's chart takes approval settings (`tools`, `default`). */
  approvalSettings?: boolean;
  /**
   * Whether the agent's settings are bound to its Sessions: `pending` until
   * the release ran its current generation (`approvalEnforced` is then
   * absent). Read through `approvalEnforcementOf`.
   */
  approvalEnforcement?: string;
  /**
   * False when agent-manager says the settings are not enforced (its
   * session binding is off); read through `approvalNotEnforced`.
   */
  approvalEnforced?: boolean;
  /** No toolset declared, muster bound: sees every tool the gateway exposes. */
  implicitFullAccess?: boolean;
  ready: boolean | null;
  /** The Harness that runs the agent (`spec.harnessRef.name`). */
  harness?: string;
  /** The extra HTTP(S) origins the agent may reach (`spec.egress`). */
  egress?: string[];
  /** The EgressPolicies of its namespace it picks (`spec.egressPolicyRefs`). */
  egressPolicyRefs?: string[];
  /**
   * The organization's own connectors it binds; absent from an
   * agent-manager that does not take them.
   */
  connectors?: string[];
  /** The agent's default workspace, `<namespace>/<name>`; absent, none. */
  defaultWorkspace?: string;
  status?: AgentObjectStatus;
  managed: AgentManagedBy;
  /** The installation's default agent (`get_info`'s `defaultAgent`). */
  default?: boolean;
  helmRelease?: AgentHelmReleaseRef;
  releaseWithheld?: string;
  /** The HelmRelease's inline values, when a release owns the agent. */
  values?: Record<string, unknown>;
};

/**
 * The platform's default agent waiting for a default model: platform-owned,
 * no ModelConfig of its own and not ready. agent-manager points it at the
 * default ModelConfig once one is marked, so the fix is adding a model.
 */
export function awaitsDefaultModel(
  agent:
    | Pick<AgentManagerAgent, 'default' | 'managed' | 'modelConfig' | 'ready'>
    | undefined,
): boolean {
  return (
    agent?.default === true &&
    agent.managed === 'platform' &&
    !agent.modelConfig &&
    agent.ready !== true
  );
}

/** `list_model_configs`: a ModelConfig an agent may reference. */
export type AgentManagerModelConfig = {
  name: string;
  namespace: string;
  provider?: string;
  model?: string;
  accepted: boolean | null;
  /** The ResolvedRefs condition (its key Secret found, say); null while unreported. */
  resolvedRefs?: boolean | null;
  credentialSecret?: string;
  credentialKey?: string;
  subscription?: boolean;
  /** The Accepted condition's message. */
  message?: string;
  managedBy?: string;
  /**
   * The namespace's default model, as agent-manager resolves it (in an
   * organization namespace, the organization's default): the one ModelConfig
   * marked as the default; none or several marked is no default. The portal
   * reads this field and never the annotation, whose key agent-manager owns.
   */
  default?: boolean;
  /**
   * The model's settings, which agent-manager 3.1.0 and later report: the
   * name people see, the token limit of an answer (absent: the provider's
   * default), and prompt caching (absent for a provider without it), with
   * its cache time while it is on.
   */
  displayName?: string;
  maxTokens?: number;
  promptCaching?: boolean;
  cacheTTL?: string;
};

/**
 * `get_info`'s capability for `tags` on create and update: where the agent
 * form offers tags.
 */
export const TAGS_CAPABILITY = 'tags';

/** Whether an installation's agent-manager takes tags. */
export function supportsTags(
  info: Pick<AgentManagerInfo, 'capabilities'> | undefined,
): boolean {
  return info?.capabilities?.[TAGS_CAPABILITY] === true;
}

/** `get_info`'s capability for `egressPolicyRefs` and `list_egress_policies`. */
export const EGRESS_POLICIES_CAPABILITY = 'egressPolicies';

/**
 * One origin of an EgressPolicy. `credentialHeader` names the request header
 * the egress gateway fills from the policy's credential. `credentialSecret`
 * and `credentialKey` name the Secret and key it reads, never the value; an
 * agent-manager older than giantswarm/agent-manager#371 leaves them out.
 */
export type EgressDestination = {
  origin: string;
  credentialHeader?: string;
  credentialPrefix?: string;
  credentialSecret?: string;
  credentialKey?: string;
};

/** Where an EgressPolicy's credential comes from when it is no Secret. */
export type EgressCredentialProvider = {
  /** The provider's name as registered with the egress gateway. */
  name: string;
  /** The credential at that provider; muster's is `<provider App>/<git|api>`. */
  path: string;
};

export type OrganizationEgressPolicyRequest = {
  organization: string;
  public?: boolean;
  name: string;
  destinations: EgressDestination[];
  mode?: 'commit';
  requestId: string;
} & (
  | { create: true; expectedDestinations?: never }
  | { create?: never; expectedDestinations: EgressDestination[] }
);

/** `list_egress_policies`: an EgressPolicy an agent of its namespace may pick. */
export type AgentManagerEgressPolicy = {
  name: string;
  namespace: string;
  destinations: (EgressDestination & {
    credentialProvider?: EgressCredentialProvider;
    /** The credential under a path prefix, instead of the destination's. */
    overrides?: {
      pathPrefix: string;
      credentialProvider?: EgressCredentialProvider;
    }[];
  })[];
  managedBy?: string;
};

/**
 * `update_agent` (and `validate_agent` with `update: true`): a partial change.
 * Only the fields present change; an empty string clears a field back to the
 * chart's default; `skills`, `plugins` and `toolset` replace their whole list;
 * `refreshSkills` re-pins every git skill and plugin to its repository's
 * default-branch head and changes nothing else. The portal never sends `force`.
 */
export type AgentUpdate = {
  namespace: string;
  name: string;
  displayName?: string;
  description?: string;
  /** Replaces the whole list; an empty list clears it. */
  tags?: string[];
  systemMessage?: string;
  modelConfig?: string;
  iconUrl?: string;
  skills?: AgentSkillEntry[];
  /** Replaces the whole list; an empty list clears it. */
  plugins?: AgentPluginEntry[];
  toolset?: string[];
  /**
   * The tool list with its settings, in place of `toolset` where
   * agent-manager takes it (`update_agent_access`); never a new `Allow`
   * over a connector's `Ask`.
   */
  tools?: AgentToolEntry[];
  /**
   * The release's generation the update was composed from: agent-manager
   * refuses the write with a `conflict` when the release moved since. Sent
   * only to an agent-manager that reports no `etag`.
   */
  expectedGeneration?: number;
  /**
   * The release's etag the update was composed from: agent-manager refuses
   * the write with a `conflict` when the release moved since.
   */
  etag?: string;
  /** Replaces the whole list; an empty list clears it. */
  egress?: string[];
  /** Replaces the whole list; an empty list clears it. */
  egressPolicyRefs?: string[];
  /** Replaces the whole list; an empty list removes every connector. */
  connectors?: string[];
  /** `<namespace>/<name>`; `""` removes the default. */
  defaultWorkspace?: string;
  refreshSkills?: boolean;
  /**
   * Moves the agent to another Harness of its namespace after the checks a
   * create on it runs; `""` selects the platform Harness. Sessions keep the
   * revision they started on.
   */
  harness?: string;
};

/**
 * `update_agent`: the values before and after, the dotted paths that changed
 * (empty when the release was already in the requested state and nothing was
 * written), and the manifests as applied.
 */
export type UpdateAgentResult = {
  agent: AgentManagerAgent;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  changed: string[];
  manifests: AgentManifests;
  /** The authenticated caller the write ran as. */
  requestedBy?: string;
  /** The approval grants the save removed (tool approval). */
  dropped?: DroppedApprovalGrant[];
  /**
   * False when muster was not told about the dropped grants yet: running
   * Sessions keep them until agent-manager's retry lands.
   */
  sessionsUpdated?: boolean;
  /** What agent-manager could not finish, in its words. */
  warnings?: string[];
  /**
   * Set by the portal's client, not agent-manager: the last write carried a
   * precondition, so a write after it must carry one too.
   */
  conditioned?: boolean;
};

/**
 * The fields `update_agent` takes from an agent-manager with tool approval:
 * what an agent is. Everything else an update carries is what it can reach,
 * which `update_agent_access` takes.
 */
export const DESCRIBING_UPDATE_FIELDS = [
  'displayName',
  'description',
  'tags',
  'systemMessage',
  'modelConfig',
  'iconUrl',
] as const;

/**
 * An update split for an agent-manager with tool approval: `describe` for
 * `update_agent`, `access` for `update_agent_access`; each only when it
 * carries a field.
 */
export function splitAgentUpdate(update: AgentUpdate): {
  describe?: AgentUpdate;
  access?: AgentUpdate;
} {
  const identity = { namespace: update.namespace, name: update.name };
  const describe: AgentUpdate = { ...identity };
  const access: AgentUpdate = { ...identity };
  for (const [key, value] of Object.entries(update)) {
    if (
      key === 'namespace' ||
      key === 'name' ||
      key === 'expectedGeneration' ||
      key === 'etag' ||
      value === undefined
    ) {
      continue;
    }
    const target = (DESCRIBING_UPDATE_FIELDS as readonly string[]).includes(key)
      ? describe
      : access;
    (target as Record<string, unknown>)[key] = value;
  }
  const carries = (part: AgentUpdate) => Object.keys(part).length > 2;
  return {
    ...(carries(describe) && { describe }),
    ...(carries(access) && { access }),
  };
}

/**
 * `update_agent` with `mode: commit` and `dryRun`: the merged values as
 * `update_agent` reports them, plus the pull request it would open (whose
 * files carry their full content on a dry run).
 */
export type UpdateAgentCommitDryRun = UpdateAgentResult & CommitAgentResult;

/**
 * `delete_agent`: what went. The shared per-namespace `OCIRepository` of the
 * chart stays while another release references it (or the check could not be
 * made) — `ociRepositoryKept` is agent-manager's reason. Nothing renders it, or
 * `requestedBy`: the reason names every other release in the namespace and the
 * caller is the reader (see the toast rule in `docs/ui.md`).
 */
export type DeleteAgentResult = {
  /** The approval grants the delete removed (tool approval). */
  dropped?: DroppedApprovalGrant[];
  name: string;
  namespace: string;
  helmReleaseDeleted: boolean;
  agentDeleted?: boolean;
  remoteMcpServerDeleted?: boolean;
  ociRepositoryDeleted: boolean;
  ociRepositoryKept?: string;
  requestedBy?: string;
};

/**
 * A write's precondition: the release's `etag` as read, or, from an
 * agent-manager that reports none (before giantswarm/agent-manager#705), its
 * generation as `expectedGeneration`. Never both.
 */
export type AgentWritePrecondition =
  | { etag: string; expectedGeneration?: never }
  | { expectedGeneration: number; etag?: never };

/**
 * The precondition of a write composed from what `get_agent` (or a write's
 * answer) reports: its `etag`, else its generation; undefined from an
 * agent-manager that reports neither (then no precondition is sent).
 */
export function agentPreconditionOf(
  agent: Pick<AgentManagerAgent, 'generation' | 'etag'> | undefined,
): AgentWritePrecondition | undefined {
  if (typeof agent?.etag === 'string' && agent.etag !== '') {
    return { etag: agent.etag };
  }
  if (typeof agent?.generation === 'number') {
    return { expectedGeneration: agent.generation };
  }
  return undefined;
}

/** The precondition a write's arguments carry, if any. */
export function preconditionOf(args: {
  etag?: string;
  expectedGeneration?: number;
}): AgentWritePrecondition | undefined {
  if (args.etag !== undefined) {
    return { etag: args.etag };
  }
  if (args.expectedGeneration !== undefined) {
    return { expectedGeneration: args.expectedGeneration };
  }
  return undefined;
}

/** A write's arguments without their precondition. */
export function withoutPrecondition<
  T extends { etag?: string; expectedGeneration?: number },
>(args: T): Omit<T, 'etag' | 'expectedGeneration'> {
  const { etag: _etag, expectedGeneration: _generation, ...rest } = args;
  return rest;
}

/** How the pages head a stale-write conflict ({@link isStaleWriteConflict}). */
export const STALE_AGENT_TITLE = 'This agent changed since you opened it';

/**
 * A write's refusal as a dialog says it: a stale etag or generation in one
 * sentence whatever its wording, with what to do again (`retry`); anything
 * else in agent-manager's words.
 */
export function agentWriteRefusalMessage(
  failure: { code?: AgentManagerErrorCode; message: string },
  retry: string,
): string {
  return isStaleWriteConflict(failure)
    ? `${STALE_AGENT_TITLE}. Nothing was changed. Close this dialog, reload the agent and ${retry} again.`
    : failure.message;
}

/**
 * The refusal of a chained write whose predecessor named no version of the
 * agent; worded so the pages read it as the stale-write conflict
 * ({@link isStaleWriteConflict}).
 */
export const UNVERSIONED_WRITE =
  'The agent may have changed since the write before, which named no version of it, so the rest was not written over a possible change by someone else. Reload the agent and make the rest of the change again.';

/**
 * The reason a message about part of a change quotes for the part refused: a
 * stale etag or generation in one sentence whatever its wording (still read
 * as stale by {@link isStaleWriteConflict}); anything else in
 * agent-manager's words.
 */
export function refusalReason(failure: {
  code?: AgentManagerErrorCode;
  message: string;
}): string {
  return isStaleWriteConflict(failure) && failure.message !== UNVERSIONED_WRITE
    ? `${STALE_AGENT_TITLE}: someone changed it since it was read.`
    : failure.message;
}

/**
 * Whether a refusal is agent-manager's stale-write `conflict`: the agent
 * changed since the form read it, by a stale `expectedGeneration` or a stale
 * `etag` (whose refusal is the Kubernetes "the object has been modified").
 * Matched on the refusals' own sentences, never a bare word: an agent or
 * release name such as `etag-reader` appears in other conflicts too (a
 * release file missing from agent-manager's directory).
 */
export function isStaleWriteConflict(
  failure: { code?: AgentManagerErrorCode; message: string } | undefined,
): boolean {
  return (
    failure?.code === 'conflict' &&
    /changed since|expectedGeneration \d|the object has been modified/.test(
      failure.message,
    )
  );
}

/**
 * agent-manager's refusal of approval settings for an agent whose
 * namespace's chart source serves a chart without them: the chart it names,
 * or undefined for any other refusal. The test pins agent-manager's wording.
 */
export function noApprovalChartRefusal(
  failure: { code?: AgentManagerErrorCode; message: string } | undefined,
): { chart: string } | undefined {
  if (failure?.code !== 'unsupported') {
    return undefined;
  }
  const match = failure.message.match(
    /the agent chart (.+?) has no tool approval settings/,
  );
  return match ? { chart: match[1] } : undefined;
}

/**
 * What an approval refusal after the rest of an edit landed begins with
 * (`useUpdateAgent`): the tool list and every other change were written, only
 * the approval settings were not.
 */
export const APPROVAL_AFTER_SAVE_PREFIX =
  'Saved: every other change, the tool list included.';

/**
 * Whether a refusal of the approval settings came after the rest of the edit
 * landed, so the agent is changed and only the settings are missing.
 */
export function approvalRefusedAfterSave(
  failure: { message: string } | undefined,
): boolean {
  return failure?.message.startsWith(APPROVAL_AFTER_SAVE_PREFIX) ?? false;
}

/**
 * Whether a refusal came after an earlier write of the same save landed: the
 * client's split update (`PartialAgentWriteError`) and the approval write
 * after an update both begin with what was saved.
 */
export function savedBeforeRefusal(
  failure: { message: string } | undefined,
): boolean {
  return failure?.message.startsWith('Saved:') ?? false;
}
