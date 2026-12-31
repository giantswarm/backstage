/**
 * The fixture mode's data (docs/fixtures.md): builders and the seeded base
 * data set every fixture handler shares. A subpath of its own
 * (`@giantswarm/backstage-plugin-gs-common/fixtures`) so nothing reaches a
 * production build through the package's main entry; only fixture modules
 * and tests import it. It exports what the fixtures of other packages read.
 */
export {
  AGENT_STATES,
  CONNECTOR_STATES,
  DAY,
  FIXTURE_CONNECTOR_FAMILY,
  FOREIGN_ORGANIZATION,
  FOREIGN_PUBLIC_AGENT,
  FIXTURE_UPDATE_CONNECTOR,
  fixturePublicAgentsOf,
  fixturePublicNamespaceOf,
  organizationShows,
  OWN_PUBLIC_AGENT,
  MINUTE,
  MUSTER_6_INSTALLATION,
  SESSION_MESSAGES,
  SESSION_USAGES,
  SUBSCRIPTION_MODEL_CONFIG,
  fixtureRuntimeReportsCost,
  SESSION_TURNS,
  SESSION_LATER_TURNS,
  OLDER_AGENT_MANAGER_INSTALLATION,
  ORGANIZATION_PULL_REQUEST_INSTALLATION,
  UNCONFIRMED_AGENT_INSTALLATION,
  WITHOUT_TOOL_APPROVAL,
  type AgentSeed,
  type AgentState,
  type ConnectorState,
  type FixtureAgent,
  type FixtureConnector,
  type FixtureExecution,
  type FixtureInstallation,
  type FixtureOrganization,
  type FixturePublicAgent,
  type FixtureSession,
  type FixtureShows,
  type GovernanceMode,
  type FixtureToolsetPreset,
  type FixtureWorkflow,
  type OrganizationRole,
  type OrganizationSeed,
  type SessionMessage,
  type SessionUsage,
  type SessionTurn,
} from './builders';
export {
  baseDataSet,
  createFixtureDataSet,
  inInstallation,
  isUnreachableInstallation,
  unreachableInstallationError,
  type FixtureDataSet,
  type FixtureDataSetSettings,
} from './dataSet';
export {
  FIXTURE_PROVIDERS,
  isWorkspaceOrganization,
  type FixtureProvider,
  type FixtureRepository,
  type FixtureRepositoryOwner,
  type FixtureSkill,
  type FixtureSkillRepository,
  type FixtureToolchain,
  type FixtureToolchainSource,
  type FixtureWorkspace,
  type FixtureWorkspaceSource,
} from './managerBuilders';
export {
  CACHE_CLAIM_STATES,
  FIXTURE_ACCELERATORS,
  FIXTURE_OLLAMA_MODELS,
  FIXTURE_SERVING_PRESETS,
  GPU_POOL_STATES,
  HOSTED_MODEL_STATES,
  MODEL_BACKEND_STATES,
  type FixtureCacheClaim,
  type FixtureGpuCluster,
  type FixtureGpuPool,
  type FixtureHostedModel,
  type FixtureModelBackend,
  type FixtureServingPreset,
} from './hostingBuilders';
export {
  buildEgressPolicies,
  buildEgressReadFailures,
  CREDENTIAL_EGRESS_POLICY,
  WITHOUT_EGRESS_POLICIES,
  type FixtureEgressDestination,
  type FixtureEgressPolicy,
  type FixtureEgressReadFailure,
} from './networkPolicyBuilders';
export {
  buildModels,
  FIXTURE_MODEL_CONFIG,
  FIXTURE_PLATFORM_NAMESPACE,
  HELM_PLATFORM_MODEL,
  INCOMPLETE_MODEL,
  INCOMPLETE_MODEL_INSTALLATION,
  INCOMPLETE_ORGANIZATION_MODEL,
  MODEL_STATES,
  UNUSED_VERTEX_MODEL,
  SHARED_KEY_MODEL,
  type FixtureModelConfig,
  type ModelState,
} from './modelBuilders';
export {
  counterIncreaseOf,
  counterValueAt,
  FIXTURE_AGENT_MODEL,
  FIXTURE_PERSON_EMAIL,
  GATEWAY_HISTORY_DAYS,
  gatewayDaysOf,
  gatewaySeries,
  gatewaySeriesOf,
  labelKey,
  REMOVED_ORGANIZATION_NAMESPACE,
  type FixtureCounterSeries,
  type FixtureGatewayDay,
  type FixtureRemovedNamespace,
} from './gatewayUsage';
export { namespaceSeries, namespaceSeriesOf } from './namespaceSeries';
export {
  egressRefusalSeries,
  egressRefusalSeriesOf,
  egressSessionAgentsOf,
  FOREIGN_SESSION_ID,
  RESTRICTED_AGENT,
  RESTRICTED_SESSION_ID,
} from './egressRefusalSeries';
export {
  CLUSTER_STATES,
  MANAGEMENT_ORGANIZATION,
  type ClusterState,
  KARPENTER_MAX_PODS,
  type FixtureCluster,
  type FixtureClusterNode,
  type FixtureClusterPool,
  fixtureClusterNamespaceOf,
} from './clusterBuilders';
export {
  FIXTURE_CLUSTER_UNINSTALL_MS,
  fixtureClusterDeletionOf,
  fixtureClusterDeletionsKey,
  fixtureClusterRemovalCommitted,
  recordFixtureClusterRemovalCommitted,
  requestFixtureClusterDeletion,
  type FixtureClusterDeletion,
} from './clusterDeletions';
export {
  type FixtureRbacBinding,
  type FixtureRbacSubject,
} from './rbacBuilders';
export { clusterNodeSeries, clusterNodeSeriesOf } from './clusterNodeSeries';
export {
  fixtureMimirQueryFailure,
  gatewayApiSeries,
  gatewayApiSeriesOf,
} from './gatewayApiSeries';
export { workloadSeries, workloadSeriesOf } from './workloadSeries';
export {
  buildApps,
  FIXTURE_APPS_PER_INSTALLATION,
  fixtureAppPath,
  type FixtureApp,
  type FixtureAppSource,
  type FixtureAppState,
  type FixtureAppUsage,
  type FixtureWorkloadKind,
} from './appBuilders';
export {
  buildCatalogEntities,
  type FixtureCatalogEntity,
  type FixtureCatalogSettings,
  UNREADABLE_CATALOG_ENTITY,
} from './catalogBuilders';
export {
  FIXTURE_INDEX_PAGES,
  type FixtureIndexPage,
  type FixtureIndexRow,
} from './fixturesIndex';
export { capitalize, createNamer, fitName } from './names';
export { createRandom, hashOf, type FixtureRandom } from './random';
export {
  fixtureDataSet,
  fixtureScenario,
  fixtureScenarioError,
  onFixtureScenarioReset,
  scenarioDataSet,
  setFixtureScenarioForTests,
  withFixtureScenario,
} from './scenarios';
