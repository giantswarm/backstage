import {
  DAY,
  MINUTE,
  each,
  hex,
  isoAgo,
  type BuilderContext,
  type BuilderSettings,
  AGENT_SHOWS,
  type FixtureAgent,
  type FixtureInstallation,
  type FixtureOrganization,
  type FixtureShows,
} from './builders';
import { createNamer, fixtureSentence } from './names';
import { createRandom, hashOf } from './random';

/**
 * The builders of what the platform managers serve: workspace-manager's
 * providers, owners, repositories and workspaces, toolchain-manager's sources
 * and toolchains, and skill-manager's skill repositories.
 */

/**
 * A provider instance workspace-manager reads repositories from, and whether
 * the person granted its App in muster.
 */
export type FixtureProvider = {
  name: string;
  kind: string;
  host: string;
  connected: boolean;
};

/**
 * The provider instances of every installation: one the person granted and
 * one they have not, so a workspace on it needs their sign-in first.
 */
export const FIXTURE_PROVIDERS: readonly FixtureProvider[] = [
  {
    name: 'github',
    kind: 'github',
    host: 'github.example.com',
    connected: true,
  },
  {
    name: 'code-example',
    kind: 'gitlab',
    host: 'code.example.com',
    connected: false,
  },
];

/** An account on a provider instance whose repositories a workspace selects. */
export type FixtureRepositoryOwner = {
  provider: string;
  name: string;
  kind: 'organization' | 'group' | 'user';
};

/** A repository of an owner, as its provider lists it. */
export type FixtureRepository = {
  provider: string;
  owner: string;
  name: string;
  language?: string;
  topics: string[];
  archived: boolean;
  fork: boolean;
  /** Whether the person can read it; a workspace selecting one is refused. */
  readable: boolean;
  sizeKiB: number;
  /** RFC 3339. */
  pushedAt: string;
};

/**
 * A workspace's state: `synced` by its last sync, `syncing` while a sync
 * runs, `failed` when its last sync failed, `pending` before its first sync,
 * `deleting` once deleted, while Session directories remain on it.
 */
export const WORKSPACE_STATES = [
  'synced',
  'syncing',
  'failed',
  'pending',
  'deleting',
] as const;
export type WorkspaceState = (typeof WORKSPACE_STATES)[number];

/**
 * One owner on one provider instance, and how the workspace selects from it:
 * the shape of workspace-manager's source, so the fixtures serve it as it is.
 */
export type FixtureWorkspaceSource = {
  provider: string;
  owner: string;
  repositories?: string[];
  filters?: {
    languages?: string[];
    topics?: { match?: 'any' | 'all'; names: string[] };
  };
  exclude?: string[];
  includeArchived?: boolean;
  includeForks?: boolean;
};

/**
 * The organizations the person has workspaces in, and may create one in:
 * the ready ones they are a member of.
 */
export function isWorkspaceOrganization(
  organization: Pick<FixtureOrganization, 'state' | 'role'>,
): boolean {
  return organization.state === 'ready' && organization.role !== 'none';
}

export type FixtureWorkspace = FixtureShows & {
  installation: string;
  /** The organization the workspace belongs to, by name. */
  organization: string;
  name: string;
  state: WorkspaceState;
  sources: FixtureWorkspaceSource[];
  /** RFC 3339. */
  createdAt: string;
  /** When the last sync ran; absent before the first. */
  lastSyncAt?: string;
};

/**
 * A toolchain source's state: `offered` once approved, `pending` until an
 * installation owner approves it, `unreachable` when it is offered but its
 * toolchains cannot be read as the person.
 */
export const TOOLCHAIN_SOURCE_STATES = [
  'offered',
  'offered',
  'pending',
  'unreachable',
] as const;
export type ToolchainSourceState = (typeof TOOLCHAIN_SOURCE_STATES)[number];

export type FixtureToolchainSource = FixtureShows & {
  installation: string;
  name: string;
  /** `<owner>/<name>` on GitHub. */
  repository: string;
  state: ToolchainSourceState;
  /** Added by a person rather than configured. */
  addedBy?: string;
  /** RFC 3339. */
  addedAt: string;
  /** Why its toolchains cannot be read as the person; `unreachable` only. */
  reason?: string;
};

export type FixtureToolchain = FixtureShows & {
  installation: string;
  /** The source that publishes it, by name. */
  source: string;
  name: string;
  /** Every published version, `vX.Y.Z`, newest first. */
  versions: string[];
  /** RFC 3339, of the newest version. */
  publishedAt: string;
  /** The commands its image declares. */
  tools: string[];
  /** The manager wrote its Dockerfile from picked packages. */
  written: boolean;
};

