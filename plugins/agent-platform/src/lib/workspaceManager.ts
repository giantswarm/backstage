/**
 * workspace-manager's tool contract, as the portal calls it through muster.
 *
 * workspace-manager manages workspaces: the sources an agent Session works on
 * (one owner on one provider instance each, selected by name, language and
 * topics), synced into bare mirrors on the workspace's one read-write-many
 * volume, with a directory per Session on it. It checks on every call that the
 * caller is a member of the workspace's Organization; `authorize_workspace`
 * checks, with the provider App token muster attaches for the person, that
 * they read every repository before a Session starts. The person grants that
 * App in muster, never in the manager. It speaks MCP only; the portal reaches
 * it as the signed-in person through the installation's muster, where its
 * tools appear as `x_workspace-manager_<tool>`. The shapes here mirror
 * `internal/api` of giantswarm/workspace-manager.
 */

import {
  looksNotConnected,
  WORKSPACE_MANAGER_REFUSALS,
  WORKSPACE_MANAGER_SERVER,
} from '@giantswarm/backstage-plugin-gs-common';
import {
  providerAppGrantsOf,
  providerAppSignIn,
} from '@giantswarm/backstage-plugin-muster-react';

/** The MCPServer name muster registers workspace-manager under. */
export { WORKSPACE_MANAGER_SERVER };

/** The tools this plugin calls, by their workspace-manager name. */
export const WORKSPACE_MANAGER_TOOLS = {
  listWorkspaces: 'list_workspaces',
  getWorkspace: 'get_workspace',
  createWorkspace: 'create_workspace',
  updateWorkspace: 'update_workspace',
  deleteWorkspace: 'delete_workspace',
  syncWorkspace: 'sync_workspace',
  listRepositories: 'list_repositories',
  previewWorkspace: 'preview_workspace',
  authorizeWorkspace: 'authorize_workspace',
  listProviders: 'list_providers',
  listOwners: 'list_owners',
} as const;

export type WorkspaceManagerTool =
  (typeof WORKSPACE_MANAGER_TOOLS)[keyof typeof WORKSPACE_MANAGER_TOOLS];

/** `x_<server>_<tool>`: how muster exposes an aggregated server's tool. */
export function workspaceManagerToolName(tool: WorkspaceManagerTool): string {
  return `x_${WORKSPACE_MANAGER_SERVER}_${tool}`;
}

/** How a topic filter combines its topics: any (the default) or all. */
export type TopicMatch = 'any' | 'all';

/** The filters of a source; a repository matches every filter set. */
export type WorkspaceFilters = {
  /** Repositories whose primary language is any of these. */
  languages?: string[];
  topics?: { match?: TopicMatch; names: string[] };
};

/**
 * One owner on one provider instance, with at least one selector: repositories
 * by name (which count even when archived or a fork), or the filters.
 */
export type WorkspaceSource = {
  /** The provider instance's name, as `list_providers` shows it. */
  provider: string;
  /** The account on the provider: an organization or a user. */
  owner: string;
  repositories?: string[];
  filters?: WorkspaceFilters;
  /** Repositories the filters would otherwise select. */
  exclude?: string[];
  includeArchived?: boolean;
  includeForks?: boolean;
};

/** The volume's sizing overrides, as Kubernetes quantities (`8Gi`). */
export type WorkspaceSizing = {
  /** Replaces the computed headroom when larger. */
  headroom?: string;
  /** The smallest size the volume gets. */
  minimum?: string;
};

/**
 * What started a sync cycle. `cleanup`: a cleanup-only cycle at a Session
 * directory's cleanup date. `schedule`: the removed sync schedule; no cycle
 * starts with it any more, but a last sync recorded before workspace-manager
 * dropped the schedule may still carry it.
 */
export type SyncTrigger =
  | 'change'
  | 'request'
  | 'retry'
  | 'cleanup'
  | 'deletion'
  | 'sessionDeleted'
  | 'schedule';

/** The last sync cycle's outcome. */
export type LastSync = {
  time: string;
  result: 'Succeeded' | 'Failed' | 'NoChange';
  trigger?: SyncTrigger;
  /** The sync Job the cycle ran; absent for a cycle that ran none. */
  job?: string;
  message?: string;
};

