// NFS plugin (default + named)
export { gsPlugin as default } from './plugin';
export { gsPlugin } from './plugin';

// Raw StepLayout component for scaffolder page override
export { StepLayout } from './components/scaffolder/StepLayout/StepLayout';
export { ReviewStep } from './components/scaffolder/ReviewStep';
export { useStartTemplateTask } from './components/scaffolder/hooks/useStartTemplateTask';
export { TemplateSignInError } from './apis/scaffolder/TemplateSignInError';

export { DiscoveryApiClient as GSDiscoveryApiClient } from './apis/discovery/DiscoveryApiClient';
export { ScaffolderApiClient as GSScaffolderApiClient } from './apis/scaffolder/ScaffolderApiClient';
export {
  gsAuthApiRef,
  gsFallbackSignInAuthApiRef,
  gsAuthProvidersApiRef,
  type GSAuthProvidersApi,
  type MainSessionEnd,
  type MainSessionEndReason,
} from './apis/auth/types';
export { useMainSessionEnd } from './apis/auth/mainSessionEnd';
export {
  LocalStorageSignInConnectorMemory,
  SIGN_IN_CONNECTOR_STORAGE_KEY,
  type SignInConnectorMemory,
} from './apis/auth/signInConnectorMemory';
export {
  asLoginRequestCaller,
  asLoginRequestCallerApi,
  LOGIN_REQUESTED_BY_ATTRIBUTE,
  type LoginRequestCaller,
} from './apis/auth/loginRequestCaller';
export {
  useInstallations,
  type InstallationConfig,
  type InstallationCurrency,
  type UseInstallationsResult,
} from './apis/installations';
export { SignedInConfigLoader } from './components/SignedInConfigLoader';
// One inventory of the Agent Platform components per installation (one
// `GET /apis` each, home first), consumed by the agent-platform and muster
// plugins to decide which installations to query.
export {
  useInstallationInventory,
  useHomeInstallation,
  findHomeInstallation,
  installationInventoryQueryKey,
  INSTALLATION_INVENTORY_QUERY_KEY_PREFIX,
  INSTALLATION_INVENTORY_STALE_TIME_MS,
  INVENTORY_PROBE_PATH,
  InventoryProbeError,
  isInventoryAuthError,
  parseApiGroupList,
  isPlatformComponents,
  NO_PLATFORM_COMPONENTS,
  PLATFORM_API_GROUPS,
  PLATFORM_COMPONENTS,
  classifyInventoryFailure,
  inventoryFailureCopy,
  selectInventoryFailure,
  type InstallationInventory,
  type InstallationInventoryEntry,
  type InstallationProbeState,
  type InventoryFailure,
  type InventoryFailureCopy,
  type InventoryFailureKind,
  type PlatformComponent,
  type PlatformComponents,
  type SelectInventoryFailureOptions,
  type UseHomeInstallationResult,
} from './apis/installationInventory';
// The gate a section renders when the installation it would read could not
// be asked which platform components it runs (a rejected token, a refused
// read): names the installation, quotes the reason, offers the remedy.
export {
  InventoryFailureGate,
  type InventoryFailureGateProps,
} from './components/InventoryFailureGate';
export {
  InstallationInventoryGate,
  type InstallationInventoryGateProps,
} from './components/InstallationInventoryGate';
// The Agent Platform section's one installation scope (`'all'` or a pinned
// installation), read by the agent-platform tabs and the muster section
// alike. A module store, not a React context: the two plugins share a page
// but not a provider tree.
export {
  useInstallationScope,
  useInstallationScopeUrlSync,
  SharedInstallationScope,
  applyInstallationScope,
  describeInstallationScopeOption,
  installationsSwitchedOffWithComponent,
  installationsWithComponent,
  installationsWithoutComponent,
  isPlatformInstallation,
  selectPlatformInstallations,
  setInstallationScope,
  getInstallationScopeSnapshot,
  subscribeInstallationScope,
  readStoredInstallationScope,
  ALL_INSTALLATIONS,
  INSTALLATION_SCOPE_SEARCH_PARAM,
  INSTALLATION_SCOPE_STORAGE_KEY,
  USAGE_INSTALLATION_SCOPE_STORAGE_KEY,
  PLATFORM_COMPONENT_LABELS,
  PLATFORM_SCOPE_COMPONENTS,
  __resetInstallationScopeForTests,
  type InstallationScope,
  type InstallationScopeId,
  type InstallationScopeState,
  type UseInstallationScopeResult,
} from './apis/installationScope';
export {
  InstallationScopeSelect,
  ALL_INSTALLATIONS_LABEL,
  type InstallationScopeSelectProps,
} from './components/InstallationScopeSelect';
export {
  clusterAccessStatusApiRef,
  type ClusterAccessStatusApi,
  type ClusterAccessStatusEntry,
  type ClusterAccessState,
  type ClusterAccessTone,
  useClusterAccessStatus,
  useSignInAgain,
  CLUSTER_ACCESS_OFF_LABEL,
  CLUSTER_ACCESS_STATE_LABELS,
  CLUSTER_ACCESS_STATE_ORDER,
  CLUSTER_ACCESS_STATE_TONES,
  CLUSTER_ACCESS_SUMMARY_LABELS,
  showsAccessReason,
} from './apis/clusterAccessStatus';
export {
  mutedInstallationsApiRef,
  type MutedInstallationsApi,
  useMutedInstallations,
} from './apis/mutedInstallations';
export {
  ClusterAccessStatusSidebarItem,
  ClusterAccessConnector,
} from './components/ClusterAccessStatus';
export { KubernetesClient } from './apis/kubernetes/KubernetesClient';
// The cluster of a cluster page, for the actions other plugins attach to
// `page:gs/clusters` (input `clusterActions`).
export {
  useClusterPageTarget,
  type ClusterPageTarget,
} from './components/clusters/ClusterDetailsPage/useClusterPageTarget';
export { createCustomEntityPresentationRenderer as createGSEntityPresentationRenderer } from './apis/entityPresentation';
export { CustomCatalogPage as GSCustomCatalogPage } from './components/catalog/CustomCatalogPage';
export { ResourcesCard as GSHomePageResources } from './components/home/ResourcesCard';
export { ProviderSettings as GSProviderSettings } from './components/ProviderSettings';
export { useDisabledInstallations } from './components/hooks/useDisabledInstallations';
export {
  PLATFORM_CLUSTER_PAGE_TABS,
  PlatformClusterRoute,
  PlatformClustersPanel,
  PlatformClustersProvider,
  PlatformLinksProvider,
  usePlatformClustersCount,
} from './components/platform';
export type { PlatformLinks } from './components/platform';
// Helm chart OCI resolution (tags + default values from the values-schema
// annotation), reused by the agent-platform create flow.
export { useHelmChartTags } from './components/hooks/useHelmChartTags';
export { useHelmChartValuesYaml } from './components/hooks/useHelmChartValuesYaml';
// The Mimir/PromQL query layer, reused by the agent-platform plugin's LLM
// usage views. The hooks own the `mimirEnabled` gate and the per-installation
// OIDC token, so a consumer only supplies an installation and a query; the
// metric constants come with them because the central registry
// (`mimirMetrics.ts` in gs-common) is where a queried metric must be declared.
export { useMimirQuery } from './components/hooks/useMimirQuery';
export { useMimirRangeQuery } from './components/hooks/useMimirRangeQuery';
export { useMimirAvailable } from './components/hooks/useMimirAvailable';
export { sanitizePromQLValue } from './components/hooks/promql';
export {
  AgentgatewayGenAiClientTokenUsage,
  AgentgatewayGenAiClientCostUsdTotal,
  AgentgatewayGenAiServerRequestDuration,
  AgentgatewayGenAiServerTimePerOutputToken,
  AgentgatewayRequestsTotal,
  AgentgatewayCostCatalogLookupsTotal,
  KubeNamespaceCreated,
} from '@giantswarm/backstage-plugin-gs-common';
export type {
  MimirMetricSample,
  MimirMatrixSample,
  MimirQueryResponse,
  MimirRangeQueryResponse,
} from './apis/mimir/types';