/**
 * A skill repository's state, as skill-manager lists it: `readable`;
 * `private`, readable by the person; `readOnly`, no edit pull requests into
 * it; `failed`, which could not be read; `stale`, a failed read with the last
 * good listing kept; `hidden`, private and not readable by the person;
 * `unconnected`, private on a GitLab instance the person has not connected.
 */
export const SKILL_REPOSITORY_STATES = [
  'readable',
  'private',
  'readOnly',
  'failed',
  'stale',
  'hidden',
  'unconnected',
] as const;
export type SkillRepositoryState = (typeof SKILL_REPOSITORY_STATES)[number];

export type FixtureSkill = {
  name: string;
  description: string;
  /** The skill's directory in the repository. */
  path: string;
  tags: string[];
};

export type FixtureSkillPlugin = {
  name: string;
  path: string;
  format: 'agent-plugins' | 'claude-code';
  /** The skills it carries, by name. */
  skills: string[];
};

export type FixtureSkillRepository = {
  installation: string;
  url: string;
  ref: string;
  /** The commit the listing was read at. */
  commit: string;
  state: SkillRepositoryState;
  skills: FixtureSkill[];
  plugins: FixtureSkillPlugin[];
};

/** The languages of the fixture repositories, `undefined` for none. */
const LANGUAGES = ['Go', 'TypeScript', 'Python', 'Shell', undefined] as const;

/** The topics of the fixture repositories. */
const TOPICS = ['api', 'cli', 'operator', 'docs', 'helm', 'library'] as const;

/** The commands a toolchain's image declares. */
const COMMANDS = [
  'go',
  'node',
  'python3',
  'kubectl',
  'helm',
  'jq',
  'yq',
  'make',
] as const;

/** The tags of the fixture skills. */
const SKILL_TAGS = ['review', 'release', 'debugging', 'docs'] as const;

/** The owner every fixture repository URL on github.com names. */
const EXAMPLE_OWNER = 'example';

/** Owners, `count` on each provider instance; the first is a user. */
export function buildRepositoryOwners(
  context: BuilderContext,
  settings: BuilderSettings<FixtureRepositoryOwner['kind']> = {},
): FixtureRepositoryOwner[] {
  const name = createNamer(context.random);
  return each(
    FIXTURE_PROVIDERS,
    settings,
    { count: 2, states: ['organization', 'organization', 'user'] },
    (provider, kind, nameLength) => ({
      provider: provider.name,
      name: name(nameLength).name,
      kind:
        provider.kind === 'gitlab' && kind === 'organization' ? 'group' : kind,
    }),
  );
}

/**
 * Repositories, `count` of each owner. They take the languages and topics in
 * turn; every seventh is archived, every fifth a fork, and the fourth of each
 * owner is not readable by the person.
 */
export function buildRepositories(
  context: BuilderContext,
  owners: readonly FixtureRepositoryOwner[],
  settings: BuilderSettings<'repository'> = {},
): FixtureRepository[] {
  const name = createNamer(context.random);
  const perOwner = new Map<string, number>();
  return each(
    owners,
    settings,
    { count: 12, states: ['repository'] },
    (owner, _, nameLength) => {
      const key = `${owner.provider}/${owner.name}`;
      const i = perOwner.get(key) ?? 0;
      perOwner.set(key, i + 1);
      const language = LANGUAGES[i % LANGUAGES.length];
      return {
        provider: owner.provider,
        owner: owner.name,
        name: name(nameLength).name,
        ...(language && { language }),
        topics: [TOPICS[i % TOPICS.length], TOPICS[(i + 2) % TOPICS.length]],
        archived: i % 7 === 6,
        fork: i % 5 === 4,
        readable: i !== 3,
        sizeKiB: context.random.int(40, 250_000),
        pushedAt: isoAgo(context, context.random.int(MINUTE, 90 * DAY)),
      };
    },
  );
}

/**
 * How the workspaces of an installation select their repositories, in turn:
 * by language from the first owner; by name on the provider the person has
 * not granted, for one workspace only (their sign-in needed before a Session
 * starts on it); by topic from the first owner and one repository the person
 * cannot read from the second (refused at a Session's start); three
 * repositories by name from the second owner. The workspaces after the
 * fourth take the first and the last way in turn.
 */