/** The sync Job running now. */
export type ActiveSync = {
  job: string;
  startedAt: string;
  trigger?: SyncTrigger;
};

/** A `sync_workspace` request the controller has not taken up yet. */
export type SyncRequest = {
  requestedAt: string;
  requestedBy?: string;
};

/** The workspace's one volume, by its claim and its CSI handle once bound. */
export type WorkspaceVolume = {
  claimName?: string;
  driver?: string;
  /** The handle a Session's volume reference names. */
  handle?: string;
  /** Why there is no CSI handle yet. */
  pending?: string;
};

export type WorkspaceCondition = {
  type: string;
  status: string;
  reason?: string;
  message?: string;
};

export type WorkspaceVersion = {
  /** Opaque version of the spec, unchanged by status updates. */
  etag?: string;
  /** Fallback for managers without etags. */
  resourceVersion?: string;
};

/** A workspace as `list_workspaces` and the writes return it. */
export type Workspace = WorkspaceVersion & {
  name: string;
  /** The Organization the workspace belongs to, for good. */
  organization: string;
  sources: WorkspaceSource[];
  sizing?: WorkspaceSizing;
  createdAt: string;
  /** Being deleted: no new Session starts on it. */
  deleting?: boolean;
  lastSync?: LastSync;
  activeSync?: ActiveSync;
  syncRequest?: SyncRequest;
  /** The number of repositories the last sync resolved. */
  repositories: number;
  volume?: WorkspaceVolume;
  /** What the volume needs and has, where its StorageClass provisions a size. */
  neededSize?: string;
  volumeSize?: string;
  /** The number of Session directories on the volume. */
  sessions: number;
  /**
   * What the volume stores, mirrors and Session directories, measured at the
   * last sync; absent before the first, and from a manager that predates it.
   */
  storedBytes?: number;
  /** The share's size before the last sync grew it; absent when it did not. */
  grewFrom?: string;
  conditions?: WorkspaceCondition[];
};

/** One repository on the volume, as the last sync measured it. */
export type WorkspaceMirror = {
  provider: string;
  /** `<owner>/<name>`. */
  repository: string;
  defaultBranch?: string;
  /** The head commit the mirror holds. */
  head?: string;
  pushedAt: string;
  sizeBytes: number;
  /** Left the selection; the mirror stays while a Session borrows from it. */
  droppedAt?: string;
};

/** What the volume stores, measured at the last sync. */
export type WorkspaceStorage = {
  mirrorsBytes: number;
  sessionsBytes: number;
  neededSize?: string;
  volumeSize?: string;
};

/** One Session's directory on the volume. */
export type SessionDirectory = {
  /** The Session's id; name, creator and lastTurn are kagent's. */
  session: string;
  name?: string;
  creator?: string;
  lastTurn?: string;
  /** A directory whose Session kagent does not list. */
  unknown?: boolean;
  sizeBytes: number;
  /** When the directory is deleted. */
  cleanupAfter?: string;
  /** Why the last sync could neither measure nor delete it. */
  error?: string;
};

/**
 * `list_workspaces`: the workspaces of the caller's Organizations, and those
 * Organizations, with or without a workspace (workspace-manager 0.8.0 and
 * later; from an older manager, the workspaces' own Organizations).
 */
export type WorkspaceList = {
  workspaces: Workspace[];
  /** The caller's member Organizations, sorted. */
  organizations: string[];
};

/** `get_workspace`: the workspace with its mirrors, storage and Sessions. */
export type WorkspaceDetail = {
  workspace: Workspace;
  /** Empty before the first sync. */
  mirrors: WorkspaceMirror[];
  storage: WorkspaceStorage;
  sessionDirectories: SessionDirectory[];
};

export type CreateWorkspaceInput = {
  /** Lower-case letters, digits and '-', unique in the installation. */
  name: string;
  /** The caller must be a member. */
  organization: string;
  sources: WorkspaceSource[];
  sizing?: WorkspaceSizing;
};

