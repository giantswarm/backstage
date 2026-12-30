# @giantswarm/backstage-plugin-gs-react

## 0.2.0

### Minor Changes

- 28ffdfe: Customize › Network policies › Blocked outgoing connections lists the destinations the egress gateway refused to agents in the last 24 hours, 7 or 30 days, with attempts, agents, sessions, last seen and whether an egress setting can allow each; a destination's page lists the agents with what allows it and the sessions. Network policies points to it when something was refused in the last 30 days. gs-react adds `useMimirRangeQueryFn`; gs-common registers the refusal counter and its fixture series, which gs's fixture Mimir serves. agent-platform-backend adds `GET /kagent/session-agents`: each session's id and agent, everyone's included, where kagent grants the person `SessionAllCreators`, so the destination page names the agent of someone else's session.
- 6624da6: `useClusterPageTarget` and `ClusterPageTarget` move from gs to gs-react, with `ClusterPageTargetProvider`, which gs's cluster providers render on the classic cluster page and the Platform section's. `useClusterPageTarget` throws outside a cluster page. BREAKING (`@giantswarm/backstage-plugin-gs`): gs no longer exports `useClusterPageTarget` and `ClusterPageTarget`. cluster-manager reads the cluster from gs-react and no longer depends on gs.
- 7afecae: The consent dialog and the chat's URL prompt name an address on an installation's credential-api origin, `gs.installations.<name>.agentPlatform.credentialApi.origin`, as "Credential page of <installation>". The signed-in config now serves that origin. `ExternalUrlConsentRequest.purpose` is removed: the origin decides, and `ExternalUrlConsentDialogHost` takes the installations' credential pages as `credentialPages`.
- 057b19d: The installation and session APIs move from gs to gs-react: the installations and their config store, the installation scope and `SharedInstallationScope`, the installation inventory and the home installation, the muted installations and the cluster access status (API refs, types and hooks), `gsAuthApiRef`, `gsFallbackSignInAuthApiRef`, `gsAuthProvidersApiRef` with their types and `useMainSessionEnd`, `mimirApiRef` with the Mimir response types and the query hooks `useMimirQuery`, `useMimirRangeQuery` and `useMimirAvailable`, `sanitizePromQLValue`, and the components `InventoryFailureGate`, `InstallationInventoryGate` and `InstallationScopeSelect`. gs keeps registering the API implementations. BREAKING (`@giantswarm/backstage-plugin-gs`): these symbols are no longer exported from gs, and neither are the Agentgateway metric constants and `KubeNamespaceCreated`, which come from gs-common. muster, bot-prs and review-queue no longer depend on gs.
- 7d735e1: The number and day formatters (`formatCount`, `formatSeconds`, `formatMilliseconds`, `formatBytes`, `groupedNumberFormat`, `formatDayTick`, `formatDayTooltip`, `formatDayWithYear`) move from `agent-platform-common` to `ui-react`, the Usage screen's time window (`parseUsageWindow`, `usageWindowNoun`, `lastDaysLabel` and the rest of `usageWindow`) to `gs-react`, and `utcDayKey` to `gs-common`. `agent-platform-common` no longer exports them: import them from their new packages.
- b76a24c: The Installations page (`page:gs/installations`) takes the columns of other plugins through its `columns` input, and platform-capabilities attaches its capability columns there instead of being imported by gs. `gs-react` adds `InstallationColumnsBlueprint`, `installationColumnsDataRef` and the types `InstallationColumns`, `InstallationRow` and `UseInstallationColumns`. BREAKING (`@giantswarm/backstage-plugin-platform-capabilities`): `useInstallationCapabilityColumns` and `InstallationCapabilityColumns` are no longer exported; the plugin's `installation-columns:platform-capabilities/capabilities` extension provides the columns. gs no longer declares a dependency on the flux plugin, and muster-backend declares its dependency on gs-common.

### Patch Changes