function sourcesOf(
  index: number,
  owners: readonly FixtureRepositoryOwner[],
  repositories: readonly FixtureRepository[],
): FixtureWorkspaceSource[] {
  const granted = owners.filter(
    owner =>
      FIXTURE_PROVIDERS.find(provider => provider.name === owner.provider)
        ?.connected,
  );
  const ungranted = owners.filter(owner => !granted.includes(owner));
  const reposOf = (owner: FixtureRepositoryOwner | undefined) =>
    repositories.filter(
      repository =>
        owner &&
        repository.provider === owner.provider &&
        repository.owner === owner.name,
    );
  const [first, second = first] = granted;
  const names = (owner: FixtureRepositoryOwner | undefined, picks: number[]) =>
    picks.flatMap(i => {
      const repository = reposOf(owner)[i];
      return repository ? [repository.name] : [];
    });
  const sourceOf = (
    owner: FixtureRepositoryOwner | undefined,
    selector: Omit<FixtureWorkspaceSource, 'provider' | 'owner'>,
  ): FixtureWorkspaceSource[] =>
    owner ? [{ provider: owner.provider, owner: owner.name, ...selector }] : [];
  const byLanguage = () =>
    sourceOf(first, { filters: { languages: [LANGUAGES[0]] } });
  const byName = () =>
    sourceOf(second, { repositories: names(second, [0, 1, 2]) });
  if (index >= 4) {
    return index % 2 === 0 ? byLanguage() : byName();
  }
  switch (index) {
    case 0:
      return byLanguage();
    case 1:
      return ungranted.length > 0
        ? sourceOf(ungranted[0], { repositories: names(ungranted[0], [0, 1]) })
        : byName();
    case 2:
      return [
        ...sourceOf(first, { filters: { topics: { names: [TOPICS[1]] } } }),
        ...sourceOf(second, { repositories: names(second, [3]) }),
      ];
    default:
      return byName();
  }
}

/**
 * Workspaces, `count` in each ready organization the person is a member of
 * ({@link isWorkspaceOrganization}): workspace-manager lists the person's
 * organizations' only.
 */
export function buildWorkspaces(
  context: BuilderContext,
  organizations: readonly FixtureOrganization[],
  owners: readonly FixtureRepositoryOwner[],
  repositories: readonly FixtureRepository[],
  settings: BuilderSettings<WorkspaceState> = {},
): FixtureWorkspace[] {
  const name = createNamer(context.random);
  const made = new Map<string, number>();
  return each(
    organizations.filter(isWorkspaceOrganization),
    settings,
    { count: 2, states: WORKSPACE_STATES },
    (organization, state, nameLength) => {
      const index = made.get(organization.installation) ?? 0;
      made.set(organization.installation, index + 1);
      const created = context.random.int(2 * DAY, 60 * DAY);
      const sources = sourcesOf(index, owners, repositories);
      return {
        installation: organization.installation,
        organization: organization.name,
        name: name(nameLength).name,
        state,
        sources,
        createdAt: isoAgo(context, created),
        ...(state !== 'pending' && {
          lastSyncAt: isoAgo(context, context.random.int(MINUTE, 3 * DAY)),
        }),
        shows: workspaceShows(state, sources, repositories),
      };
    },
  );
}

/** A workspace's state, as its page shows it: the start of its note. */
const WORKSPACE_SHOWS: Record<WorkspaceState, string> = {
  synced: 'Synchronized, its repositories listed',
  syncing: 'Synchronizing: a synchronization runs',
  failed:
    'Failed: Details says why the last synchronization failed (the provider answered 502)',
  pending:
    'Not synchronized yet: no repositories listed, and a session on it is refused until the first synchronization ends',
  deleting: 'Deleting: no new session starts on it, as it is being deleted',
};

/**
 * A workspace's note: its state, and, on one a session can start on (synced
 * and not being deleted, as workspace-manager checks first), what the start
 * meets when it selects from a provider the person has not granted, or a
 * repository they cannot read.
 */
