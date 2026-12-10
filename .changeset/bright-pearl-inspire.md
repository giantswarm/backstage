---
'@giantswarm/backstage-plugin-muster-react': minor
'@giantswarm/backstage-plugin-muster': minor
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-cluster-manager': patch
'@giantswarm/backstage-plugin-bot-prs': patch
'@giantswarm/backstage-plugin-review-queue': patch
'app': patch
---

New web library `@giantswarm/backstage-plugin-muster-react` with the gateway-client half of muster: `musterApiRef`, `musterAuthProvidersApiRef`, the client and the errors of a call through muster, server availability (`useMusterServerAvailability`), the installations muster serves (`useMusterInstallations`), polling (`musterPollingOptions`), the sign-in to an MCP server (`ServerSignIn`, `useServerSignIn`, `McpAuthDialog` and `LazyMcpAuthDialog`, `ConnectorSignInAlert`, `ProviderAppConnections`), the shared components (`ToolTable`, `ConnectorLogo`, `ConnectorLogoStack`, `ApprovalBadge`, `ApprovalRadioGroup`), the connector name, key, owner and address helpers, the fixture MCP server types, and the plumbing of manager calls (`useMusterPluginApi`, `PortalSessionEndedError` and the portal session helpers, `GitOpsCommit`). Its `./testUtils` entry has `signInLands` and `musterWithSignInLands`. muster keeps registering the API implementations. BREAKING (`@giantswarm/backstage-plugin-muster`): these symbols are no longer exported from muster, nor are the re-exports of other libraries' symbols (`EffectBadge`, `MarkerBadge`, `TOOL_EFFECT_LABELS`, `toneColors` from ui-react; `connectorIconOf`, `PLATFORM_OWNER_KEY`, the approval and unauthorized types from gs-common; `isSessionExpiredError` from kubernetes-react), and its `./testUtils` entry no longer has `signInLands`. agent-platform, cluster-manager, bot-prs and review-queue import the gateway client from muster-react; cluster-manager, bot-prs and review-queue no longer depend on muster.
