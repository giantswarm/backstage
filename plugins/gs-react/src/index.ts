export {
  getSignedInConfig,
  getSignedInConfigSnapshot,
  setSignedInConfig,
  subscribeSignedInConfig,
  useSignedInConfig,
  useCredentialPages,
  __resetSignedInConfigForTests,
  type UseSignedInConfigResult,
} from './signedInConfig';
export {
  ID_TOKEN_EXPIRY_SKEW_MS,
  hasIdTokenLifetimeLeft,
  idTokenExpiresAt,
  idTokenLifetimeLeft,
  isIdTokenExpired,
} from './idToken/idTokenExpiry';
export {
  InstallationColumnsBlueprint,
  installationColumnsDataRef,
  type InstallationColumns,
  type InstallationRow,
  type UseInstallationColumns,
} from './installationColumns';
// The cluster of a cluster page, which gs provides to the actions other
// plugins attach to `page:gs/clusters` (input `clusterActions`).
export {
  ClusterPageTargetProvider,
  useClusterPageTarget,
  type ClusterPageTarget,
} from './clusterPageTarget';
export {
  USAGE_WINDOW_OPTIONS,
  USAGE_WINDOW_PARAM,
  DEFAULT_USAGE_WINDOW_DAYS,
  USAGE_MONTHS_OFFERED,
  parseUsageWindowParam,
  formatUsageWindowParam,
  usageDataStart,
  usageMonthOf,
  previousUsageMonth,
  usageMonthOptions,
  usageMonthBounds,
  parseUsageWindow,
  formatUsageWindow,
  usageWindowDaysOnly,
  usageMonthLabel,
  lastDaysLabel,
  lastDaysNoun,
  usageWindowNoun,
  usageWindowPhrase,
} from './usageWindow/usageWindow';
export type {
  UsageWindowDays,
  UsageDataStart,
  UsageMonth,
  UsageWindow,
  UsageMonthBounds,
} from './usageWindow/usageWindow';
// The portal's sign-in: the API refs gs registers the implementations of, and
// why the main session ended while the page was open.
export * from './apis/auth';
export * from './apis/installations';
// One inventory of the Agent Platform components per installation (one
// `GET /apis` each, home first), which the plugins read to decide which
// installations to query.
export * from './apis/installationInventory';
// The Agent Platform section's one installation scope (`'all'` or a pinned
// installation), read by every plugin of the section. A module store, not a
// React context: the plugins share a page but not a provider tree.
export * from './apis/installationScope';
export * from './apis/clusterAccessStatus';
export * from './apis/mutedInstallations';
// The Mimir/PromQL query layer. The hooks own the `mimirEnabled` gate and the
// per-installation OIDC token, so a consumer only supplies an installation
// and a query. A queried metric must be declared in the central registry
// (`mimirMetrics.ts` in gs-common).
export * from './apis/mimir';
export * from './hooks';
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
export {
  InstallationScopeSelect,
  ALL_INSTALLATIONS_LABEL,
  type InstallationScopeSelectProps,
} from './components/InstallationScopeSelect';