export type UpdateWorkspaceInput = WorkspaceVersion & {
  name: string;
  /** Replace the current sources. */
  sources: WorkspaceSource[];
  /** Kept when omitted; `{}` clears the overrides. */
  sizing?: WorkspaceSizing;
};

/** `delete_workspace`: the Sessions that still have a directory on it. */
export type DeleteWorkspaceResult = {
  workspace: string;
  sessions: string[];
};

/** `sync_workspace`: the request, and the sync Job it waits behind. */
export type SyncWorkspaceResult = {
  workspace: string;
  requestedAt: string;
  requestedBy?: string;
  activeSync?: ActiveSync;
};

/** One page of a long answer: from 1, 50 per page by default, 200 at most. */
export type PageInput = {
  page?: number;
  pageSize?: number;
};

export type ListRepositoriesInput = PageInput & {
  /** The Organization whose workspace is edited; the caller must be a member. */
  organization: string;
  provider: string;
  owner: string;
  /** Repositories whose name contains this, ignoring case. */
  search?: string;
  languages?: string[];
  topics?: string[];
  /** true: only archived; false: none; omitted: both. */
  archived?: boolean;
  /** true: only forks; false: none; omitted: both. */
  fork?: boolean;
};

/** One repository as its provider lists it. */
export type ProviderRepository = {
  name: string;
  language?: string;
  topics: string[];
  archived?: boolean;
  fork?: boolean;
  lastPush: string;
  sizeKiB: number;
};

/** `list_repositories`: one page of an owner's repositories, for the picker. */
export type RepositoriesPage = {
  provider: string;
  owner: string;
  /** The repositories matching the search and filters. */
  total: number;
  /** The owner's repositories. */
  ownerTotal: number;
  page: number;
  pageSize: number;
  repositories: ProviderRepository[];
  /** Every language and topic the owner's repositories carry. */
  languages: string[];
  topics: string[];
  /**
   * How many of the owner's repositories carry each language and topic,
   * most used first; absent from a manager before facet counts.
   */
  languageCounts?: FacetCount[];
  topicCounts?: FacetCount[];
  /** How many of the owner's repositories carry any topic. */
  withTopics?: number;
};

/** A language or topic and how many repositories carry it. */
export type FacetCount = { name: string; count: number };

/** `list_owners`: the owners on a provider instance the person can pick from. */
export type ProviderOwner = {
  name: string;
  /** `organization`, `group`, `user`, … as the provider calls it. */
  kind: string;
};

/** `preview_workspace`: an existing workspace by name, or a draft. */
export type PreviewWorkspaceInput = PageInput &
  (
    | { workspace: string; search?: string }
    | {
        organization: string;
        sources: WorkspaceSource[];
        sizing?: WorkspaceSizing;
        search?: string;
      }
  );

/** One repository a selection holds now, and the selectors that take it. */
export type PreviewRepository = {
  provider: string;
  repository: string;
  language?: string;
  topics: string[];
  lastPush: string;
  sizeKiB: number;
  /** `name`, `language <l>`, `topic <t>`. */
  why: string[];
};

/** `preview_workspace`: what the selection holds now. */
export type WorkspacePreview = {
  workspace?: string;
  total: number;
  excluded: number;
  skippedArchived: number;
  skippedForks: number;
  providerSizeKiB: number;
  estimatedVolumeSize: string;
  /** The selected repositories matching the search. */
  matching: number;
  page: number;
  pageSize: number;
  repositories: PreviewRepository[];
};

/**
 * A provider instance, with whether the person granted its App in muster
 * (muster attached the App's token to the call).
 */
export type WorkspaceProvider = {
  name: string;
  kind: string;
  connected: boolean;
  /** How the person grants the App, while they have not; a sentence. */
  signIn?: string;
  /** The instance's host, e.g. `github.com`; absent from older managers. */
  host?: string;
  /** Who the person is on the instance once granted; absent from older managers. */
  login?: string;
};

/** GitHub Apps the person has yet to grant, as the sign-in prompt takes them. */
export function providersOfApps(apps: readonly string[]): WorkspaceProvider[] {
  return [...new Set(apps)].filter(Boolean).map(app => ({
    name: app,
    kind: 'github',
    connected: false,
    signIn: `core_auth_login app=${app}`,
  }));
}