- 129b0af: In the Agent Platform shell's Software section, each app of the Apps list opens a page of its own: `/software/apps/<inst>/<kind>/<ns>/<name>` for an App or a HelmRelease, `/software/apps/<inst>/<kind>/<cluster>/<ns>/<name>` for a workload only Mimir reports. Its Overview shows the app's status and conditions, replicas and container diagnostics, version and source with auto-upgrade, CPU and memory against requests, friendly labels, GitOps delivery and technical details, with the environment, cluster, namespace, kind and component beside them; the header has Inspect with AI (Troubleshoot with AI where it fails), which opens the agent side panel, and View manifest. The gs plugin exports `SoftwareAppRoute`, `SoftwareLinksProvider` and the app address types, and the Platform cluster page's GitOps panel is shared as `PlatformGitOpsPanel`. The fixture apps add pod series, a HelmRelease applied by Flux, and one whose OCIRepository is gone (`fixtureAppPath` gives an app's page). ui-react adds `UsageMeter` (used against requested and the limit, a `meter`) and `CopyableErrorAlert` (error text to paste: a part of a page that could not be read, or a failure a resource reports, with Copy error); the app page uses both, and the Platform cluster page's GitOps panel shows its source error the same way. gs-react exports `mimirPollingOptions`.
- Updated dependencies [c0b2e02]
- Updated dependencies [313a4fa]
- Updated dependencies [c0113f8]
- Updated dependencies [7b2a341]
- Updated dependencies [bd5f42a]
- Updated dependencies [6ead71e]
- Updated dependencies [1d76543]
- Updated dependencies [78e874d]
- Updated dependencies [f100bad]
- Updated dependencies [d553603]
- Updated dependencies [77d1c12]
- Updated dependencies [28ffdfe]
- Updated dependencies [2f03302]
- Updated dependencies [c74bb35]
- Updated dependencies [4536f3d]
- Updated dependencies [dfc4bdf]
- Updated dependencies [2cd9d62]
- Updated dependencies [01a63aa]
- Updated dependencies [d0f4197]
- Updated dependencies [7afecae]
- Updated dependencies [5ef5343]
- Updated dependencies [0f3570e]
- Updated dependencies [b06949e]
- Updated dependencies [913c030]
- Updated dependencies [2362ef5]
- Updated dependencies [19d820a]
- Updated dependencies [dbd826c]
- Updated dependencies [21927b0]
- Updated dependencies [2f03302]
- Updated dependencies [168ca66]
- Updated dependencies [c775cfb]
- Updated dependencies [cefb9d4]
- Updated dependencies [b3c8677]
- Updated dependencies [4536f3d]
- Updated dependencies [371fda2]
- Updated dependencies [d97c11d]
- Updated dependencies [afbcd7c]
- Updated dependencies [859651d]
- Updated dependencies [3b65ce4]
- Updated dependencies [959b908]
- Updated dependencies [694e2ae]
- Updated dependencies [21927b0]
- Updated dependencies [d49c447]
- Updated dependencies [3a928db]
- Updated dependencies [358d58d]
- Updated dependencies [c59425b]
- Updated dependencies [f28862b]
- Updated dependencies [bba7299]
- Updated dependencies [e8c5832]
- Updated dependencies [6d4ec97]
- Updated dependencies [1cb96a7]
- Updated dependencies [baa68c7]
- Updated dependencies [3b4a31f]
- Updated dependencies [a673e4c]
- Updated dependencies [7d735e1]
- Updated dependencies [8f89413]
- Updated dependencies [699c7f8]
- Updated dependencies [0ab4ecd]
- Updated dependencies [269c67b]
- Updated dependencies [a7ecd9d]
- Updated dependencies [e36a91c]
- Updated dependencies [91515f9]
- Updated dependencies [b0fc821]
- Updated dependencies [7befd90]
- Updated dependencies [5dac044]
- Updated dependencies [1e6e97f]
- Updated dependencies [4921d31]
- Updated dependencies [b623ab3]
- Updated dependencies [fbf161e]
- Updated dependencies [06dfa3d]
- Updated dependencies [a05070d]
- Updated dependencies [0da4230]
- Updated dependencies [d29861d]
- Updated dependencies [2b04f75]
- Updated dependencies [4988051]
- Updated dependencies [2dd00c9]
- Updated dependencies [23b1bed]
- Updated dependencies [20e6659]
- Updated dependencies [55a7ba6]
- Updated dependencies [172b3de]
- Updated dependencies [daa939d]
- Updated dependencies [164b2e4]
- Updated dependencies [416b463]
- Updated dependencies [8949a13]
- Updated dependencies [d29861d]
- Updated dependencies [9d415e8]
- Updated dependencies [c65ee7b]
- Updated dependencies [3627dfd]
- Updated dependencies [7e12f91]
- Updated dependencies [b905271]
- Updated dependencies [719239c]
- Updated dependencies [6d4ec97]
- Updated dependencies [671372c]
- Updated dependencies [a5971c9]
- Updated dependencies [313a4fa]
- Updated dependencies [129b0af]
- Updated dependencies [b0f7be8]
- Updated dependencies [7bd3a8c]
- Updated dependencies [db30c57]
- Updated dependencies [42adcd6]
- Updated dependencies [c7a9a5d]
- Updated dependencies [8a0680a]
- Updated dependencies [7d5a160]
- Updated dependencies [f5615a0]
- Updated dependencies [f1e56fe]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [2c1d5dd]
- Updated dependencies [c514d90]
- Updated dependencies [35f1cdd]
- Updated dependencies [c837c1f]
- Updated dependencies [249a84a]
- Updated dependencies [f37a3f1]
  - @giantswarm/backstage-plugin-kubernetes-react@2.0.0
  - @giantswarm/backstage-plugin-gs-common@0.24.0
  - @giantswarm/backstage-plugin-ui-react@0.11.0

