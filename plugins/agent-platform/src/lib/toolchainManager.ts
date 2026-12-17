/**
 * toolchain-manager's tool contract, as the portal calls it through muster.
 *
 * A toolchain is a named set of tools (`go`, `node`) published as its own OCI
 * image, which a coding agent's Session mounts read-only at
 * `/opt/kagent/tools/<name>` beside its Harness. A toolchain source is a git
 * repository whose CI checks and publishes them; the installation offers the
 * toolchains of its approved sources. The toolchain-manager lists and
 * describes them, adds sources, writes a new toolchain's Dockerfile from
 * picked packages and opens it as a pull request, all as the person, reading
 * and writing the sources with the person's grant of its GitHub App, which
 * muster keeps and attaches to every call. It speaks MCP only; the portal
 * reaches it as the signed-in person through the installation's muster, where
 * its tools appear as `x_toolchain-manager_<tool>`. The shapes here mirror
 * `internal/api` of giantswarm/toolchain-manager.
 */

import type { WorkspaceProvider } from './workspaceManager';
import { looksNotConnected } from '@giantswarm/backstage-plugin-gs-common';

/** The MCPServer name muster registers the toolchain-manager under. */
export const TOOLCHAIN_MANAGER_SERVER = 'toolchain-manager';

/** The tools this plugin calls, by their toolchain-manager name. */
export const TOOLCHAIN_MANAGER_TOOLS = {
  listToolchains: 'list_toolchains',
  describeToolchain: 'describe_toolchain',
  listSources: 'list_sources',
  addSource: 'add_source',
  searchPackages: 'search_packages',
  addPackages: 'add_packages',
  createToolchain: 'create_toolchain',
  buildStatus: 'toolchain_build_status',
  deprecateToolchain: 'deprecate_toolchain',
} as const;

export type ToolchainManagerTool =
  (typeof TOOLCHAIN_MANAGER_TOOLS)[keyof typeof TOOLCHAIN_MANAGER_TOOLS];

/** `x_<server>_<tool>`: how muster exposes an aggregated server's tool. */
export function toolchainManagerToolName(tool: ToolchainManagerTool): string {
  return `x_${TOOLCHAIN_MANAGER_SERVER}_${tool}`;
}

/** The capability agent-manager's `get_info` reports when Sessions mount toolchains. */
export const TOOLCHAINS_CAPABILITY = 'toolchains';

/**
 * An agent's default toolchains, `name[@version]` each, comma-separated: what
 * its Sessions mount unless the person starting one changes them. agent-manager
 * keeps it on the agent's HelmRelease and `Agent`.
 */
export const DEFAULT_TOOLCHAINS_ANNOTATION =
  'agent-platform.giantswarm.io/default-toolchains';

/**
 * What a tool answers instead of its data while it cannot read as the person:
 * `grant_required` with the App muster asks them to grant, or
 * `install_required` (add_source) with where the App is installed.
 */
export type ToolchainAnswer = {
  status?: 'grant_required' | 'install_required' | string;
  apps?: string[];
  installURL?: string;
  message?: string;
};

/** A published toolchain of an offered source, at its newest version. */
type ToolchainDeprecation = { by: string; at?: string; reason?: string };

export type Toolchain = {
  name: string;
  source: string;
  repository: string;
  /** The newest published version, `vX.Y.Z`, or the one described. */
  version: string;
  /** That version's image, `<registry>/<name>:X.Y.Z`. */
  image: string;
  publishedAt?: string;
  releaseURL?: string;
  /** Every published version, newest first. */
  versions: string[];
  published?: { version: string; deprecated?: ToolchainDeprecation }[];
  deprecated?: ToolchainDeprecation;
};

/**
 * The page address's source (`?source=`): set only for a name two offered
 * sources publish, so the page describes the one the person opened.
 */
export const TOOLCHAIN_SOURCE_PARAM = 'source';

/** The names more than one offered source publishes. */
export function sharedToolchainNames(
  toolchains: readonly Toolchain[],
): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const { name } of toolchains) {
    (seen.has(name) ? shared : seen).add(name);
  }
  return shared;
}

/** The shared-identity note's clauses (`SharedIdentityNote`). */
export const TOOLCHAINS_BLOCKED = 'Toolchains cannot be used';
export const TOOLCHAINS_VIA =
  'Toolchains are read and created through the toolchain-manager';

/** An offered source whose toolchains could not be read as the person. */
export type UnreachableSource = {
  source: string;
  repository: string;
  reason: string;
};

export type ToolchainList = ToolchainAnswer & {
  toolchains: Toolchain[];
  unreachable?: UnreachableSource[];
};

/** A declared tool: its command and the command that prints its version. */
export type ToolchainTool = { name: string; version: string };

