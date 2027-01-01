import {
  buildAgents,
  buildConnectors,
  buildConnectorFamilies,
  buildOrganizationConnectors,
  buildPublicConnectors,
  buildExecutions,
  buildMuster6Runs,
  buildInstallations,
  buildMessageSessions,
  buildUsageSessions,
  buildOrganizations,
  buildSessions,
  buildToolsetPresets,
  buildTurnSessions,
  buildWorkflows,
  numberRepeatedTitles,
  SESSION_LATER_TURNS,
  type AgentBuilderSettings,
  type BuilderSettings,
  type ConnectorState,
  type ExecutionState,
  type FixtureAgent,
  type FixtureConnector,
  type FixtureExecution,
  type FixtureInstallation,
  type FixtureOrganization,
  type FixtureSession,
  type FixtureToolsetPreset,
  type FixtureWorkflow,
  type InstallationState,
  type OrganizationState,
  type SessionMessage,
  type SessionUsage,
  type SessionState,
  type SessionTurn,
  type WorkflowState,
  seedCodingHarness,
} from './builders';
import {
  buildRepositories,
  buildRepositoryOwners,
  buildSkillRepositories,
  buildToolchainSources,
  buildToolchains,
  buildWorkspaces,
  seedDefaultToolchains,
  type FixtureRepository,
  type FixtureRepositoryOwner,
  type FixtureSkillRepository,
  type FixtureToolchain,
  type FixtureToolchainSource,
  type FixtureWorkspace,
  type SkillRepositoryState,
  type ToolchainSourceState,
  type WorkspaceState,
} from './managerBuilders';
import {
  buildHosting,
  type FixtureHostingData,
  type FixtureHostingSettings,
} from './hostingBuilders';
import { buildModels, type FixtureModelConfig } from './modelBuilders';
import {
  buildEgressPolicies,
  buildEgressReadFailures,
  type FixtureEgressPolicy,
  type FixtureEgressReadFailure,
} from './networkPolicyBuilders';
import {
  buildRemovedNamespaces,
  type FixtureRemovedNamespace,
} from './gatewayUsage';
import {
  buildClusters,
  type FixtureCluster,
  type FixtureClusterSettings,
} from './clusterBuilders';
import {
  buildRbacBindings,
  type FixtureRbacBinding,
  type FixtureRbacSettings,
} from './rbacBuilders';
import {
  buildApps,
  type FixtureApp,
  type FixtureAppSettings,
} from './appBuilders';
import {
  buildCatalogEntities,
  type FixtureCatalogEntity,
  type FixtureCatalogSettings,
} from './catalogBuilders';
import { createRandom } from './random';

/**
 * Everything fixture mode serves, in one place, so every fixture API and tool
 * handler tells the same story: the agents an organization lists are the
 * agents whose sessions kagent lists, and so on. Plain records, not any
 * client's answer: each fixture maps them onto the type its client reads.
 */
export type FixtureDataSet = {
  /** The time the data set counts back from, in ms. */
  now: number;
  installations: FixtureInstallation[];
  organizations: FixtureOrganization[];
  agents: FixtureAgent[];
  /** muster's own connectors, in its namespace. */
  connectors: FixtureConnector[];
  /**
   * The connectors of the organizations' own namespaces, then those of their
   * public namespaces.
   */
  organizationConnectors: FixtureConnector[];
  /**
   * The instances of the connector families, in muster's namespace: listed
   * apart from `connectors`, as the portal lists each family as one.
   */
  connectorFamilies: FixtureConnector[];
  sessions: FixtureSession[];
  workflows: FixtureWorkflow[];
  executions: FixtureExecution[];
  /** muster's toolset presets, made from the connectors and workflows. */
  toolsetPresets: FixtureToolsetPreset[];
  /** The owners on the provider instances, the same in every installation. */
  repositoryOwners: FixtureRepositoryOwner[];
  repositories: FixtureRepository[];
  workspaces: FixtureWorkspace[];
  toolchainSources: FixtureToolchainSource[];
  toolchains: FixtureToolchain[];
  skillRepositories: FixtureSkillRepository[];
  /**
   * The Cluster API clusters of each installation: its management cluster,
   * workload clusters, and model hosting's GPU clusters among them.
   */
  clusters: FixtureCluster[];
  /** The RBAC bindings of each installation's management cluster. */
  rbacBindings: FixtureRbacBinding[];
  /**
   * The apps of each installation: Apps, HelmReleases and workloads only
   * Mimir reports, on its management cluster and a workload cluster. Made
   * from the clusters alone (`buildApps`).
   */
  apps: FixtureApp[];
  /**
   * The software catalog's entities, the same for every installation: the
   * catalog is the portal's own. Made from fixed templates
   * (`buildCatalogEntities`).
   */
  catalogEntities: FixtureCatalogEntity[];
  /**
   * The models (ModelConfigs) of each installation's namespaces. Made from
   * the organizations alone (`buildModels`), as agent-manager's fixture
   * makes them again from the organizations it starts with.
   */
  models: FixtureModelConfig[];
  /**
   * The namespaces of organizations removed since, which the gateway's usage
   * still names. Made from the installations and organizations alone
   * (`buildRemovedNamespaces`).
   */
  removedNamespaces: FixtureRemovedNamespace[];
  /**
   * The network policies (EgressPolicies) of the platform's and the
   * organizations' namespaces. Made from the installations and
   * organizations alone (`buildEgressPolicies`).
   */
  egressPolicies: FixtureEgressPolicy[];
  /** The namespaces whose network policies cannot be read. */
  egressReadFailures: FixtureEgressReadFailure[];
} & FixtureHostingData;

