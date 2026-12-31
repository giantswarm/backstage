import { FIXTURE_INSTALLATION, FIXTURE_INSTALLATIONS } from '../fixtureMode';
import {
  capitalize,
  createNamer,
  fitName,
  fixtureSentence,
  MAX_NAME_LENGTH,
  type FixtureName,
} from './names';
import { hashOf, type FixtureRandom } from './random';

/**
 * What a builder makes: how many items (per parent, for a list under another
 * one), how long their names are at least, and the states they take. Items
 * take the states in turn, counted over the whole list, so every state shows
 * once there are as many items as states.
 */
export type BuilderSettings<State extends string> = {
  count?: number;
  /** The least length of each name, in characters; at most 63. */
  nameLength?: number;
  states?: readonly State[];
};

/**
 * Whether muster answers from an installation, as the portal probes it
 * (`MusterInstallationInfo.reachable`: true, false, not settled yet).
 */
export const INSTALLATION_STATES = [
  'reachable',
  'unreachable',
  'unknown',
] as const;
export type InstallationState = (typeof INSTALLATION_STATES)[number];

/**
 * An organization's state, as agent-manager lists it: `pending` before the
 * operator created its namespace, `orphaned` once it is missing from git,
 * `pendingErase` once its delete pull request merged and it waits to be
 * erased, `deleting` while it is erased.
 */
export const ORGANIZATION_STATES = [
  'ready',
  'pending',
  'orphaned',
  'pendingErase',
  'deleting',
] as const;
export type OrganizationState = (typeof ORGANIZATION_STATES)[number];

/**
 * What the person may do in an organization: `admin` manages it, an `editor`
 * creates agents, a `user` reads them, `none` is not a member (a pending
 * organization has no namespace to be a member of).
 */
export type OrganizationRole = 'admin' | 'editor' | 'user' | 'none';

/** An Agent's readiness, as the portal derives it from its conditions. */
export const AGENT_STATES = ['ready', 'notReady', 'failed', 'pending'] as const;
export type AgentState = (typeof AGENT_STATES)[number];

/** Whether the HelmRelease that renders an agent installed. */
export type ReleaseState = 'ready' | 'failed';

/** An MCP server's `.status.state`, muster's CRD enum. */
export const CONNECTOR_STATES = [
  'Connected',
  'Running',
  'Auth Required',
  'Awaiting Session',
  'Starting',
  'Connecting',
  'Stopped',
  'Disconnected',
  'Failed',
] as const;
export type ConnectorState = (typeof CONNECTOR_STATES)[number];

/** A kagent Session record's runtime state, as one lower-case word. */
export const SESSION_STATES = [
  'ready',
  'suspended',
  'creating',
  'failed',
  'deleting',
] as const;
export type SessionState = (typeof SESSION_STATES)[number];

/**
 * What a session's newest turn came to, as its page shows it: finished, still
 * running, waiting on the person's approval of a tool call or answer to a
 * question, waiting on a link from muster (its approval page, decided in the
 * chat, or a connector sign-in), failed, stopped by the person, or failed
 * because kagent lost the session's runtime.
 */
export const SESSION_TURNS = [
  'completed',
  'working',
  'approval',
  'askUser',
  'approvalLink',
  'signInLink',
  'failed',
  'canceled',
  'runtimeLost',
] as const;
/**
 * Newest turns added after {@link SESSION_TURNS}, drawn after every other list
 * so adding them changed none: `unanswered`, a turn kagent marked completed
 * with nothing from the agent in it.
 */
export const SESSION_LATER_TURNS = ['unanswered'] as const;

/** A session's newest turn; `none` for a session that has run none. */
export type SessionTurn =
  | (typeof SESSION_TURNS)[number]
  | (typeof SESSION_LATER_TURNS)[number]
  | 'none';

/**
 * What a seeded session's conversation shows besides its newest turn's
 * state: `long`, a user message long enough for the timeline to collapse it;
 * `codeBlock`, an answer with a code block of lines too long for its width;
 * `musterTools`, an answer after a call of each of muster's meta tools and
 * of the harness's skill and file built-ins.
 */
export const SESSION_MESSAGES = ['long', 'codeBlock', 'musterTools'] as const;
export type SessionMessage = (typeof SESSION_MESSAGES)[number];

/**
 * What a seeded session's usage shows: `turnTotal`, a newest turn that
 * reports one total over several model calls, as the claude Harness does, so
 * no call's context is known; `subscription`, a session of an agent whose
 * model is the person's own ChatGPT login ({@link SUBSCRIPTION_MODEL_CONFIG}),
 * so no cost is known.
 */
export const SESSION_USAGES = ['turnTotal', 'subscription'] as const;
export type SessionUsage = (typeof SESSION_USAGES)[number];

/**
 * The ModelConfig of the person's own ChatGPT login, in the namespace of each
 * agent of a `subscription` session, which runs on it.
 */
export const SUBSCRIPTION_MODEL_CONFIG = 'chatgpt';

/**
 * What a seeded item demonstrates, for the index of seeded states
 * (docs/fixtures-index.md, `yarn fixtures index`): one sentence a tester
 * looking for that state recognizes. A builder sets it next to the item's
 * name, from the state it gives the item. It describes the item as seeded:
 * a fixture write that changes the item later leaves it as it was.
 */
export type FixtureShows = {
  /** One sentence, starting with what the page shows. */
  shows: string;
};

/** Whether muster offers a workflow (`WorkflowListItem.available`). */
export const WORKFLOW_STATES = ['available', 'unavailable'] as const;
export type WorkflowState = (typeof WORKFLOW_STATES)[number];

/** A workflow execution's status, on every muster. */
export const EXECUTION_STATES = ['completed', 'failed', 'inprogress'] as const;
/** The further statuses of a muster 6 run. */
export const RUN_STATES = ['queued', 'waiting', 'cancelled'] as const;
export type ExecutionState =
  (typeof EXECUTION_STATES)[number] | (typeof RUN_STATES)[number];

/**
 * The governance mode an installation's muster reports
 * (`core_mcpserver_list`'s `governance`): `trusted`, or `governed`, where a
 * new connector's tools start stricter.
 */
export type GovernanceMode = 'trusted' | 'governed';

export type FixtureInstallation = FixtureShows & {
  name: string;
  state: InstallationState;
  governance: GovernanceMode;
  /**
   * Whether its muster serves connector-manager (0.3.0 or later), which the
   * portal reads the person's rights on a connector from and writes its tool
   * settings through.
   */
  connectorManager: boolean;
};

export type FixtureOrganization = FixtureShows & {
  installation: string;
  name: string;
  displayName: string;
  /** The organization namespace; absent while `pending`. */
  namespace?: string;
  state: OrganizationState;
  role: OrganizationRole;
  /** What agent-manager's fixture seeds on it, if anything. */
  seeded?: OrganizationSeed[];
};

/**
 * What agent-manager's fixture seeds on one organization besides its
 * state: Flux labels it cannot confirm (`gitOpsUnconfirmed`), so the portal
 * changes the organization as one applied from git.
 */
export type OrganizationSeed = 'gitOpsUnconfirmed';

/**
 * What agent-manager's fixture seeds on one agent besides its state: Flux
 * labels it cannot confirm, so the agent is read-only; the same labels from
 * a while after its first read on, so a write dialog open then has its
 * writes withdrawn; an approval exception someone else granted on its
 * Tools tab; or a coding Harness, whose egress the platform sets.
 */
export type AgentSeed =
  | 'gitOpsUnconfirmed'
  | 'writesWithdrawn'
  | 'approvalException'
  | 'codingHarness';

