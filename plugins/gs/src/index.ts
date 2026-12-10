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
export { SignedInConfigLoader } from './components/SignedInConfigLoader';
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