function workspaceShows(
  state: WorkspaceState,
  sources: readonly FixtureWorkspaceSource[],
  repositories: readonly FixtureRepository[],
): string {
  if (state === 'pending' || state === 'deleting') {
    return `${WORKSPACE_SHOWS[state]}.`;
  }
  const ungranted = sources.find(
    source =>
      !FIXTURE_PROVIDERS.find(provider => provider.name === source.provider)
        ?.connected,
  );
  const unreadable = sources.some(source =>
    source.repositories?.some(
      name =>
        repositories.find(
          repository =>
            repository.provider === source.provider &&
            repository.owner === source.owner &&
            repository.name === name,
        )?.readable === false,
    ),
  );
  if (ungranted) {
    return `${WORKSPACE_SHOWS[state]}; its repositories are on ${ungranted.provider}, which you have not granted, so a session on it asks you to sign in there.`;
  }
  if (unreadable) {
    return `${WORKSPACE_SHOWS[state]}; it selects a repository you cannot read, so a session on it is refused.`;
  }
  return `${WORKSPACE_SHOWS[state]}.`;
}

/** A toolchain source's note, by its state and whether a person added it. */
const TOOLCHAIN_SOURCE_SHOWS: Record<
  ToolchainSourceState,
  (added: boolean) => string
> = {
  offered: added =>
    added
      ? 'Offered, added by a person: its toolchains are listed above the sources.'
      : "Offered, from the installation's configuration: its toolchains are listed above the sources.",
  pending: added =>
    added
      ? 'Waiting for approval, added by a person: it offers its toolchains once an owner of the installation approves it.'
      : "Waiting for approval, from the installation's configuration: it offers its toolchains once an owner of the installation approves it.",
  unreachable: () =>
    "Offered, but its toolchains could not be read: the toolchain-manager's GitHub App does not reach it with your sign-in.",
};

/**
 * The source configured on every reachable installation, its toolchains
 * readable on all of them but the last: the Sources list shows it once, with
 * the installation where it is broken.
 */
export const SHARED_TOOLCHAIN_SOURCE = 'shared-toolchains';

/** The toolchain {@link SHARED_TOOLCHAIN_SOURCE} publishes. */
const SHARED_TOOLCHAIN = 'shared-cli';

/**
 * Toolchain sources, `count` in each installation, then
 * {@link SHARED_TOOLCHAIN_SOURCE} on each reachable one where there are two
 * or more, `count` is not 0 and names are not made long. It draws no random numbers, so it moves no
 * other item.
 */
export function buildToolchainSources(
  context: BuilderContext,
  installations: readonly FixtureInstallation[],
  settings: BuilderSettings<ToolchainSourceState> = {},
): FixtureToolchainSource[] {
  const sources = buildEachToolchainSource(context, installations, settings);
  const reachable = installations.filter(i => i.state === 'reachable');
  // Its fixed name would be the one short name of long-names.
  if (sources.length === 0 || reachable.length < 2 || settings.nameLength) {
    return sources;
  }
  const repository = `${EXAMPLE_OWNER}/${SHARED_TOOLCHAIN_SOURCE}`;
  const broken = reachable[reachable.length - 1].name;
  const others = reachable
    .filter(i => i.name !== broken)
    .map(i => i.name)
    .join(', ');
  return [
    ...sources,
    ...reachable.map((installation): FixtureToolchainSource => {
      const isBroken = installation.name === broken;
      return {
        installation: installation.name,
        name: SHARED_TOOLCHAIN_SOURCE,
        repository,
        state: isBroken ? 'unreachable' : 'offered',
        addedAt: isoAgo(context, 60 * DAY),
        ...(isBroken && {
          reason: `the toolchain-manager's GitHub App does not reach ${repository} with your sign-in on this installation`,
        }),
        shows: isBroken
          ? `A source configured on every installation, whose toolchains could not be read on this one only: the Sources list shows it once, offered on ${others} and broken here.`
          : `A source configured on every installation, offered here: the Sources list shows it once, with ${broken}, where its toolchains could not be read.`,
      };
    }),
  ];
}

function buildEachToolchainSource(
  context: BuilderContext,
  installations: readonly FixtureInstallation[],
  settings: BuilderSettings<ToolchainSourceState>,
): FixtureToolchainSource[] {
  const name = createNamer(context.random);
  const made = new Map<string, number>();
  return each(
    installations,
    settings,
    { count: 4, states: TOOLCHAIN_SOURCE_STATES },
    (installation, state, nameLength) => {
      const index = made.get(installation.name) ?? 0;
      made.set(installation.name, index + 1);
      const source = name(nameLength).name;
      const repository = `${EXAMPLE_OWNER}/${source}`;
      return {
        installation: installation.name,
        name: source,
        repository,
        state,
        // The first two of an installation are configured; a person added
        // the rest.
        ...(index >= 2 && { addedBy: 'someone@example.com' }),
        addedAt: isoAgo(context, context.random.int(DAY, 120 * DAY)),
        // toolchain-manager's words for a source its App does not reach.
        ...(state === 'unreachable' && {
          reason: `the toolchain-manager's GitHub App does not reach ${repository} with your sign-in: it is not installed there, or you have no access`,
        }),
        shows: TOOLCHAIN_SOURCE_SHOWS[state](index >= 2),
      };
    },
  );
}