export type FixtureAgent = FixtureShows & {
  installation: string;
  /** The organization the agent belongs to, by name. */
  organization: string;
  namespace: string;
  name: string;
  displayName: string;
  description: string;
  state: AgentState;
  /**
   * The agent's HelmRelease, apart from the agent: a release that installed
   * can render an agent the controller rejects. A failed release renders
   * nothing, so its agent is `pending`.
   */
  release: ReleaseState;
  /** What agent-manager's fixture seeds on it, if anything. */
  seeded?: AgentSeed[];
  /**
   * The toolchains its sessions mount unless the person changes them,
   * `name[@version]` each (`seedDefaultToolchains`).
   */
  defaultToolchains?: string[];
  /**
   * The ModelConfig it runs on, where it is not its namespace's default:
   * {@link SUBSCRIPTION_MODEL_CONFIG} for the agent of a `subscription`
   * session.
   */
  modelConfig?: string;
};

export type FixtureConnector = FixtureShows & {
  installation: string;
  /**
   * The namespace of its MCPServer outside muster's own, an organization's,
   * where muster keys it `<namespace>/<name>`; absent for muster's own.
   */
  namespace?: string;
  name: string;
  displayName: string;
  description: string;
  url: string;
  state: ConnectorState;
  toolsCount: number;
  /**
   * The family it is an instance of (`spec.family.name`): muster serves the
   * instances' tools once, under the family's name, which the portal lists
   * as one connector.
   */
  family?: string;
};

export type FixtureSession = FixtureShows & {
  installation: string;
  toolchains?: { name: string; version: string; image: string }[];
  /** kagent's session id: opaque, here a UUID. */
  id: string;
  /** Says what the session shows (`shows`), in the base data set. */
  title: string;
  agent: { namespace: string; name: string };
  state: SessionState;
  /** What its newest turn came to; its conversation ends with it. */
  turn: SessionTurn;
  /** What its newest turn's user message shows, if anything particular. */
  message?: SessionMessage;
  /** What its newest turn's usage shows, if anything particular. */
  usage?: SessionUsage;
  /** RFC 3339. */
  createdAt: string;
  updatedAt: string;
};

export type FixtureWorkflow = FixtureShows & {
  installation: string;
  name: string;
  description: string;
  state: WorkflowState;
  /** The category label's value, if it has one. */
  category?: string;
  /** Its tags, in the tags annotation; none for some. */
  tags: string[];
  /** Applied by GitOps (Helm) rather than added through muster. */
  gitops: boolean;
};

export type FixtureExecution = {
  installation: string;
  id: string;
  workflow: string;
  state: ExecutionState;
  /** RFC 3339. */
  startedAt: string;
  /** RFC 3339; absent while in progress. */
  completedAt?: string;
  durationMs: number;
  stepCount: number;
  /** Why it failed; set for a failed execution only. */
  error?: string;
  /** A muster 6 run that held every write. */
  dryRun?: boolean;
  /** What a muster 6 run is about. */
  subject?: string;
  /** What a waiting or queued muster 6 run waits for, in muster's words. */
  waitingFor?: string;
};

/** What every builder draws from: the seeded numbers and the time "now". */
export type BuilderContext = { random: FixtureRandom; now: number };

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** The prefix of an organization namespace's name. */
export const ORGANIZATION_NAMESPACE_PREFIX = 'agents';

/**
 * Makes `count` items per parent, each taking the next of `states` (counted
 * over the whole list) and the least name length: the frame of every builder.
 */
export function each<State extends string, Parent, Item>(
  parents: readonly Parent[],
  settings: BuilderSettings<State>,
  defaults: { count: number; states: readonly State[] },
  make: (
    parent: Parent,
    state: State,
    nameLength: number,
    index: number,
  ) => Item,
): Item[] {
  const count = settings.count ?? defaults.count;
  const states = settings.states ?? defaults.states;
  if (states.length === 0) {
    throw new Error('A builder needs at least one state.');
  }
  const nameLength = Math.min(settings.nameLength ?? 0, MAX_NAME_LENGTH);
  const items: Item[] = [];
  for (const parent of parents) {
    for (let i = 0; i < count; i++) {
      const index = items.length;
      items.push(
        make(parent, states[index % states.length], nameLength, index),
      );
    }
  }
  return items;
}

/** `length` hex digits. */
export function hex(context: BuilderContext, length: number): string {
  let value = '';
  for (let i = 0; i < length; i++) {
    value += context.random.int(0, 15).toString(16);
  }
  return value;
}

/** A UUID-shaped id. */
function uuid(context: BuilderContext): string {
  return [8, 4, 4, 4, 12].map(length => hex(context, length)).join('-');
}

/** The time `ms` before now, RFC 3339. */
export function isoAgo(context: BuilderContext, ms: number): string {
  return new Date(context.now - ms).toISOString();
}

/**
 * An installation's note, by whether the portal reaches its muster. Its
 * governance mode is no state a page shows (only the preset a new
 * connector starts with), so the note leaves it out.
 */
const INSTALLATION_SHOWS: Record<InstallationState, string> = {
  reachable:
    'Reachable: Customize · Connectors lists its connectors, Connected, Sign in needed, Failed and Deactivated among them.',
  unreachable:
    'Not reachable: Organizations could not be checked on it, as the portal cannot reach Muster there, and its pages say it did not answer.',
  unknown:
    'Not checked yet: the portal has not settled whether it reaches its muster.',
};

/**
 * Installations: {@link FIXTURE_INSTALLATIONS} first, the ones fixture mode
 * serves, whatever the name length; any beyond them have made-up names and
 * are not served. The base data set has two reachable and one unreachable.
 * The second one's muster is governed, every other trusted, and serves no
 * connector-manager, which every other does.
 */
export function buildInstallations(
  context: BuilderContext,
  settings: BuilderSettings<InstallationState> = {},
): FixtureInstallation[] {
  const name = createNamer(context.random);
  return each(
    [undefined],
    settings,
    {
      count: FIXTURE_INSTALLATIONS.length,
      states: ['reachable', 'reachable', 'unreachable'],
    },
    (_, state, nameLength, index) => {
      const governance: GovernanceMode = index === 1 ? 'governed' : 'trusted';
      return {
        name: FIXTURE_INSTALLATIONS[index] ?? name(nameLength).name,
        state,
        governance,
        connectorManager: index !== 1,
        shows: INSTALLATION_SHOWS[state],
      };
    },
  );
}

/**
 * The roles the person has in the ready organizations of an installation, in
 * turn: one of each in every installation of the base data set, so the agent
 * pages show what each role may do.
 */
const READY_ROLES: readonly OrganizationRole[] = ['admin', 'user', 'editor'];

/**
 * An organization's note, by its state and, while ready, the person's role
 * in it: what its page shows.
 */
const ORGANIZATION_SHOWS: Record<Exclude<OrganizationState, 'ready'>, string> &
  Record<`ready/${OrganizationRole}`, string> = {
  'ready/admin':
    'Ready, you its admin: Delete organization, Add member and Remove under Members, and Add group and Add person under Admins.',
  'ready/editor':
    'Ready, you a member with the Agent platform editor role: no Delete organization, Members and Admins only listed, and a note that only its admins add and remove members.',
  'ready/user':
    'Ready, you a member with the Agent platform user role: no Delete organization, Members and Admins only listed, and a note that only its admins add and remove members.',
  'ready/none':
    'Ready, you no member of it: no Delete organization, and Admins only listed.',
  pending:
    'Not ready yet in the list; its page says the operator has not created its namespace yet, with no tabs.',
  orphaned:
    'Missing from git: its file was removed without a delete pull request, its workers are stopped, and the last commit that held it is named; below it, No default model, as none of its models is marked the default.',
  pendingErase:
    'Pending erase: its delete pull request merged, its members, models and credentials can no longer be changed, and Erase now is offered.',
  deleting:
    'Erasing: it is being erased, its members, models and credentials can no longer be changed, and Technical details name the erasure step.',
};