## 0.1.1

### Patch Changes

- Updated dependencies [36f0927]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5bde8bf]
- Updated dependencies [4c53a2b]
  - @giantswarm/backstage-plugin-gs-common@0.23.0

## 0.1.0

### Minor Changes

- 4b7522d: A portal tab left open past the Dex ID token's lifetime no longer sends muster
  an expired token. The portal session now expires with the ID token's own `exp`,
  so it is refreshed before the token lapses, or the person is asked to sign in
  again when the refresh fails. The muster client never forwards an expired ID
  token, and muster's "token has expired … re-authenticate" answer reads "Your
  session expired, sign in again." with the Sign in again action instead of the
  raw text. `idTokenExpiresAt` and `isIdTokenExpired` are new in gs-react.
- eb337fb: Serve the config the signed-in frontend reads from the authenticated
  `GET /api/gs/config` instead of the public `index.html`.

  The unauthenticated page carried every `@visibility frontend` path, and the gs
  plugin marked whole blocks `@deepVisibility frontend`: the admin groups, the
  cluster token broker URL, the link templates with the fleet's hostnames, the
  friendly labels and annotations, the Kubernetes end-of-life table and the proxy
  knobs were readable by anyone who could reach the portal. They now keep the
  default (backend) visibility and reach the browser once, after sign-in, as one
  payload in app-config shape: `GET /api/gs/config` replaces
  `GET /api/gs/installations` and serves the paths listed in the gs-backend's
  `SIGNED_IN_CONFIG_PATHS`.

  - New `@giantswarm/backstage-plugin-gs-react`: the module-level source of the
    signed-in config, `useSignedInConfig()` for components and
    `getSignedInConfig()` for the utility APIs built at app boot.
  - The gs plugin's `SignedInConfigLoader` (replacing `InstallationsConfigLoader`)
    publishes the payload; `useInstallations` and the boot-time APIs read the
    installations from it; the cluster-access, tools, resources, labels and
    Kubernetes-version views read their keys from it.
  - `@visibility frontend` stays, per field, only on what the sign-in page needs:
    `gs.authProvider`, `gs.auth.scopes`, `gs.auth.extraScopes`, the two sign-in
    cards and `gs.github.brokerAudience` (read when the app constructs its
    GitHub auth API, before sign-in). `@deepVisibility frontend` is gone from
    the gs plugin.

- cba71a8: An agent turn (a message, streamed or not, and the answer to a confirmation)
  goes out with an ID token that has at least 25 of its 30 minutes left, so a
  long turn no longer fails part-way with `Unauthorized` when the token the
  session had cached runs out. The session is refreshed silently first when its
  token has less of its lifetime left; reads keep Backstage's 3-minute margin. A
  turn whose token could not be refreshed is still sent, with a console warning.

  - `gs`: the Kubernetes auth APIs (`LastingAuthApi`) carry
    `getLastingIdToken(minLifetimeLeft)`; its refresh never opens a sign-in.
  - `gs-react`: `idTokenLifetimeLeft` and `hasIdTokenLifetimeLeft`.
  - `gs-common`: `readJwtClaims`, `readJwtLifetimeClaims` and
    `jwtLifetimeSeconds`, the one unverified JWT claims reader of frontend and
    backend.
  - `kubernetes-react`: `getInstallationOidcToken` takes `{ minLifetimeLeft }`.
  - `auth-backend-module-gs`: `POST /cluster-token/:installation` takes
    `?minLifetimeLeft=` and re-exchanges a cached token with less of its
    lifetime (`exp` − `iat`, on the issuer's clock) left.

### Patch Changes

- Updated dependencies [9312feb]
- Updated dependencies [21ae39b]
- Updated dependencies [2fa183d]
- Updated dependencies [e5bd97a]
- Updated dependencies [846f143]
- Updated dependencies [cba71a8]
- Updated dependencies [103014c]
- Updated dependencies [0af6fea]
  - @giantswarm/backstage-plugin-gs-common@0.22.0