/**
 * A toolchain's note: a name two sources publish, or how its Dockerfile was
 * made (Details lists its packages or its binaries) and whether it has older
 * versions.
 */
function toolchainShows(
  written: boolean,
  versions: readonly string[],
  shared: boolean,
): string {
  if (shared) {
    return 'A name two sources publish: the page shows the one its ?source= names, and without it asks to name the source.';
  }
  const made = written
    ? 'A toolchain the manager wrote from picked packages (Details lists its Packages)'
    : 'A toolchain with a hand-written Dockerfile (Details lists its Binaries)';
  return versions.length > 1
    ? `${made}, with older versions under Version.`
    : `${made}, with one version.`;
}

/**
 * Toolchains, `count` of each offered source whose toolchains can be read.
 * The second such source of an installation publishes one under a name the
 * first one publishes too, so the pages tell the two apart by their source.
 */
export function buildToolchains(
  context: BuilderContext,
  sources: readonly FixtureToolchainSource[],
  settings: BuilderSettings<'written' | 'handWritten'> = {},
): FixtureToolchain[] {
  const name = createNamer(context.random);
  const offered = sources.filter(
    source =>
      source.state === 'offered' && source.name !== SHARED_TOOLCHAIN_SOURCE,
  );
  // Each source's toolchains so far, and each installation's first name.
  const made = new Map<FixtureToolchainSource, number>();
  const firstName = new Map<string, string>();
  const toolchains = each(
    offered,
    settings,
    { count: 3, states: ['handWritten', 'written'] },
    (source, kind, nameLength): Omit<FixtureToolchain, 'shows'> => {
      const ofSource = made.get(source) ?? 0;
      made.set(source, ofSource + 1);
      const sourceIndex = offered
        .filter(other => other.installation === source.installation)
        .indexOf(source);
      const shared = firstName.get(source.installation);
      const toolchain =
        sourceIndex === 1 && ofSource === 0 && shared
          ? shared
          : name(nameLength).name;
      if (!shared) {
        firstName.set(source.installation, toolchain);
      }
      const major = context.random.int(0, 2);
      const newest = context.random.int(1, 6);
      const versions = Array.from(
        { length: context.random.int(1, 5) },
        (_, i) => `v${major}.${Math.max(newest - i, 0)}.${i === 0 ? 1 : 0}`,
      ).filter((version, i, all) => all.indexOf(version) === i);
      const first = context.random.int(0, COMMANDS.length - 1);
      return {
        installation: source.installation,
        source: source.name,
        name: toolchain,
        versions,
        publishedAt: isoAgo(context, context.random.int(DAY, 45 * DAY)),
        tools: [COMMANDS[first], COMMANDS[(first + 3) % COMMANDS.length]],
        written: kind === 'written',
      };
    },
  );
  // The shared source's, made after the rest and without random numbers,
  // so they move no other item: one toolchain on each installation where
  // its toolchains can be read.
  for (const source of sources) {
    if (
      source.name === SHARED_TOOLCHAIN_SOURCE &&
      source.state === 'offered' &&
      settings.count !== 0
    ) {
      toolchains.push({
        installation: source.installation,
        source: source.name,
        name: SHARED_TOOLCHAIN,
        versions: ['v1.4.0', 'v1.3.0'],
        publishedAt: isoAgo(context, 3 * DAY),
        tools: ['kubectl', 'helm'],
        written: false,
      });
    }
  }
  const count = new Map<string, number>();
  for (const { installation, name: toolchain } of toolchains) {
    const key = `${installation}/${toolchain}`;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  return toolchains.map(toolchain => ({
    ...toolchain,
    shows: toolchainShows(
      toolchain.written,
      toolchain.versions,
      count.get(`${toolchain.installation}/${toolchain.name}`)! > 1,
    ),
  }));
}

/**
 * Gives agents default toolchains, after the toolchains are built, so no
 * other item's name or state moves: on each installation that publishes two
 * or more, of the ready agents with the plain ready note, the second mounts
 * the installation's first toolchain at its newest version, the third the
 * toolchain with the most versions at its oldest and the first other name
 * at its newest. Each agent's toolchains differ, so switching between them in the
 * new-session composer shows whether a person's choice is kept.
 */
export function seedDefaultToolchains(
  agents: readonly FixtureAgent[],
  toolchains: readonly FixtureToolchain[],
): void {
  for (const installation of new Set(agents.map(a => a.installation))) {
    const offered = toolchains.filter(t => t.installation === installation);
    if (offered.length < 2) {
      continue;
    }
    const plain = agents.filter(
      agent =>
        agent.installation === installation &&
        agent.state === 'ready' &&
        agent.shows === AGENT_SHOWS.ready,
    );
    const [first] = offered;
    const most = offered.reduce((a, b) =>
      b.versions.length > a.versions.length ? b : a,
    );
    const oldest = most.versions[most.versions.length - 1].replace(/^v/, '');
    const other = offered.find(t => t.name !== most.name) ?? first;
    const seeds: [FixtureAgent | undefined, string[]][] = [
      [plain[1], [first.name]],
      [plain[2], [`${most.name}@${oldest}`, other.name]],
    ];
    for (const [agent, entries] of seeds) {
      if (agent) {
        agent.defaultToolchains = entries;
        agent.shows = `Ready, with the default toolchains ${entries.join(
          ' and ',
        )}: a new session's Toolchains button starts with them.`;
      }
    }
  }
}

function skillRepositoryUrl(state: SkillRepositoryState, name: string): string {
  switch (state) {
    case 'readOnly':
      return `https://git.example.com/${EXAMPLE_OWNER}/${name}`;
    case 'unconnected':
      return `https://gitlab.example.com/${EXAMPLE_OWNER}/platform/${name}`;
    default:
      return `https://github.com/${EXAMPLE_OWNER}/${name}`;
  }
}

/**
 * Skill repositories, `count` in each installation, each with `skills`
 * skills; one with plugins. A failed or hidden repository lists none. Unless
 * `states` says otherwise, each installation has an `unconnected` one more.
 */
export function buildSkillRepositories(
  context: BuilderContext,
  installations: readonly FixtureInstallation[],
  settings: BuilderSettings<SkillRepositoryState> = {},
  skillSettings: { count?: number; nameLength?: number } = {},
): FixtureSkillRepository[] {
  const states = SKILL_REPOSITORY_STATES.filter(s => s !== 'unconnected');
  const repositories = each(
    installations,
    settings,
    { count: states.length, states },
    skillRepositoryMaker(
      context,
      skillSettings.count,
      skillSettings.nameLength,
    ),
  );
  if (settings.states || settings.count === 0) {
    return repositories;
  }
  // Made after the rest and from random numbers of their own, so they move
  // no other item.
  const own = { ...context, random: createRandom(hashOf('unconnected')) };
  return repositories.concat(
    each(
      installations,
      { nameLength: settings.nameLength },
      { count: 1, states: ['unconnected'] },
      skillRepositoryMaker(own, skillSettings.count, skillSettings.nameLength),
    ),
  );
}

function skillRepositoryMaker(
  context: BuilderContext,
  skillCount = 4,
  skillNameLength?: number,
) {
  const repositoryName = createNamer(context.random);
  const skillName = createNamer(context.random);
  return (
    installation: FixtureInstallation,
    state: SkillRepositoryState,
    nameLength: number,
  ): FixtureSkillRepository => {
    const repository = repositoryName(nameLength).name;
    const listsSkills = state !== 'failed' && state !== 'hidden';
    const skills: FixtureSkill[] = listsSkills
      ? Array.from({ length: skillCount }, (_, i) => {
          const skill = skillName(skillNameLength).name;
          return {
            name: skill,
            description: fixtureSentence(context.random),
            path: state === 'readOnly' ? `skills/${skill}` : skill,
            tags: [SKILL_TAGS[i % SKILL_TAGS.length]],
          };
        })
      : [];
    const plugins: FixtureSkillPlugin[] =
      state === 'readable' && skills.length >= 2
        ? [
            {
              name: `${repository}-essentials`,
              path: `plugins/${repository}-essentials`,
              format: 'agent-plugins',
              skills: skills.slice(0, 2).map(skill => skill.name),
            },
          ]
        : [];
    return {
      installation: installation.name,
      url: skillRepositoryUrl(state, repository),
      ref: 'main',
      commit: hex(context, 40),
      state,
      skills,
      plugins,
    };
  };
}