/**
 * The note of an organization on an installation the portal does not reach,
 * or has not reached yet: its page shows only that, whatever its state.
 */
const UNREACHED_ORGANIZATION_SHOWS: Record<
  Exclude<InstallationState, 'reachable'>,
  string
> = {
  unreachable:
    'Unreachable installation: Could not read agent-manager on the installation, it did not answer, with Check again.',
  unknown:
    'Installation not checked yet: the page waits for agent-manager on the installation to answer.',
};

/**
 * What an organization's page shows, as its note says it: by the state of
 * its installation, its own and, while ready, the person's role in it.
 */
export function organizationShows(
  installation: InstallationState,
  state: OrganizationState,
  role: OrganizationRole,
): string {
  if (installation !== 'reachable') {
    return UNREACHED_ORGANIZATION_SHOWS[installation];
  }
  return state === 'ready'
    ? ORGANIZATION_SHOWS[`ready/${role}`]
    : ORGANIZATION_SHOWS[state];
}

/**
 * Organizations, `count` in each installation. The person manages every
 * organization that is not ready or pending, so its status shows; is no
 * member of a pending one; and has the {@link READY_ROLES} in turn in the
 * ready ones.
 */
export function buildOrganizations(
  context: BuilderContext,
  installations: readonly FixtureInstallation[],
  settings: BuilderSettings<OrganizationState> = {},
): FixtureOrganization[] {
  const name = createNamer(context.random);
  const ready = new Map<string, number>();
  const roleOf = (
    installation: string,
    state: OrganizationState,
  ): OrganizationRole => {
    if (state !== 'ready') {
      return state === 'pending' ? 'none' : 'admin';
    }
    const index = ready.get(installation) ?? 0;
    ready.set(installation, index + 1);
    return READY_ROLES[index % READY_ROLES.length];
  };
  const organizations = each(
    installations,
    settings,
    {
      count: 7,
      states: [
        'ready',
        'ready',
        'ready',
        'pending',
        'orphaned',
        'pendingErase',
        'deleting',
      ],
    },
    (installation, state, nameLength) => {
      const organization = name(nameLength);
      // The namespace's name is the operator's to choose and the portal's
      // only to read: the data set keeps its suffixed names, which the
      // gateway's usage figures are derived from.
      const suffix = hex(context, 5);
      const role = roleOf(installation.name, state);
      return {
        installation: installation.name,
        name: organization.name,
        displayName: organization.displayName,
        ...(state !== 'pending' && {
          namespace: `${ORGANIZATION_NAMESPACE_PREFIX}-${fitName(
            organization.name,
            MAX_NAME_LENGTH -
              ORGANIZATION_NAMESPACE_PREFIX.length -
              suffix.length -
              2,
          )}-${suffix}`,
        }),
        state,
        role,
        shows: organizationShows(installation.state, state, role),
      };
    },
  );
  seedOrganizations(organizations);
  return organizations;
}

/**
 * An agent builder's settings: besides the common ones, how many `pending`
 * agents have a failed release (the first ones in the list; one by
 * default).
 */
export type AgentBuilderSettings = BuilderSettings<AgentState> & {
  releaseFailures?: number;
};

/** An agent's note, by its state, as its page shows it. */
export const AGENT_SHOWS: Record<AgentState, string> = {
  ready: 'Ready, with Use this agent to start a session.',
  notReady:
    'Not ready: sessions can start once the agent is ready, while its Harness boots it.',
  failed:
    'Failed: sessions cannot start, as its ModelConfig "retired" is not found.',
  pending:
    'Pending: the controller has not reported on the current version of the agent yet.',
};

/**
 * The note of a ready agent of an organization missing from git, whose
 * public namespace holds no model.
 */
const AGENT_OF_ORPHANED_SHOWS =
  'Ready, of an organization missing from git: Make public… in its actions menu is refused, as the public namespace has no model to switch it to.';

/** The note of a pending agent whose release failed. */
const AGENT_RELEASE_FAILED_SHOWS =
  "Deploying: the agent's release did not become ready, as its Helm install failed.";

/** The notes of the agents agent-manager's fixture seeds something on. */
const AGENT_SEED_SHOWS: Record<AgentSeed, string> = {
  gitOpsUnconfirmed:
    'Ready and read-only: You can use this agent, not change it, as agent-manager cannot confirm the Flux Kustomization its release names.',
  writesWithdrawn:
    'Not ready, its writes withdrawn by a fresh read: Update all skills to latest…, opened 15 seconds after the page loads, reads the agent again and says You can no longer change this agent.',
  approvalException:
    "Ready, with an Allow someone else granted on a tool of its organization's wiki that asks first: the Tools tab lists the tool.",
  codingHarness:
    'Ready, on a Claude Code Harness, whose egress the platform sets: its form shows Network access in place of Extra egress origins, and a connection refused to its sessions offers a toolchain, not an edit.',
};

/** An agent's note, by its state, its release and its organization. */
function agentShows(
  state: AgentState,
  releaseFailed: boolean,
  organization: FixtureOrganization,
): string {
  if (releaseFailed) {
    return AGENT_RELEASE_FAILED_SHOWS;
  }
  if (state === 'ready' && organization.state === 'orphaned') {
    return AGENT_OF_ORPHANED_SHOWS;
  }
  return AGENT_SHOWS[state];
}

/**
 * Agents, `count` in each organization that has a namespace: a pending
 * organization has none to run them in.
 */
export function buildAgents(
  context: BuilderContext,
  organizations: readonly FixtureOrganization[],
  settings: AgentBuilderSettings = {},
): FixtureAgent[] {
  const name = createNamer(context.random);
  let releaseFailures = settings.releaseFailures ?? 1;
  const agents = each(
    organizations.filter(organization => organization.namespace),
    settings,
    { count: AGENT_STATES.length, states: AGENT_STATES },
    (organization, state, nameLength): FixtureAgent => {
      const agent = name(nameLength);
      const releaseFailed = state === 'pending' && releaseFailures > 0;
      if (releaseFailed) {
        releaseFailures--;
      }
      return {
        installation: organization.installation,
        organization: organization.name,
        namespace: organization.namespace!,
        name: agent.name,
        displayName: agent.displayName,
        description: fixtureSentence(context.random),
        state,
        release: releaseFailed ? 'failed' : 'ready',
        shows: agentShows(state, releaseFailed, organization),
      };
    },
  );
  seedAgents(agents, organizations);
  return agents;
}

/**
 * The installation whose agent-manager reports the `commit` capability and
 * writes an organization's changes through pull requests.
 */
export const ORGANIZATION_PULL_REQUEST_INSTALLATION: string =
  FIXTURE_INSTALLATIONS[1];

/**
 * The installation whose agent-manager is an older one: it predates model
 * credential operations, organization connectors and tool approval.
 */
export const OLDER_AGENT_MANAGER_INSTALLATION: string =
  FIXTURE_INSTALLATIONS[1];

/**
 * The installation where agent-manager's fixture reports one agent's Flux
 * labels unconfirmed (`managed: 'unconfirmed'`): the one that writes through
 * pull requests, so its page shows that no pull request is offered for it
 * either.
 */
export const UNCONFIRMED_AGENT_INSTALLATION =
  ORGANIZATION_PULL_REQUEST_INSTALLATION;

/**
 * The installation whose agent-manager predates tool approval, so none of
 * its agents has an approval exception.
 */