/** One published version and what its image declares. */
export type ToolchainDescription = Toolchain & {
  harnesses: string[];
  tools: ToolchainTool[];
  packages?: Record<string, string>;
  binaries?: Record<string, string>;
  egress?: string[];
  /** The manager wrote its Dockerfile; else it is hand-written. */
  written: boolean;
  dockerfile: string;
};

export type ToolchainDescribeResult = ToolchainAnswer & {
  toolchain?: ToolchainDescription;
};

export type DeprecateToolchainInput = {
  source: string;
  name: string;
  version?: string;
  reason?: string;
};

export type DeprecateToolchainResult = ToolchainAnswer & {
  deprecated: boolean;
  changed: boolean;
};

/** A toolchain source: configured, or added by a person. */
export type ToolchainSource = {
  name: string;
  repository: string;
  url: string;
  registry: string;
  slackChannel?: string;
  origin: string;
  /** `Approved`, or `Pending` until an installation owner approves it. */
  phase: string;
  /** The installation offers its contract-checked toolchains. */
  offered: boolean;
  addedBy?: string;
  addedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
};

export type ToolchainSourceList = ToolchainAnswer & {
  sources: ToolchainSource[];
};

export type AddSourceInput = {
  repository: string;
  registry: string;
  slackChannel: string;
};

export type AddSourceResult = ToolchainAnswer & { source?: ToolchainSource };

/** A package of a package source, its version on each branch. */
export type ToolchainPackage = {
  name: string;
  description?: string;
  url?: string;
  versions: Record<string, string>;
};

export type PackageSearch = ToolchainAnswer & {
  source: string;
  branches: string[];
  packages: ToolchainPackage[];
};

/** The Dockerfile `add_packages` wrote, to pass on to `create_toolchain`. */
export type WrittenToolchain = {
  toolchain: string;
  path: string;
  dockerfile: string;
};

export type CreatedToolchain = {
  toolchain: string;
  source: string;
  repository: string;
  pull: number;
  pullURL: string;
  branch: string;
};

export type CreateToolchainResult = ToolchainAnswer & {
  created?: CreatedToolchain;
};

/** The build states of a toolchain's pull request, in order. */
export type ToolchainBuildState =
  | 'queued'
  | 'checking'
  | 'checked'
  | 'building'
  | 'published'
  | 'failed'
  | 'unreleased'
  | 'closed';

export type ToolchainBuild = {
  toolchain: string;
  source: string;
  repository: string;
  state: ToolchainBuildState;
  pull?: number;
  pullURL?: string;
  log?: string;
  jobs?: { name: string; state: string; url?: string }[];
  version?: string;
  image?: string;
  releaseURL?: string;
};

export type BuildStatusResult = ToolchainAnswer & { build?: ToolchainBuild };

/** A build that no longer moves on its own. */
export function isFinalBuildState(state: ToolchainBuildState): boolean {
  return (
    state === 'published' ||
    state === 'failed' ||
    state === 'unreleased' ||
    state === 'closed'
  );
}

/** A build state as the create page says it. */
export const BUILD_STATE_LABEL: Record<ToolchainBuildState, string> = {
  queued: 'Queued: no check has started',
  checking: 'Checking: the toolchain contract runs',
  checked: 'Checked: waiting for the pull request to be merged',
  building: 'Building: merged, the release runs',
  published: 'Published',
  failed: 'Failed',
  unreleased: 'Merged without a release',
  closed: 'Closed without a merge',
};

/**
 * The muster Apps the answer asks the person to grant, each as the provider
 * the shared sign-in prompt takes; none unless the answer is
 * `grant_required`.
 */
export function grantProviders(
  answer: ToolchainAnswer | undefined,
): WorkspaceProvider[] {
  if (answer?.status !== 'grant_required') {
    return [];
  }
  return [...new Set(answer.apps ?? [])].filter(Boolean).map(app => ({
    name: app,
    kind: 'github',
    connected: false,
    signIn: `core_auth_login app=${app}`,
  }));
}

/** `v0.2.0` as the version a Session names: the image's tag, `0.2.0`. */
export function imageTag(version: string): string {
  return version.replace(/^v/, '');
}

/** A toolchain a Session mounts: its name and version, `latest` without one. */
export type ToolchainPick = { name: string; version?: string };

/** `go@0.1.0`, or `go` for its latest: how `start_session` names a toolchain. */
export function toolchainEntry({ name, version }: ToolchainPick): string {
  return version ? `${name}@${imageTag(version)}` : name;
}

/** `go@0.1.0` → `{name: 'go', version: '0.1.0'}`; `latest` is no version. */
export function parseToolchainEntry(entry: string): ToolchainPick {
  const [name, version] = entry.trim().split('@', 2);
  return version && version !== 'latest' ? { name, version } : { name };
}

