---
'@giantswarm/backstage-plugin-gs-react': minor
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-muster': patch
'@giantswarm/backstage-plugin-bot-prs': patch
'@giantswarm/backstage-plugin-review-queue': patch
'@giantswarm/backstage-plugin-cluster-manager': patch
'@giantswarm/backstage-plugin-agent-platform': patch
---

The installation and session APIs move from gs to gs-react: the installations and their config store, the installation scope and `SharedInstallationScope`, the installation inventory and the home installation, the muted installations and the cluster access status (API refs, types and hooks), `gsAuthApiRef`, `gsFallbackSignInAuthApiRef`, `gsAuthProvidersApiRef` with their types and `useMainSessionEnd`, `mimirApiRef` with the Mimir response types and the query hooks `useMimirQuery`, `useMimirRangeQuery` and `useMimirAvailable`, `sanitizePromQLValue`, and the components `InventoryFailureGate`, `InstallationInventoryGate` and `InstallationScopeSelect`. gs keeps registering the API implementations. BREAKING (`@giantswarm/backstage-plugin-gs`): these symbols are no longer exported from gs, and neither are the Agentgateway metric constants and `KubeNamespaceCreated`, which come from gs-common. muster, bot-prs and review-queue no longer depend on gs.