export const WITHOUT_TOOL_APPROVAL = OLDER_AGENT_MANAGER_INSTALLATION;

/** The notes of the organizations agent-manager's fixture seeds something on. */
const ORGANIZATION_SEED_SHOWS: Record<OrganizationSeed, string> = {
  gitOpsUnconfirmed:
    "Ready, you its admin, its Flux labels unconfirmed: Delete organization and a change of its admins open pull requests, each with agent-manager's reason.",
};

/**
 * Marks the organization agent-manager's fixture seeds something on, and
 * gives it its note: on {@link ORGANIZATION_PULL_REQUEST_INSTALLATION}, which
 * writes through pull requests, the first ready organization the person is
 * an admin of, whose labels name a Kustomization nobody may read. Marked
 * after the build, so no other item's name or state moves.
 */
function seedOrganizations(organizations: FixtureOrganization[]): void {
  const organization = organizations.find(
    candidate =>
      candidate.installation === ORGANIZATION_PULL_REQUEST_INSTALLATION &&
      candidate.state === 'ready' &&
      candidate.role === 'admin',
  );
  if (organization) {
    organization.seeded = ['gitOpsUnconfirmed'];
    organization.shows = ORGANIZATION_SEED_SHOWS.gitOpsUnconfirmed;
  }
}

/**
 * Marks the agents agent-manager's fixture seeds something on, and gives
 * them its note (an agent seeded both ways keeps the read-only one, which
 * its page leads with): on {@link UNCONFIRMED_AGENT_INSTALLATION}, in the
 * first ready organization the person is an editor of, whose role would let
 * them change its agents otherwise, the first ready agent, read-only from the
 * start, and the first one not ready (`notReady`), whose writes a read after
 * the first withdraws (no fixture test writes to either); on every other
 * installation, the last ready agent of a ready organization, which an
 * exception over its organization's own connector is seeded on.
 */
function seedAgents(
  agents: FixtureAgent[],
  organizations: readonly FixtureOrganization[],
): void {
  const seed = (agent: FixtureAgent | undefined, seeded: AgentSeed) => {
    if (agent) {
      agent.seeded = [...(agent.seeded ?? []), seeded];
      agent.shows = AGENT_SEED_SHOWS[agent.seeded[0]];
    }
  };
  for (const installation of new Set(agents.map(a => a.installation))) {
    const ready = organizations.filter(
      organization =>
        organization.installation === installation &&
        organization.state === 'ready',
    );
    const own = agents.filter(
      agent => agent.installation === installation && agent.state === 'ready',
    );
    if (installation === UNCONFIRMED_AGENT_INSTALLATION) {
      const editors = ready.find(
        organization => organization.role === 'editor',
      );
      seed(
        own.find(agent => agent.namespace === editors?.namespace),
        'gitOpsUnconfirmed',
      );
      seed(
        agents.find(
          agent =>
            agent.namespace === editors?.namespace &&
            agent.installation === installation &&
            agent.state === 'notReady',
        ),
        'writesWithdrawn',
      );
    }
    if (installation !== WITHOUT_TOOL_APPROVAL) {
      const namespaces = new Set(ready.map(o => o.namespace));
      seed(
        own.filter(agent => namespaces.has(agent.namespace)).pop(),
        'approvalException',
      );
    }
  }
}

/**
 * Marks the agent agent-manager's fixture runs on a coding Harness
 * (`codingHarness`), and gives it its note: on {@link FIXTURE_INSTALLATION},
 * the ready agent of the first of its sessions whose agent is not the first
 * session's and carries no other seed (its note replaces one of default
 * toolchains, which other agents show), so the egress gateway's refusals of
 * its sessions sit beside those of an agent on the platform Harness. Marked
 * after the sessions are built, so no item's name or state moves.
 */
export function seedCodingHarness(
  agents: FixtureAgent[],
  sessions: readonly FixtureSession[],
): void {
  const own = sessions.filter(
    session => session.installation === FIXTURE_INSTALLATION,
  );
  const first = own[0]?.agent;
  const agentOf = (session: FixtureSession) =>
    agents.find(
      agent =>
        agent.installation === FIXTURE_INSTALLATION &&
        agent.namespace === session.agent.namespace &&
        agent.name === session.agent.name,
    );
  const agent = own
    .filter(
      session =>
        session.agent.namespace !== first?.namespace ||
        session.agent.name !== first?.name,
    )
    .map(agentOf)
    .find(
      candidate =>
        candidate?.state === 'ready' &&
        candidate.release === 'ready' &&
        !candidate.seeded,
    );
  if (agent) {
    agent.seeded = ['codingHarness'];
    agent.shows = AGENT_SEED_SHOWS.codingHarness;
  }
}

/** A connector's note, by its state, as its page shows it. */
const CONNECTOR_SHOWS: Record<ConnectorState, string> = {
  Connected:
    'Connected, its tool settings not reviewed: Allow — not reviewed, with Review tool settings.',
  Running:
    'Connected (muster reports it Running), its tool settings not reviewed: Allow — not reviewed, with Review tool settings.',
  'Auth Required':
    'Sign in needed: no tools until you sign in, with Sign in on the list and the page.',
  'Awaiting Session':
    'Connecting in the session catalogue: muster lists it under connecting, with no tools until it has connected for you.',
  Starting: 'Starting: its tools cannot be shown while it connects.',
  Connecting: 'Connecting: its tools cannot be shown while it connects.',
  Stopped: 'Deactivated: no tools, and Turn on in the connector’s menu.',
  Disconnected: 'Disconnected: its tools cannot be shown.',
  Failed: 'Failed: no tools, as the server did not answer within the timeout.',
};

/** The note of the connector muster's fixture starts reviewed. */
const REVIEWED_CONNECTOR_SHOWS =
  'Connected, its tool settings reviewed: the Tools tab sets each tool to Allow, Ask or Disable.';

/** Connectors (MCP servers behind muster), `count` in each installation. */
export function buildConnectors(
  context: BuilderContext,
  installations: readonly FixtureInstallation[],
  settings: BuilderSettings<ConnectorState> = {},
): FixtureConnector[] {
  const name = createNamer(context.random);
  const reviewed = new Set<string>();
  return each(
    installations,
    settings,
    { count: CONNECTOR_STATES.length, states: CONNECTOR_STATES },
    (installation, state, nameLength): FixtureConnector => {
      const connector = name(nameLength);
      // muster's fixture starts the first connected one of an installation
      // reviewed (`musterFixtureState.ts`).
      const isReviewed =
        state === 'Connected' && !reviewed.has(installation.name);
      if (isReviewed) {
        reviewed.add(installation.name);
      }
      return {
        installation: installation.name,
        name: connector.name,
        displayName: connector.displayName,
        description: fixtureSentence(context.random),
        url: `https://${connector.name}.example.com/mcp`,
        state,
        toolsCount: context.random.int(1, 24),
        shows: isReviewed ? REVIEWED_CONNECTOR_SHOWS : CONNECTOR_SHOWS[state],
      };
    },
  );
}

/**
 * What connector-manager's fixture answers for the person's right to change
 * an organization's connector (`permissions.updateConnector`), by their role
 * in the organization: so the three answers each show on a connector.
 */
export const FIXTURE_UPDATE_CONNECTOR: Record<
  OrganizationRole,
  boolean | undefined
> = {
  admin: true,
  user: false,
  editor: undefined,
  none: false,
};