/** The settings of a data set: the seed, "now", and each builder's. */
export type FixtureDataSetSettings = {
  /** The same seed and `now` give the same data set. */
  seed?: number;
  /** What the timestamps count back from, in ms; the current time if left out. */
  now?: number;
  installations?: BuilderSettings<InstallationState>;
  /** Per installation. */
  organizations?: BuilderSettings<OrganizationState>;
  /** Per organization with a namespace. */
  agents?: AgentBuilderSettings;
  /** Per installation. */
  connectors?: BuilderSettings<ConnectorState>;
  /** Per ready agent of a ready organization. */
  sessions?: BuilderSettings<SessionState>;
  /**
   * Per installation with a ready agent of a ready organization: sessions
   * whose newest turn takes each state, beside `sessions`.
   */
  turnSessions?: BuilderSettings<SessionTurn>;
  /**
   * Per installation with a ready agent of a ready organization: sessions
   * whose user message shows something of its own, beside the others.
   */
  messageSessions?: BuilderSettings<SessionMessage>;
  /**
   * Per installation with a ready agent of a ready organization: sessions
   * whose newest turn's usage shows something of its own, beside the others.
   */
  usageSessions?: BuilderSettings<SessionUsage>;
  /**
   * Per installation with a ready agent of a ready organization: sessions
   * whose newest turn is in each of `SESSION_LATER_TURNS`.
   */
  laterTurnSessions?: BuilderSettings<SessionTurn>;
  /** Per installation. */
  workflows?: BuilderSettings<WorkflowState>;
  /** Per workflow. */
  executions?: BuilderSettings<ExecutionState>;
  /** Per provider instance. */
  repositoryOwners?: BuilderSettings<FixtureRepositoryOwner['kind']>;
  /** Per owner. */
  repositories?: BuilderSettings<'repository'>;
  /** Per ready organization the person is a member of. */
  workspaces?: BuilderSettings<WorkspaceState>;
  /** Per installation. */
  toolchainSources?: BuilderSettings<ToolchainSourceState>;
  /** Per offered source whose toolchains can be read. */
  toolchains?: BuilderSettings<'written' | 'handWritten'>;
  /** Per installation. */
  skillRepositories?: BuilderSettings<SkillRepositoryState>;
  /** Per skill repository that lists its skills. */
  skills?: { count?: number; nameLength?: number };
} & FixtureHostingSettings &
  FixtureClusterSettings &
  FixtureRbacSettings &
  FixtureAppSettings &
  FixtureCatalogSettings;

/** The seed of the base data set. */
export const BASE_SEED = 20261114;