const PROVIDER_KIND_NAMES: Record<string, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  gitea: 'Gitea',
  bitbucket: 'Bitbucket',
};

/**
 * A provider instance in the editor's Provider select: its kind and host
 * ("GitHub · github.com"), or its display name while the manager names no
 * host.
 */
export function providerOptionLabel(
  provider: Pick<WorkspaceProvider, 'name' | 'kind' | 'host'>,
): string {
  return provider.host
    ? `${providerKindName(provider.kind)} · ${provider.host}`
    : providerDisplayName(provider);
}

/** The signed-in line of a source: "Signed in to GitHub as octocat". */
export function signedInLine(
  provider: Pick<WorkspaceProvider, 'name' | 'kind' | 'login'>,
): string {
  const name = providerDisplayName(provider);
  return provider.login
    ? `Signed in to ${name} as ${provider.login}`
    : `Signed in to ${name}`;
}

/** A provider kind as the provider spells it ("GitHub"), else as given. */
export function providerKindName(kind: string): string {
  return PROVIDER_KIND_NAMES[kind.toLowerCase()] ?? kind;
}

/**
 * A provider instance as people read it: the kind's own spelling ("GitHub")
 * when the instance is named after its kind, else the instance's name with
 * that spelling ("github-enterprise (GitHub)").
 */
export function providerDisplayName(
  provider: Pick<WorkspaceProvider, 'name' | 'kind'>,
): string {
  const kind = providerKindName(provider.kind);
  if (
    !provider.name ||
    provider.name.toLowerCase() === provider.kind.toLowerCase()
  ) {
    return kind;
  }
  return kind ? `${provider.name} (${kind})` : provider.name;
}

/**
 * What muster signs the person in to for a provider, from the manager's
 * `signIn` sentence: the provider instance's own App (`… core_auth_login
 * app=<instance>`), or the server the manager is pinned to (`… core_auth_login
 * server=<server>`); undefined where the sentence names no grant the portal's
 * sign-in can start.
 */
export function providerSignInTarget(
  signIn?: string,
): { name: string; app: boolean } | undefined {
  // muster's App names are lower-case letters, digits and dashes; a server
  // name may hold dots, but never ends a sentence with one.
  const match = signIn?.match(
    /\bcore_auth_login (?:app=([a-z0-9-]+)|server=([\w.-]*\w))/,
  );
  if (!match) {
    return undefined;
  }
  return match[1]
    ? { name: match[1], app: true }
    : { name: match[2], app: false };
}

/** A provider whose App the person grants in muster before the workspace is theirs. */
export type ProviderConnect = {
  provider: string;
  /**
   * How, in a sentence: muster's `core_auth_login` for the provider the
   * manager is pinned to, or that muster holds no grant for this one.
   */
  signIn: string;
  /**
   * The muster App to grant, where muster named it in place of the manager's
   * answer: `provider` is then that App's name, not an instance's, until
   * {@link providerOfConnect} finds the instance.
   */
  app?: string;
};

/**
 * The provider instance of `list_providers` an entry asks to grant: for an
 * App muster named, the instance whose sign-in is that App's; otherwise the
 * instance of the entry's name. None where none matches: the card then
 * names the App alone, never another instance's kind or host.
 */
export function providerOfConnect(
  providers: readonly WorkspaceProvider[] | undefined,
  entry: ProviderConnect,
): WorkspaceProvider | undefined {
  if (entry.app === undefined) {
    return providers?.find(p => p.name === entry.provider);
  }
  return providers?.find(p => {
    const target = providerSignInTarget(p.signIn);
    return target?.app === true && target.name === entry.app;
  });
}

/**
 * `authorize_workspace`: may the person start a Session on the workspace?
 * Granted carries the grant, opaque to the portal, which `start_session`
 * takes; refused names the unreadable repositories or why the workspace cannot
 * be started on yet; connect_required names the providers to grant in muster
 * first.
 */