/** The note of an organization's own connector, by what changes it. */
function organizationConnectorShows(
  role: OrganizationRole,
  connectorManager: boolean,
): string {
  if (!connectorManager) {
    return "An organization's own connector, connected and reviewed: Edit is off, and no Change tool settings, as no connector-manager runs here to save them.";
  }
  const canUpdate = FIXTURE_UPDATE_CONNECTOR[role];
  if (canUpdate === true) {
    return "An organization's own connector, connected and reviewed: Change tool settings opens its Tool permissions, which connector-manager saves; Edit stays off.";
  }
  if (canUpdate === false) {
    return "An organization's own connector, connected and reviewed: connector-manager says you may not change it, so Edit and Change tool settings are off, naming the right it needs.";
  }
  return "An organization's own connector, connected and reviewed: connector-manager does not know your rights on it, so Change tool settings is offered, and its Done is refused, naming the right it needs.";
}

/**
 * The connectors of the organizations' own namespaces: one MCPServer in each
 * ready organization's namespace, which muster serves to that organization's
 * agents. Drawn from no random number, so adding them left every other list
 * as it was.
 */
export function buildOrganizationConnectors(
  installations: readonly FixtureInstallation[],
  organizations: readonly FixtureOrganization[],
  settings: BuilderSettings<ConnectorState> = {},
): FixtureConnector[] {
  if (settings.count === 0) {
    return [];
  }
  const withConnectorManager = new Set(
    installations
      .filter(installation => installation.connectorManager)
      .map(installation => installation.name),
  );
  return organizations.flatMap(organization =>
    organization.state === 'ready' && organization.namespace
      ? [
          {
            installation: organization.installation,
            namespace: organization.namespace,
            name: 'wiki',
            displayName: `${organization.displayName} wiki`,
            description: `The pages of ${organization.displayName}'s own wiki.`,
            url: `https://wiki.${organization.name}.example.com/mcp`,
            state: 'Connected' as const,
            toolsCount: 6,
            shows: organizationConnectorShows(
              organization.role,
              withConnectorManager.has(organization.installation),
            ),
          },
        ]
      : [],
  );
}

/**
 * The organization the fixture person is no member of, on every
 * installation: no listing of the person's organizations names it, and its
 * public namespace shares an agent (agent-manager's fixture) and a connector
 * ({@link buildPublicConnectors}) with everyone. A single word, so no
 * generated organization has its name.
 */
export const FOREIGN_ORGANIZATION = {
  name: 'quince',
  displayName: 'Quince',
} as const;

/**
 * An organization's public namespace, as the fixture's operator names it.
 * Only the fixtures read it: the portal finds a namespace's organization from
 * agent-manager's answers, never by this name.
 */
export function fixturePublicNamespaceOf(organization: string): string {
  return `public-agents-${organization}`;
}

/**
 * The public agent of the first ready organization the fixture person is an
 * admin of: a member's, so its start shows no notice. The other
 * organizations' public namespaces stay empty, and are named nowhere.
 */
export const OWN_PUBLIC_AGENT = 'triage-desk';

/** The public agent of {@link FOREIGN_ORGANIZATION}: its start shows the notice. */
export const FOREIGN_PUBLIC_AGENT = 'onboarding-guide';

/** An agent of a public namespace, as the fixtures place it. */
export type FixturePublicAgent = FixtureShows & {
  installation: string;
  /** The organization whose public namespace it is in, by name. */
  organization: string;
  namespace: string;
  name: string;
  displayName: string;
};

/**
 * The agents of the public namespaces on one installation: {@link
 * OWN_PUBLIC_AGENT} where the person is an admin of a ready organization, and
 * {@link FOREIGN_PUBLIC_AGENT} of {@link FOREIGN_ORGANIZATION}. One place, so
 * agent-manager's fixture lists the agents the gateway's fixture metrics
 * charge to these namespaces.
 */
export function fixturePublicAgentsOf(
  organizations: readonly FixtureOrganization[],
  installation: string,
): FixturePublicAgent[] {
  const own = organizations.find(
    organization =>
      organization.installation === installation &&
      organization.state === 'ready' &&
      organization.role === 'admin',
  );
  return [
    ...(own
      ? [
          {
            installation,
            organization: own.name,
            namespace: fixturePublicNamespaceOf(own.name),
            name: OWN_PUBLIC_AGENT,
            displayName: 'Triage desk',
            shows:
              'A public agent of an organization you are an admin of, shared with everyone, with Edit, and the move back to its organization in its actions menu.',
          },
        ]
      : []),
    {
      installation,
      organization: FOREIGN_ORGANIZATION.name,
      namespace: fixturePublicNamespaceOf(FOREIGN_ORGANIZATION.name),
      name: FOREIGN_PUBLIC_AGENT,
      displayName: 'Onboarding guide',
      shows:
        "Another organization's public agent (Quince's): You can use this agent, not change it, as only Quince's admins change the agents it shares.",
    },
  ];
}

/**
 * The connectors of the public namespaces: one in the public namespace of
 * {@link FOREIGN_ORGANIZATION} on every installation, which muster serves to
 * every person and the toolset picker offers every agent. Drawn from no
 * random number, so adding them left every other list as it was.
 */
export function buildPublicConnectors(
  installations: readonly FixtureInstallation[],
  settings: BuilderSettings<ConnectorState> = {},
): FixtureConnector[] {
  if (settings.count === 0) {
    return [];
  }
  const { name, displayName } = FOREIGN_ORGANIZATION;
  return installations.map(installation => ({
    installation: installation.name,
    namespace: fixturePublicNamespaceOf(name),
    name: 'handbook',
    displayName: `${displayName} handbook`,
    description: `How to work with ${displayName}, shared with everyone.`,
    url: `https://handbook.${name}.example.com/mcp`,
    state: 'Connected' as const,
    toolsCount: 4,
    shows: installation.connectorManager
      ? "Another organization's connector (Quince's), shared with everyone: Change tool settings is off, as Quince is none of your organizations, and connector-manager finds a connector only by its organization."
      : "Another organization's connector (Quince's), shared with everyone: Edit is off, and no Change tool settings, as no connector-manager runs here to save them.",
  }));
}

/**
 * The connector family of the first installation: one connector of several
 * instances (MCPServers sharing `spec.family`), as a connector per
 * management cluster is. All but the last instance connect, so the family is
 * *Partly connected*, and it has tools enough for the Tools tab's search.
 * Drawn from no random number, so adding it left every other list as it was.
 */
export const FIXTURE_CONNECTOR_FAMILY = {
  name: 'hedgerow',
  displayName: 'Hedgerow',
  instances: ['alder', 'birch', 'cedar', 'hazel', 'larch', 'rowan'],
  toolsCount: 12,
} as const;

/** The instances of {@link FIXTURE_CONNECTOR_FAMILY}, in muster's namespace. */
export function buildConnectorFamilies(
  installations: readonly FixtureInstallation[],
  settings: BuilderSettings<ConnectorState> = {},
): FixtureConnector[] {
  const installation = installations[0];
  if (settings.count === 0 || !installation) {
    return [];
  }
  const { name, displayName, instances, toolsCount } = FIXTURE_CONNECTOR_FAMILY;
  return instances.map((instance, index) => ({
    installation: installation.name,
    name: `${name}-${instance}`,
    displayName,
    description: `${displayName} on ${capitalize(instance)}.`,
    url: `https://${name}.${instance}.example.com/mcp`,
    state:
      index === instances.length - 1
        ? ('Failed' as const)
        : ('Connected' as const),
    toolsCount,
    family: name,
    shows: `A connector of ${instances.length} instances, ${
      instances.length - 1
    } of them connected: Partly connected above the Tools tab's search, with View instances.`,
  }));
}

/**
 * The agents that can run sessions: the ready agents of ready organizations.
 * An agent that never became ready has none, and an organization that is
 * orphaned or erased has its workers stopped.
 */