/** Builds a data set; every setting left out takes the base data set's. */
export function createFixtureDataSet(
  settings: FixtureDataSetSettings = {},
): FixtureDataSet {
  const context = {
    random: createRandom(settings.seed ?? BASE_SEED),
    now: settings.now ?? Date.now(),
  };
  const installations = buildInstallations(context, settings.installations);
  const organizations = buildOrganizations(
    context,
    installations,
    settings.organizations,
  );
  const agents = buildAgents(context, organizations, settings.agents);
  const workflows = buildWorkflows(context, installations, settings.workflows);
  const connectors = buildConnectors(
    context,
    installations,
    settings.connectors,
  );
  const sessions = buildSessions(
    context,
    agents,
    organizations,
    settings.sessions,
  );
  const executions = [
    ...buildExecutions(context, workflows, settings.executions),
    ...(settings.executions?.count === 0
      ? []
      : buildMuster6Runs(context, workflows)),
  ];
  // The managers' lists draw after the rest, so adding them left the
  // earlier lists as they were.
  const repositoryOwners = buildRepositoryOwners(
    context,
    settings.repositoryOwners,
  );
  const repositories = buildRepositories(
    context,
    repositoryOwners,
    settings.repositories,
  );
  const toolchainSources = buildToolchainSources(
    context,
    installations,
    settings.toolchainSources,
  );
  const workspaces = buildWorkspaces(
    context,
    organizations,
    repositoryOwners,
    repositories,
    settings.workspaces,
  );
  const toolchains = buildToolchains(
    context,
    toolchainSources,
    settings.toolchains,
  );
  seedDefaultToolchains(agents, toolchains);
  const skillRepositories = buildSkillRepositories(
    context,
    installations,
    settings.skillRepositories,
    settings.skills,
  );
  // Drawn last, so adding them left every other list as it was.
  const turnSessions = buildTurnSessions(
    context,
    installations,
    agents,
    organizations,
    settings.turnSessions,
  );
  // Model hosting draws after them, so adding it left the lists above as
  // they were.
  const hosting = buildHosting(context, installations, organizations, settings);
  // The clusters draw after model hosting, whose GPU clusters they list,
  // so adding them left every list above as it was.
  const clusters = buildClusters(
    context,
    installations,
    organizations,
    hosting.gpuClusters,
    settings,
  );
  // Drawn after the clusters, so adding them left every list above as it was.
  const messageSessions = buildMessageSessions(
    context,
    installations,
    agents,
    organizations,
    settings.messageSessions,
  );
  // Drawn after the message sessions, so adding them left every list above
  // as it was.
  const usageSessions = buildUsageSessions(
    context,
    installations,
    agents,
    organizations,
    settings.usageSessions,
  );
  // Drawn last, so adding them left every list above as it was.
  const laterTurnSessions = buildTurnSessions(
    context,
    installations,
    agents,
    organizations,
    settings.laterTurnSessions,
    SESSION_LATER_TURNS,
  );
  const allSessions = numberRepeatedTitles([
    ...sessions,
    ...turnSessions,
    ...messageSessions,
    ...usageSessions,
    ...laterTurnSessions,
  ]);
  seedCodingHarness(agents, allSessions);
  for (const installation of installations) {
    const first = toolchains.find(
      toolchain => toolchain.installation === installation.name,
    );
    const session = allSessions.find(
      candidate => candidate.installation === installation.name,
    );
    if (first && session) {
      session.toolchains = [
        {
          name: first.name,
          version: first.versions[0],
          image: `registry.example.com/fixture-toolchains/${first.name}@sha256:${'a'.repeat(64)}`,
        },
      ];
    }
  }
  return {
    now: context.now,
    installations,
    organizations,
    agents,
    connectors,
    organizationConnectors: [
      ...buildOrganizationConnectors(
        installations,
        organizations,
        settings.connectors,
      ),
      ...buildPublicConnectors(installations, settings.connectors),
    ],
    connectorFamilies: buildConnectorFamilies(
      installations,
      settings.connectors,
    ),
    sessions: allSessions,
    workflows,
    executions,
    toolsetPresets: buildToolsetPresets(installations, connectors, workflows),
    repositoryOwners,
    repositories,
    workspaces,
    toolchainSources,
    toolchains,
    skillRepositories,
    clusters,
    // Each installation's from a seed of its own: they draw nothing here.
    rbacBindings: buildRbacBindings(context, installations, clusters, settings),
    // Made from the clusters alone: they draw nothing here.
    apps: buildApps(context, clusters, settings),
    // Fixed templates: they draw nothing here.
    catalogEntities: buildCatalogEntities(settings),
    models: buildModels(installations, organizations, agents),
    removedNamespaces: buildRemovedNamespaces(installations, organizations),
    egressPolicies: buildEgressPolicies(installations, organizations),
    egressReadFailures: buildEgressReadFailures(installations, organizations),
    ...hosting,
  };
}

let base: FixtureDataSet | undefined;

/**
 * The base data set every fixture handler reads: the served installations,
 * each with organizations, agents, connectors, sessions, workflows,
 * executions, workspaces, toolchains and skill repositories in every state.
 * Built once, on first read, counting back from that moment.
 */
export function baseDataSet(): FixtureDataSet {
  base ??= createFixtureDataSet();
  return base;
}

/** Whether a data set says an installation's muster is not reachable from the portal. */
export function isUnreachableInstallation(
  data: FixtureDataSet,
  installation: string,
): boolean {
  return data.installations.some(
    i => i.name === installation && i.state === 'unreachable',
  );
}

/**
 * The 503 muster-backend answers for an installation its probe reports
 * unreachable from the portal, as the real client throws it.
 */
export function unreachableInstallationError(installation: string): Error {
  return Object.assign(
    new Error(
      `${installation} did not answer: not reachable from this portal (timeout)`,
    ),
    { name: 'ServiceUnavailableError', status: 503 },
  );
}

/** The items of a data set's list in one installation. */
export function inInstallation<T extends { installation: string }>(
  items: readonly T[],
  installation: string,
): T[] {
  return items.filter(item => item.installation === installation);
}