/** An agent's default toolchains, read off its annotation. */
export function defaultToolchainsOf(
  annotation: string | undefined,
): ToolchainPick[] {
  return (annotation ?? '')
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean)
    .map(parseToolchainEntry);
}

/** "go 0.1.0", "node latest": one toolchain as people read it. */
export function toolchainLabel(pick: ToolchainPick): string {
  return `${pick.name} ${pick.version ? imageTag(pick.version) : 'latest'}`;
}

/**
 * What the new-session composer knows of an installation's toolchains:
 * `loading` until agent-manager and the toolchain list have answered;
 * `unsupported` where agent-manager mounts no toolchains; `unreadable` where
 * the list cannot be read (toolchain-manager missing, a failed read, a grant
 * still to give); `listed`, with the toolchains it lists.
 */
export type ToolchainOffer = {
  installation: string;
  status: 'loading' | 'unsupported' | 'unreadable' | 'listed';
  toolchains: readonly Toolchain[];
};

/** Whether the toolchains list a pick: its name, and its version where one is pinned. */
export function offersPick(
  toolchains: readonly Toolchain[],
  pick: ToolchainPick,
): boolean {
  return toolchains.some(
    toolchain =>
      toolchain.name === pick.name &&
      (!pick.version ||
        toolchain.versions.some(
          version => imageTag(version) === imageTag(pick.version!),
        )),
  );
}

/** A person's choice of toolchains for the agent now selected (`carryToolchains`). */
export type CarriedToolchains = {
  /** What the session mounts; `undefined` for the agent's defaults. */
  picks: ToolchainPick[] | undefined;
  /** The picks the installation does not list, left out of `picks`. */
  dropped: ToolchainPick[];
  /** The installation has not answered yet: a start waits for it. */
  pending: boolean;
  /**
   * Why the choice does not apply and the agent's defaults do: the list
   * cannot be read, or the installation lists no toolchains.
   */
  notApplied?: 'unreadable' | 'none';
};

/**
 * A person's choice of toolchains, made on any installation, for the agent
 * now selected: only the picks its installation lists, never something else
 * in their place. Without a choice, where agent-manager mounts no
 * toolchains, where the list cannot be read and where it lists none, the
 * agent's defaults apply (`picks` is `undefined`). Until the installation has
 * answered, the choice is `pending`.
 */
export function carryToolchains(
  choice: readonly ToolchainPick[] | undefined,
  installation: string,
  offer: ToolchainOffer | undefined,
): CarriedToolchains {
  if (!choice) {
    return { picks: undefined, dropped: [], pending: false };
  }
  if (offer?.installation !== installation || offer.status === 'loading') {
    return { picks: undefined, dropped: [], pending: true };
  }
  if (offer.status === 'unsupported') {
    return { picks: undefined, dropped: [], pending: false };
  }
  if (offer.status === 'unreadable') {
    return {
      picks: undefined,
      dropped: [],
      pending: false,
      notApplied: 'unreadable',
    };
  }
  if (offer.toolchains.length === 0) {
    return {
      picks: undefined,
      dropped: [],
      pending: false,
      notApplied: 'none',
    };
  }
  return {
    picks: choice.filter(pick => offersPick(offer.toolchains, pick)),
    dropped: choice.filter(pick => !offersPick(offer.toolchains, pick)),
    pending: false,
  };
}

/**
 * The choice after the person changed the picks on an installation that
 * lists `toolchains`: their new picks, and the earlier picks it does not
 * list, which they could not see there and which apply again elsewhere.
 * A new pick of a name replaces every earlier pick of it.
 */
export function mergeToolchainChoice(
  choice: readonly ToolchainPick[] | undefined,
  toolchains: readonly Toolchain[],
  next: readonly ToolchainPick[],
): ToolchainPick[] {
  const unseen = (choice ?? []).filter(
    pick =>
      !offersPick(toolchains, pick) &&
      !next.some(other => other.name === pick.name),
  );
  return [...unseen, ...next].sort((a, b) => a.name.localeCompare(b.name));
}

export type ToolchainManagerErrorKind = 'unavailable' | 'failed';

/** A toolchain-manager call that failed, by kind. */
export class ToolchainManagerError extends Error {
  readonly name = 'ToolchainManagerError';
  constructor(
    readonly kind: ToolchainManagerErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/**
 * What a tool call threw: muster's "not connected" answers (the tool missing
 * from the person's session) are `unavailable`; anything else is `failed`,
 * verbatim.
 */
export function classifyToolchainManagerError(
  error: unknown,
): ToolchainManagerError {
  if (error instanceof ToolchainManagerError) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new ToolchainManagerError(
    looksNotConnected(message) ? 'unavailable' : 'failed',
    message,
    { cause: error },
  );
}