export function runnableAgents(
  agents: readonly FixtureAgent[],
  organizations: readonly FixtureOrganization[],
): FixtureAgent[] {
  const ready = new Set(
    organizations
      .filter(organization => organization.state === 'ready')
      .map(organization => organization.namespace),
  );
  return agents.filter(
    agent => agent.state === 'ready' && ready.has(agent.namespace),
  );
}

/** A seeded session's title and note, by what it shows. */
type SessionShows = { title: string; shows: string };

/** The sessions of each agent, by their runtime's state. */
const SESSION_STATE_SHOWS: Record<SessionState, SessionShows> = {
  ready: {
    title: 'Turn completed',
    shows:
      'A finished turn: tool calls the person approved, the answer, and a PNG attached to the prompt.',
  },
  suspended: {
    title: 'Runtime suspended',
    shows:
      'A finished turn, idle; kagent reports the runtime suspended, and a new message resumes it.',
  },
  creating: {
    title: 'Runtime starting',
    shows:
      'No messages yet: kagent is still creating the runtime, and refuses a message until it is ready.',
  },
  failed: {
    title: 'Runtime failed',
    shows:
      'A finished turn, idle; kagent reports the runtime failed (its worker stopped answering), and refuses a message.',
  },
  deleting: {
    title: 'Runtime being deleted',
    shows:
      'A finished turn, idle; kagent is deleting the runtime, and refuses a message.',
  },
};

/** The sessions of each installation, by their newest turn. */
const SESSION_TURN_SHOWS: Record<SessionTurn, SessionShows> = {
  none: {
    title: 'No turn yet',
    shows: 'A session with no turn yet, on a ready runtime.',
  },
  completed: SESSION_STATE_SHOWS.ready,
  working: {
    title: 'Turn running',
    shows:
      'The agent at work, Working…: its tool calls land one by one under a folded summary that counts the steps, the stream stays open, and Stop the turn cancels it.',
  },
  approval: {
    title: 'Approval pending',
    shows:
      "A tool call waiting on the person's decision, with Allow and Decline in the chat.",
  },
  askUser: {
    title: 'Questions pending',
    shows:
      'The agent asks two questions, one with choices and one in free text, one at a time, and waits for the answers.',
  },
  approvalLink: {
    title: 'Approval link pending',
    shows:
      "muster's approval page for a tool call the session's own agent asks for, in the chat with Approve and Decline.",
  },
  signInLink: {
    title: 'Sign-in pending',
    shows:
      "A connector's sign-in through muster (Miro): Open (in a new tab), Done and Not now in the chat.",
  },
  failed: {
    title: 'Turn failed',
    shows:
      'The model provider refused the turn: Could not get an answer from the model, with its technical details.',
  },
  canceled: {
    title: 'Turn stopped',
    shows:
      'A turn the person stopped while the agent wrote its reply: This turn was canceled.',
  },
  runtimeLost: {
    title: 'Runtime lost',
    shows:
      "kagent lost the session's runtime: the newest turn failed with a timeout, the session cannot continue, and Continue in a new session offers a way on.",
  },
  unanswered: {
    title: 'Turn without an answer',
    shows:
      'After a finished turn, a turn kagent marked completed with no output from the model: This turn ended without an answer.',
  },
};

/**
 * The approval link's session outside {@link FIXTURE_INSTALLATION}, where
 * the link is another agent's request (`approvalLinkTask` in
 * agent-platform's `kagentConversations.ts`).
 */
const OTHER_AGENT_APPROVAL_LINK: SessionShows = {
  title: "Other agent's approval",
  shows:
    "muster's approval page for a tool call another agent (Release Helper) asks for, in the chat with Approve and Decline and a note naming that agent.",
};

/** The sessions of each installation, by their user message. */
const SESSION_MESSAGE_SHOWS: Record<SessionMessage, SessionShows> = {
  long: {
    title: 'Long user message',
    shows:
      "A user message of more than ten lines, cut to ten with Show more and Show less once opened, and the agent's answer to it; no attachment.",
  },
  codeBlock: {
    title: 'Long code lines',
    shows:
      "The agent's answer presents a new agent's system prompt in a code block whose lines are longer than the timeline is wide, wrapped instead of scrolling sideways.",
  },
  musterTools: {
    title: 'Muster tool calls',
    shows:
      "The agent's calls through muster's tools, under a toolserver prefix: each row says what it did with the connector and tool (without the tool's x_<server>_ prefix) or what it looked for, opens onto the exact call; the harness's built-ins read as Use skill, Read file and Write file with the skill or the file's path, the write after an approved approval row that names the file the same way; then another server's list_resources and a call_tool that does not fit show as they came.",
  },
};

/** The sessions of each installation, by their usage. */
const SESSION_USAGE_SHOWS: Record<SessionUsage, SessionShows> = {
  turnTotal: {
    title: 'Turn total over several calls',
    shows:
      "The newest turn reports one usage total over several model calls, with its cost, as the claude Harness does: no context reading, so the composer's chip shows the reported cost and the model's name.",
  },
  subscription: {
    title: 'On a ChatGPT subscription',
    shows:
      "The agent runs on your own ChatGPT subscription, and its runtime reports a cost: the composer's chip and its popover show the context and no cost all the same, as the session's turns are not priced per token.",
  },
};

/** The titles of the seeded sessions, before any drawn words or number. */
export const SESSION_TITLES: readonly string[] = [
  ...new Set(
    [
      ...Object.values(SESSION_STATE_SHOWS),
      ...Object.values(SESSION_TURN_SHOWS),
      OTHER_AGENT_APPROVAL_LINK,
      ...Object.values(SESSION_MESSAGE_SHOWS),
      ...Object.values(SESSION_USAGE_SHOWS),
    ].map(shows => shows.title),
  ),
];

/**
 * A seeded session's title: what it shows, then, for a length of at least
 * `nameLength`, the words of the name drawn for it until the title is that
 * long.
 */
function sessionTitle(
  shows: SessionShows,
  drawn: FixtureName,
  nameLength: number,
): string {
  let title = shows.title;
  for (const word of drawn.displayName.split(' ')) {
    if (title.length >= nameLength) {
      break;
    }
    title += ` ${word}`;
  }
  return title;
}

/**
 * Numbers the repeated titles of each installation's sessions, the second
 * one `2` and so on, so a list tells them apart.
 */