export type WorkspaceAuthorization = {
  workspace: string;
  outcome: 'granted' | 'refused' | 'connect_required';
  /** Why, for every outcome but granted. */
  reason?: string;
  grant?: string;
  expiresAt?: string;
  /** `<owner>/<name>`. */
  repositories?: string[];
  /** Pushed to since the last sync: fetched before the Session's first turn. */
  changed?: string[];
  unreadable?: string[];
  connect?: ProviderConnect[];
  /**
   * connect_required: `grant_required` and the Apps to grant, which muster
   * reads to answer its own `auth_required` error in place of this answer
   * (`classifyWorkspaceManagerError`).
   */
  status?: 'grant_required';
  apps?: string[];
};

/**
 * How a workspace-manager call failed:
 * `not_member` — the caller is not a member of the workspace's Organization
 * (workspace-manager's own check from the forwarded groups, or, once
 * workspaces live in the Organization's namespace, the Kubernetes permission
 * refusal); `refused` — the person cannot read the repositories named;
 * `not_connected` — the person has not granted the App of the provider
 * instances named in muster, each with how to sign in; `invalid` — the manager's validation
 * message; `not_found`, `already_exists`, `conflict` (changed since read);
 * `unavailable` — the installation's muster does not reach workspace-manager
 * for this person; `failed` — anything else, verbatim.
 */
export type WorkspaceManagerErrorKind =
  | 'not_member'
  | 'refused'
  | 'not_connected'
  | 'invalid'
  | 'not_found'
  | 'already_exists'
  | 'conflict'
  | 'unavailable'
  | 'failed';

/** A failed workspace-manager call, in the manager's own words. */
export class WorkspaceManagerError extends Error {
  readonly name = 'WorkspaceManagerError';
  constructor(
    readonly kind: WorkspaceManagerErrorKind,
    message: string,
    /** `refused`: the repositories the person cannot read. */
    readonly repositories: string[] = [],
    /** `not_connected`: the providers to grant, with how to sign in. */
    readonly connect: ProviderConnect[] = [],
    /** `cause`: what the tool call threw, muster's 401 with its reason. */
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/**
 * Classifies what a tool call threw: muster's answer that the call needs
 * the person's grant of provider Apps is `not_connected` with those Apps;
 * workspace-manager's refusals become {@link WorkspaceManagerError} of their
 * kind; muster's "not connected" answers (the tool missing from the person's
 * session) are `unavailable`; anything else is `failed`, verbatim.
 */
export function classifyWorkspaceManagerError(
  error: unknown,
): WorkspaceManagerError {
  if (error instanceof WorkspaceManagerError) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  // muster's answer in place of the manager's connect_required: the Apps to
  // grant, each signed in to as the manager's own answer names it.
  const apps = providerAppGrantsOf(error);
  if (apps) {
    return new WorkspaceManagerError(
      'not_connected',
      message,
      [],
      apps.map(({ app }) => ({
        provider: app,
        app,
        signIn: providerAppSignIn(app),
      })),
      { cause: error },
    );
  }
  // Shared with gs-node, which answers these refusals 4xx.
  const match = WORKSPACE_MANAGER_REFUSALS.find(([, pattern]) =>
    pattern.test(message),
  );
  if (match) {
    return new WorkspaceManagerError(match[0], message, [], [], {
      cause: error,
    });
  }
  if (looksNotConnected(message)) {
    return new WorkspaceManagerError('unavailable', message, [], [], {
      cause: error,
    });
  }
  return new WorkspaceManagerError('failed', message, [], [], {
    cause: error,
  });
}

/**
 * An `authorize_workspace` answer other than granted, as the error a Session
 * start shows: `not_connected` with the providers and how to sign in, or
 * `refused` with the unreadable repositories (none when the workspace cannot
 * be started on yet, the reason says why). `undefined` for a grant.
 */
export function authorizationError(
  authorization: WorkspaceAuthorization,
): WorkspaceManagerError | undefined {
  const reason =
    authorization.reason ?? `workspace ${authorization.workspace} refused`;
  switch (authorization.outcome) {
    case 'granted':
      return undefined;
    case 'connect_required':
      return new WorkspaceManagerError(
        'not_connected',
        reason,
        [],
        authorization.connect ?? [],
      );
    default:
      return new WorkspaceManagerError(
        'refused',
        reason,
        authorization.unreadable ?? [],
      );
  }
}