export function numberRepeatedTitles(
  sessions: readonly FixtureSession[],
): FixtureSession[] {
  const seen = new Map<string, number>();
  return sessions.map(session => {
    const key = `${session.installation}/${session.title}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return n > 1 ? { ...session, title: `${session.title} ${n}` } : session;
  });
}

/** kagent sessions, `count` with each agent that can run them (`runnableAgents`). */
export function buildSessions(
  context: BuilderContext,
  agents: readonly FixtureAgent[],
  organizations: readonly FixtureOrganization[],
  settings: BuilderSettings<SessionState> = {},
): FixtureSession[] {
  const title = createNamer(context.random);
  return each(
    runnableAgents(agents, organizations),
    settings,
    { count: 3, states: SESSION_STATES },
    (agent, state, nameLength) => {
      const created = context.random.int(1, 30 * DAY);
      // Drawn in this order since before the titles said what they show, so
      // the ids stayed as they were.
      const id = uuid(context);
      const shows = SESSION_STATE_SHOWS[state];
      return {
        installation: agent.installation,
        id,
        title: sessionTitle(shows, title(nameLength), nameLength),
        shows: shows.shows,
        agent: { namespace: agent.namespace, name: agent.name },
        state,
        turn: state === 'creating' ? 'none' : 'completed',
        createdAt: isoAgo(context, created),
        updatedAt: isoAgo(context, context.random.int(0, created)),
      };
    },
  );
}

/** The runtime state of a session whose newest turn is `turn`. */
const RUNTIME_OF_TURN: Record<SessionTurn, SessionState> = {
  none: 'ready',
  completed: 'ready',
  working: 'ready',
  // A runtime waiting on the person is suspended until they answer.
  approval: 'suspended',
  askUser: 'suspended',
  approvalLink: 'suspended',
  signInLink: 'suspended',
  failed: 'ready',
  canceled: 'ready',
  // kagent keeps a session whose runtime it lost ready: the session is
  // intact, only its runtime is gone.
  runtimeLost: 'ready',
  unanswered: 'ready',
};

/**
 * Sessions whose newest turn is in each of `turns` (`SESSION_TURNS` by
 * default), `count` per installation, with its ready agents of ready
 * organizations in turn. They
 * moved in the last two days, inside the window the session states summary
 * reads (seven days), and a running turn's session moved just now.
 */
export function buildTurnSessions(
  context: BuilderContext,
  installations: readonly FixtureInstallation[],
  agents: readonly FixtureAgent[],
  organizations: readonly FixtureOrganization[],
  settings: BuilderSettings<SessionTurn> = {},
  turns: readonly SessionTurn[] = SESSION_TURNS,
): FixtureSession[] {
  const title = createNamer(context.random);
  const runnable = runnableAgents(agents, organizations);
  const agentsOf = new Map(
    installations.map(installation => [
      installation.name,
      runnable.filter(agent => agent.installation === installation.name),
    ]),
  );
  const served = new Map<string, number>();
  return each(
    installations.filter(
      installation => (agentsOf.get(installation.name) ?? []).length > 0,
    ),
    settings,
    { count: turns.length, states: turns },
    (installation, turn, nameLength) => {
      const candidates = agentsOf.get(installation.name)!;
      const position = served.get(installation.name) ?? 0;
      served.set(installation.name, position + 1);
      const agent = candidates[position % candidates.length];
      const moved = context.random.int(MINUTE, 2 * DAY);
      // Created before every turn of its conversation, earlier ones included.
      const created = moved + context.random.int(HOUR, 3 * DAY);
      const id = uuid(context);
      const shows =
        turn === 'approvalLink' && installation.name !== FIXTURE_INSTALLATION
          ? OTHER_AGENT_APPROVAL_LINK
          : SESSION_TURN_SHOWS[turn];
      return {
        installation: installation.name,
        id,
        title: sessionTitle(shows, title(nameLength), nameLength),
        shows: shows.shows,
        agent: { namespace: agent.namespace, name: agent.name },
        state: RUNTIME_OF_TURN[turn],
        turn,
        createdAt: isoAgo(context, created),
        updatedAt: isoAgo(context, turn === 'working' ? 0 : moved),
      };
    },
  );
}

/**
 * Sessions whose newest turn's user message shows something of its own
 * (`SESSION_MESSAGES`), `count` per installation with a ready agent of a
 * ready organization: a completed turn, moved in the last two days. Drawn
 * after every other list, so adding them changed none.
 */
export function buildMessageSessions(
  context: BuilderContext,
  installations: readonly FixtureInstallation[],
  agents: readonly FixtureAgent[],
  organizations: readonly FixtureOrganization[],
  settings: BuilderSettings<SessionMessage> = {},
): FixtureSession[] {
  const title = createNamer(context.random);
  const runnable = runnableAgents(agents, organizations);
  return each(
    installations.filter(installation =>
      runnable.some(agent => agent.installation === installation.name),
    ),
    settings,
    { count: SESSION_MESSAGES.length, states: SESSION_MESSAGES },
    (installation, message, nameLength, index) => {
      const candidates = runnable.filter(
        agent => agent.installation === installation.name,
      );
      const agent = candidates[index % candidates.length];
      const moved = context.random.int(MINUTE, 2 * DAY);
      const created = moved + context.random.int(HOUR, 3 * DAY);
      const shows = SESSION_MESSAGE_SHOWS[message];
      return {
        installation: installation.name,
        id: uuid(context),
        title: sessionTitle(shows, title(nameLength), nameLength),
        shows: shows.shows,
        agent: { namespace: agent.namespace, name: agent.name },
        state: 'ready',
        turn: 'completed',
        message,
        createdAt: isoAgo(context, created),
        updatedAt: isoAgo(context, moved),
      };
    },
  );
}

/**
 * Sessions whose newest turn's usage shows something of its own
 * (`SESSION_USAGES`), `count` per installation with a ready agent of a ready
 * organization: a completed turn, moved in the last two days. Drawn after
 * every other list, so adding them changed none.
 */
/**
 * Whether an agent's runtime reports a cost, as the claude harness does and
 * ADK does not: about one agent in three, by its name, so the Usage tables
 * show the Reported cost column and the agents that don't report one.
 */
export function fixtureRuntimeReportsCost(agent: {
  namespace: string;
  name: string;
}): boolean {
  return hashOf(`${agent.namespace}/${agent.name}`) % 3 === 0;
}

export function buildUsageSessions(
  context: BuilderContext,
  installations: readonly FixtureInstallation[],
  agents: readonly FixtureAgent[],
  organizations: readonly FixtureOrganization[],
  settings: BuilderSettings<SessionUsage> = {},
): FixtureSession[] {
  const title = createNamer(context.random);
  const runnable = runnableAgents(agents, organizations);
  return each(
    installations.filter(installation =>
      runnable.some(agent => agent.installation === installation.name),
    ),
    settings,
    { count: SESSION_USAGES.length, states: SESSION_USAGES },
    (installation, usage, nameLength, index) => {
      const candidates = runnable.filter(
        agent => agent.installation === installation.name,
      );
      let agent = candidates[index % candidates.length];
      if (usage === 'subscription') {
        // An agent whose runtime reports a cost, so the session would show
        // one but for the subscription; not the turn total's, which would
        // lose its own. Every session of the agent runs on the subscription.
        agent =
          candidates.find(
            candidate =>
              candidate !== candidates[0] &&
              fixtureRuntimeReportsCost(candidate),
          ) ?? agent;
        // Marked after the agents were drawn, as `seedAgents` marks them.
        agent.modelConfig = SUBSCRIPTION_MODEL_CONFIG;
      }
      const moved = context.random.int(MINUTE, 2 * DAY);
      const created = moved + context.random.int(HOUR, 3 * DAY);
      const shows = SESSION_USAGE_SHOWS[usage];
      return {
        installation: installation.name,
        id: uuid(context),
        title: sessionTitle(shows, title(nameLength), nameLength),
        shows: shows.shows,
        agent: { namespace: agent.namespace, name: agent.name },
        state: 'ready',
        turn: 'completed',
        usage,
        createdAt: isoAgo(context, created),
        updatedAt: isoAgo(context, moved),
      };
    },
  );
}

/** What a workflow's page shows of its state, the start of its note. */
const WORKFLOW_STATE_SHOWS: Record<WorkflowState, string> = {
  available: 'Every step calls a tool a connector offers',
  unavailable:
    'Validation warning: its last step calls a tool no connector offers',
};

const TAG_COUNTS = ['no tags', 'one tag', 'two tags'];

/**
 * What the Workflows list shows of a workflow's source, category and tags,
 * as {@link workflowGrouping} gave them: the end of its note.
 */
function workflowGroupingShows({
  gitops,
  category,
  tags,
}: Pick<FixtureWorkflow, 'category' | 'tags' | 'gitops'>): string {
  const source = gitops ? 'listed as GitOps' : 'listed as manually added';
  const count = TAG_COUNTS[tags.length] ?? `${tags.length} tags`;
  if (!category && tags.length === 0) {
    return `${source}, with neither a category nor tags`;
  }
  return `${source}, with ${category ? 'a category and ' : ''}${count}`;
}

/** muster workflows, `count` in each installation. */
export function buildWorkflows(
  context: BuilderContext,
  installations: readonly FixtureInstallation[],
  settings: BuilderSettings<WorkflowState> = {},
): FixtureWorkflow[] {
  const name = createNamer(context.random);
  return each(
    installations,
    settings,
    { count: 3, states: WORKFLOW_STATES },
    (installation, state, nameLength, index) => {
      const grouping = workflowGrouping(index, nameLength);
      return {
        installation: installation.name,
        name: name(nameLength).name,
        description: fixtureSentence(context.random),
        state,
        ...grouping,
        shows: `${WORKFLOW_STATE_SHOWS[state]}; ${workflowGroupingShows(grouping)}.`,
      };
    },
  );
}

const WORKFLOW_CATEGORIES = ['operations', 'reporting', 'maintenance'];
const WORKFLOW_TAGS = ['reports', 'rollouts', 'cleanup', 'audit', 'on-call'];
/** As long as a label value may be, for the long-names scenario. */
const LONG_WORKFLOW_CATEGORY =
  'scheduled-maintenance-and-reporting-across-every-organization';
const LONG_WORKFLOW_TAGS = ['quarterly-capacity-review-reports', 'rollouts'];

/**
 * A workflow's category, tags and source, from its place in the list: one in
 * four has all three, one only a tag, one a category from GitOps, one none.
 * Drawing no numbers, they leave the rest of the data set as it was.
 */
function workflowGrouping(
  index: number,
  nameLength: number,
): Pick<FixtureWorkflow, 'category' | 'tags' | 'gitops'> {
  const long = nameLength > 30;
  const category = long
    ? LONG_WORKFLOW_CATEGORY
    : WORKFLOW_CATEGORIES[Math.floor(index / 4) % WORKFLOW_CATEGORIES.length];
  const tag = (offset: number) =>
    WORKFLOW_TAGS[(index + offset) % WORKFLOW_TAGS.length];
  switch (index % 4) {
    case 0:
      return {
        category,
        tags: long ? LONG_WORKFLOW_TAGS : [tag(0), tag(1)],
        gitops: true,
      };
    case 1:
      return { tags: [long ? LONG_WORKFLOW_TAGS[0] : tag(0)], gitops: false };
    case 2:
      return { category, tags: [], gitops: true };
    default:
      return { tags: [], gitops: false };
  }
}

/**
 * Executions, `count` of each workflow. The name length setting does not
 * apply: an execution is named by its id.
 */
export function buildExecutions(
  context: BuilderContext,
  workflows: readonly FixtureWorkflow[],
  settings: BuilderSettings<ExecutionState> = {},
): FixtureExecution[] {
  return each(
    workflows,
    settings,
    { count: 3, states: EXECUTION_STATES },
    (workflow, state) => {
      // A run in progress started minutes ago and has run since.
      const started =
        state === 'inprogress'
          ? context.random.int(10 * 1000, 30 * MINUTE)
          : context.random.int(10 * MINUTE, 14 * DAY);
      const durationMs =
        state === 'inprogress' ? started : context.random.int(200, 2 * MINUTE);
      return {
        installation: workflow.installation,
        id: uuid(context),
        workflow: workflow.name,
        state,
        startedAt: isoAgo(context, started),
        ...(state !== 'inprogress' && {
          completedAt: isoAgo(context, started - durationMs),
        }),
        durationMs,
        stepCount: context.random.int(1, 6),
        ...(state === 'failed' && {
          error: `Step ${context.random.int(1, 3)} failed: the connector did not answer.`,
        }),
      };
    },
  );
}

/**
 * The installation whose muster is a muster 6; the others' are a muster 5,
 * as one portal talks to both.
 */
export const MUSTER_6_INSTALLATION = 'fennel';

/** What only a muster 6 run can be. */
const MUSTER_6_RUNS: ReadonlyArray<
  Pick<FixtureExecution, 'state' | 'dryRun' | 'subject' | 'waitingFor'>
> = [
  {
    state: 'waiting',
    subject: 'https://github.com/example/shop/issues/12',
    waitingFor: 'the signal approved',
  },
  { state: 'completed', dryRun: true },
  { state: 'cancelled' },
  { state: 'queued', waitingFor: 'room in the concurrency limit nightly' },
];

/**
 * The runs of {@link MUSTER_6_INSTALLATION} no muster 5 has, given to its
 * workflows in turn. They are seconds old, the first kind the newest, so a
 * workflow's page shows the first it was given as its last run. Made without
 * drawing numbers, so the rest of the data set stays as it is.
 */
export function buildMuster6Runs(
  context: BuilderContext,
  workflows: readonly FixtureWorkflow[],
): FixtureExecution[] {
  const own = workflows.filter(w => w.installation === MUSTER_6_INSTALLATION);
  if (own.length === 0) {
    return [];
  }
  return MUSTER_6_RUNS.map((run, index) => {
    const open = run.state === 'waiting' || run.state === 'queued';
    // Under ten seconds, so newer than any drawn execution.
    const age = 2_000 + index * 1_000;
    const durationMs = open ? 0 : 1_500;
    return {
      installation: MUSTER_6_INSTALLATION,
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      workflow: own[index % own.length].name,
      startedAt: isoAgo(context, age),
      ...(!open && { completedAt: isoAgo(context, age - durationMs) }),
      durationMs,
      stepCount: run.state === 'queued' ? 0 : 2,
      ...run,
    };
  });
}

/**
 * A toolset preset an installation's muster is configured with: a named
 * toolset, a list of selectors (`preset:`, `server:`, `workflow:`, `tool:`).
 */
export type FixtureToolsetPreset = {
  installation: string;
  name: string;
  description: string;
  selectors: string[];
};

const SERVING_CONNECTOR_STATES: ReadonlySet<ConnectorState> = new Set([
  'Connected',
  'Running',
]);

/**
 * The toolset presets of each installation's muster, made from its
 * connectors and workflows without drawing numbers, so the rest of the data
 * set stays as it is: one that resolves in full, one that builds on a
 * built-in preset, and one whose selectors match nothing for the person (a
 * connector waiting for their sign-in, one that is gone).
 */
export function buildToolsetPresets(
  installations: readonly FixtureInstallation[],
  connectors: readonly FixtureConnector[],
  workflows: readonly FixtureWorkflow[],
): FixtureToolsetPreset[] {
  return installations.flatMap(({ name: installation }) => {
    const own = connectors.filter(c => c.installation === installation);
    const serving = own.filter(c => SERVING_CONNECTOR_STATES.has(c.state));
    const signIn = own.find(c => c.state === 'Auth Required');
    const workflow = workflows.find(
      w => w.installation === installation && w.state === 'available',
    );
    return [
      {
        installation,
        name: 'daily-checks',
        description: 'The connector and the workflow the daily checks use.',
        selectors: [
          ...serving.slice(0, 1).map(c => `server:${c.name}`),
          ...(workflow ? [`workflow:${workflow.name}`] : []),
        ],
      },
      {
        installation,
        name: 'reviews',
        description: 'Every read-only tool, and everything of one connector.',
        selectors: [
          'preset:read-only',
          ...serving.slice(1, 2).map(c => `server:${c.name}`),
        ],
      },
      {
        installation,
        name: 'legacy-reports',
        description: 'The reporting connectors of an earlier setup.',
        selectors: [
          ...(signIn ? [`server:${signIn.name}`] : []),
          'server:retired-reports',
        ],
      },
    ];
  });
}
