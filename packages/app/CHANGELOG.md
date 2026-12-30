# app

## 0.44.0

### Minor Changes

- 7befd90: The portal can be installed as an app. Its manifest now opens at the portal's root (an installed portal used to open on a "page not found"), carries 512px and maskable icons, and a service worker makes it installable and shows an offline page when a page load fails. Nothing else is cached. On iOS the portal opens full screen from the home screen under the app's title. The bottom bar no longer steps aside while a text field has focus on a phone. On a phone, Customize opens on a list of its sections, each a page of its own with a way back, instead of a tab strip that showed half of them. A phone held sideways keeps the phone layout for its content, with a slim rail of the bottom bar's items on the left instead of the bar, and the page clears the notch. Rotating a session page no longer throws a ResizeObserver loop error. The sideways rail carries the logo at its top. On a phone, Search opens a page of its own (`/find`) in the content space, with the nav in view, instead of a full-screen overlay.
- 8949a13: Where `gs.features.platformSection.enabled` is set, a Platform cluster's page has a Node pools tab (`/platform/clusters/<installation>/<namespace>/<name>/node-pools`) with the number of pools on it: a row per AWS machine pool, Karpenter pool or Azure machine pool, with nodes ready, machines, zones, scaling and age. Selecting a pool (`?name=<pool>`, as on the classic page) shows its nodes with their CPU and memory requests and pods, for a machine pool, and its technical details, read as the classic cluster page reads them. The facts column is on Overview only. The Karpenter details' running summary draws CPU in blue and memory in violet on a visible track, an excluded requirement's dashed chip has a stronger border, and a taint wraps only after a `/`, `=` or `:`; these show on the classic page too. On the classic cluster page, the Karpenter node template gives the root volume in GiB, and the nodes table its CPU and memory as the rest of the portal does ("9.1 GiB", not "9.1 Gi"). kubernetes-react's `MachineDeployment` has `getAutoscalerRange()`. Fixture mode serves Karpenter and Azure node pools, every pool's nodes and their Mimir series, and narrows Kubernetes lists by their label selector.
- d29861d: Where `gs.features.platformSection.enabled` is set, each row of the Platform section's clusters list opens the cluster's page at `/platform/clusters/<installation>/<namespace>/<name>`: its state, facts and tool links, and an Overview tab with its release and Kubernetes version, friendly labels and annotations, GitOps source, login command and technical details. The gs plugin exports `PlatformClusterRoute`, `PlatformLinksProvider` and the `PlatformLinks` type; the classic cluster page's readers take an address (`useCluster`, `ClusterProvider`), unchanged in what they read. The fixture clusters have an App each and, for the GitOps-managed ones, a Flux Kustomization and GitRepository. Coming back from a cluster's page, the list is as it was left, without reading the clusters again. The Flux resources table keeps its Source Cluster, Target Cluster and Status Details headers on one line. kubernetes-react's `ControlPlane` has `getReplicas()`.
- cac2070: Where `gs.features.platformSection.enabled` is set, a Platform management cluster's page has an RBAC tab (`/platform/clusters/<installation>/<namespace>/<name>/rbac`), after Node pools: the classic cluster page's RBAC tab in the shell's style, a table of the users, groups and service accounts the cluster's RoleBindings and ClusterRoleBindings grant roles, with their kind, roles and access scope, a switch that shows the system subjects, a search over the subjects and their bindings' names, and each row opening to its bindings. A workload cluster has no such tab, and its address opens Overview. Fixture mode serves RBAC bindings for each management cluster.
- 7577ea2: Where `gs.features.platformSection.enabled` is set, a Platform cluster's page has an SSH access tab (`/platform/clusters/<installation>/<namespace>/<name>/ssh-access`) for Giant Swarm staff, after Node pools: the classic cluster page's SSH access tab in the shell's style, with the Teleport commands for the control plane nodes, the worker nodes and a specific node, each with a copy button, and a link to the cluster's nodes in Teleport. A person known not to be staff has no such tab, and its address opens Overview. A person whose installation token has no `groups` claim counts as not staff instead of breaking the cluster page. In fixture mode the guest is Giant Swarm staff.
- 3627dfd: The Agent Platform shell has a Platform section at `/platform`, off unless `gs.features.platformSection.enabled` is set: a rail item and a page whose Clusters tab lists every cluster the person can read, with search, Environment, Organization, Status and Release filters, a column picker and sortable headers. The gs plugin exports `PlatformClustersPanel`, `PlatformClustersProvider` and `usePlatformClustersCount`, and its fixtures serve Cluster API clusters (`gsKubernetesObjectsOf`); ui-react exports `ColumnPicker` and `UnreachableInstallationsAlert`, which moved there from agent-platform unchanged but for an `actions` slot; kubernetes-react's `useClustersInfo` returns `error` and `retry`; the fixture data set has clusters.
- 129b0af: In the Agent Platform shell's Software section, each app of the Apps list opens a page of its own: `/software/apps/<inst>/<kind>/<ns>/<name>` for an App or a HelmRelease, `/software/apps/<inst>/<kind>/<cluster>/<ns>/<name>` for a workload only Mimir reports. Its Overview shows the app's status and conditions, replicas and container diagnostics, version and source with auto-upgrade, CPU and memory against requests, friendly labels, GitOps delivery and technical details, with the environment, cluster, namespace, kind and component beside them; the header has Inspect with AI (Troubleshoot with AI where it fails), which opens the agent side panel, and View manifest. The gs plugin exports `SoftwareAppRoute`, `SoftwareLinksProvider` and the app address types, and the Platform cluster page's GitOps panel is shared as `PlatformGitOpsPanel`. The fixture apps add pod series, a HelmRelease applied by Flux, and one whose OCIRepository is gone (`fixtureAppPath` gives an app's page). ui-react adds `UsageMeter` (used against requested and the limit, a `meter`) and `CopyableErrorAlert` (error text to paste: a part of a page that could not be read, or a failure a resource reports, with Copy error); the app page uses both, and the Platform cluster page's GitOps panel shows its source error the same way. gs-react exports `mimirPollingOptions`.
- 8a0680a: The Agent Platform shell has a Software section at `/software`, off unless `gs.features.softwareSection.enabled` is set: a rail item below Platform and a page whose Apps tab lists the workloads the classic Deployments list shows, from the same sources, with search, the classic list's filters as dropdowns, a column picker and sortable headers, 50 apps a page. ui-react's `ShellPage` takes `width="full"` for a data-heavy list (no maximum, the gutters kept), which the Apps list uses, and ui-react exports `Pager` (first, previous, next and last page, the range and the page shown), `usePageParam`, which keeps the page in `?page=`, and the helpers `pageOf`, `clampPage`, `pageCountOf` and `LIST_PAGE_SIZE`. The gs plugin exports `SoftwareAppsPanel`, `SoftwareAppsProvider` and `useSoftwareAppsCount`; its `DeploymentsDataProvider` takes the installations to read as a prop and reports the installations whose Apps or HelmReleases it could not read (`unlistedInstallations`) and those whose OCIRepositories it could not read (`incompleteInstallations`), and the classic Deployments page is unchanged. The fixture data set has apps from each source (`buildApps`), which gs's fixtures serve as App, HelmRelease, HelmRepository and OCIRepository objects and Mimir workload series.
- 7d5a160: The Software section has a Catalog tab at `/software/catalog`, after Apps and behind the same `gs.features.softwareSection.enabled`: the software catalog the classic `/catalog` shows, filtered, searched, sorted and paged by the catalog backend, 50 entities a page. It opens on Components. It has search, the classic page's filters as dropdowns (Kind, Type, Owner, Lifecycle, Tags, Namespace), a column picker and sortable headers. Its view is kept in the address. The gs plugin exports `SoftwareCatalogPanel`. ui-react exports `ListToolbar`, the search, filter bar and column picker of a full-width list, which the Apps list now uses too, and `LIST_SEARCH_MAX_WIDTH`. A filter option's `count` is optional. `TagList` takes `oneLine`, which shows as many tags as fit the width and then "+N", for a table cell that keeps its row height, and its "+N" names the hidden tags in its tooltip. With `gs.fixtures`, the catalog's `CatalogApi` serves the fixture data set's software catalog (`buildCatalogEntities` in gs-common, `catalogFixtureApi` in gs's fixtures).
- c837c1f: Create clusters in the Platform section: **Create cluster** on `/platform/clusters` opens `/platform/clusters/new`, a wizard of Details and Review built like New agent. It offers the classic dialog's form, with the installation picker labelled Environment, and reviews both modes' dry runs with the manifests folded under Technical details. A Deploy lands on the new cluster's page. `PlatformClustersPanel` takes a `createAction` for the page's header.

### Patch Changes

- 0b6566a: Drop `viewport-fit=cover` on Android. In Chrome on Android, edge-to-edge drawing left a blank strip about as tall as the navigation bar between the page and the keyboard while typing. iOS keeps it, so the page still runs under the notch and clears the home indicator.
- 63e27ab: New web library `@giantswarm/backstage-plugin-muster-react` with the gateway-client half of muster: `musterApiRef`, `musterAuthProvidersApiRef`, the client and the errors of a call through muster, server availability (`useMusterServerAvailability`), the installations muster serves (`useMusterInstallations`), polling (`musterPollingOptions`), the sign-in to an MCP server (`ServerSignIn`, `useServerSignIn`, `McpAuthDialog` and `LazyMcpAuthDialog`, `ConnectorSignInAlert`, `ProviderAppConnections`), the shared components (`ToolTable`, `ConnectorLogo`, `ConnectorLogoStack`, `ApprovalBadge`, `ApprovalRadioGroup`), the connector name, key, owner and address helpers, the fixture MCP server types, and the plumbing of manager calls (`useMusterPluginApi`, `PortalSessionEndedError` and the portal session helpers, `GitOpsCommit`). Its `./testUtils` entry has `signInLands` and `musterWithSignInLands`. muster keeps registering the API implementations. BREAKING (`@giantswarm/backstage-plugin-muster`): these symbols are no longer exported from muster, nor are the re-exports of other libraries' symbols (`EffectBadge`, `MarkerBadge`, `TOOL_EFFECT_LABELS`, `toneColors` from ui-react; `connectorIconOf`, `PLATFORM_OWNER_KEY`, the approval and unauthorized types from gs-common; `isSessionExpiredError` from kubernetes-react), and its `./testUtils` entry no longer has `signInLands`. agent-platform, cluster-manager, bot-prs and review-queue import the gateway client from muster-react; cluster-manager, bot-prs and review-queue no longer depend on muster.
- e36a91c: Refresh workflow, workspace, publication and eviction ages while pages remain open. Show session last activity and turn times as relative ages, with the exact time on hover.
- 8ab9274: Remove the blank strip under the phone's bottom bar in Chrome on Android, which stayed above the keyboard while typing. The bar now reserves the largest bottom inset and moves down with `bottom`, as Chrome's edge-to-edge guide asks, instead of padding on the live inset (the pattern that makes Chrome keep its bottom chin).
- 2cd9d62: Where muster serves connector-manager 0.3.0 or later, a connector's page and the connector wizard's Test & Tools step now take the person's right to change the connector from connector-manager (`get_connector`'s `permissions.updateConnector`). Without that right, Edit, Change tool settings and the step's controls are off and name the right that is missing (update on MCP servers in the connector's namespace); where connector-manager does not know the right, they stay on and a refused save says the same. The tool settings are then saved through connector-manager's `set_connector_approval`, and an organization's connector gets Change tool settings at its own address (`…/-/<namespace>/<connector>/edit/test`); its Edit stays off. Without connector-manager nothing changes: the save stays muster's `core_mcpserver_set_approval`. muster's `connectorAdmin` is no longer read, and `connectorAdminOf` is removed from `@giantswarm/backstage-plugin-muster-react`. connector-manager's refusals answer as 4xx through the backend.
- 2432cb0: Sign-in prompts say "connector" and name each connector by its display name.

  - muster-backend: `GET /servers/names` answers each connector's name (muster's
    key, `<namespace>/<name>` for a tenant's server), family and display name
    from `core_mcpserver_list` (muster v5.53.1 or later for the display name),
    read as the person, so the names are there for people without Kubernetes
    access to the `MCPServer` objects. A failed list answers
    `{ servers: [], unavailable: true }` with HTTP 200; a token muster refuses
    answers 401, and muster unreachable its 5xx. The shape, `ConnectorName`,
    is in gs-common.
  - muster: `MusterApi.listConnectorNames` and the hooks `useConnectorLabels` and
    `useConnectorLabel`, one shared read per installation, replace the
    `MCPServer` read behind the sign-in dialog and the notification inbox, which
    showed technical names to people without cluster access. `ServerSignIn`
    names the connector by it when the caller passes no `displayName`, and shows
    the display name with `showName`, with the server's own name beside it where
    they differ, and takes `onSignedIn`, called once per sign-in that lands
    (also from another tab, or a click that finds the server connected
    already), saying whether it was made in this tab (`SignedIn.here`). The
    names are read once per installation and are not read again on a sign-in.
    The sign-in dialog says "connector", its rows too.
  - agent-platform: muster's request for the person's sign-in to agent-manager
    is a sign-in, not agent-manager's own `auth_required` refusal: starting a
    session without it offers the sign-in instead of "Session not started" with
    muster's text. Once that sign-in lands the alert goes; where it was made in
    the tab the person pressed Start in, the refused start goes again. Before,
    the alert stayed, and its Sign in then answered "already authenticated".
    The connect alert names the connector by its display name and, for
    muster's request for a sign-in (`signInRequired`, read from muster's 401
    where the error is classified), writes its own sentence instead of
    muster's; any other not-connected answer stays in sight. Once the sign-in
    lands, every alert of the kind clears: on the create and edit reviews, the
    agent's delete, skills and Harness dialogs, the skill's update dialog, the
    GPU node pool, model cache, model backend and cluster pages and dialogs,
    a dry run behind it asks again and a refused write is cleared for the
    person to press again; nothing that deletes or removes goes again by
    itself. The skills and Harness dialogs now show the alert for a write
    refused for want of the sign-in, which they used to swallow.
  - bot-prs: the marge sign-in alert does the same.
  - app: the inbox's sign-in row says "connector".

- 9d0f295: The usage cache no longer shares answers between people signed in as the guest user, and looks the prometheus server up again after a read through it failed. The settings storage no longer reuses a "not set" answer: subscriptions that start together share one read, and every later subscription reads what is stored now.
- 8a2faea: Usage › Connectors loads faster. The muster backend reuses a complete usage answer for five minutes per installation, window, connectors and signed-in user, across page reloads, shares one read between identical requests, and serves each tool's p95 latency from the new `GET /usage/tool-latency`, so the figures no longer wait for the slowest query. The muster plugin's `MusterApi` gains `getMcpToolLatency`, the tool tables fill in their p95 column when it arrives, and the usage reads and the shell's tag lists are reused for five minutes, and the serving layer's node list for a minute, instead of being read on every mount. The usage read finds the prometheus server once per person, and reads the week before the window apart. The settings storage shares one read between components that subscribe to a key together, and reuses a "not set" answer for a minute while the key's change announcements are being received.
- d0f4197: Entering a model key or a credential opens credential-api's page in a new window, and the portal waits until the key is saved there. `AgentPlatform.organizationCredentialSaved` (analytics-react) reports a saved key, with its mode. A person's Cancel or decline on such a page ends the call in `MusterInputNotAcceptedError` (muster-react) instead of the server's answer.
- 7afecae: The consent dialog and the chat's URL prompt name an address on an installation's credential-api origin, `gs.installations.<name>.agentPlatform.credentialApi.origin`, as "Credential page of <installation>". The signed-in config now serves that origin. `ExternalUrlConsentRequest.purpose` is removed: the origin decides, and `ExternalUrlConsentDialogHost` takes the installations' credential pages as `credentialPages`.
- e139849: Customize addresses follow one shape. A skill's edit form moves to `/customize/skills/<owner>/<repo>[/<dir>]/edit`, a trailing `edit` like agents, models and connectors; a skill directory literally named `edit` keeps its own page. The connector wizard's steps are `sign-in` and `test` (were `auth` and `verify`), for adding (`/customize/connectors/new/…`) and editing (`…/<connector>/edit/…`) a connector; muster's route refs are renamed to match (`newMcpServerSignIn`, `newMcpServerTest`, `editMcpServerSignIn`, `editMcpServerTest`). The former addresses redirect to the new ones with their query until the end of June 2027, and the old `/agent-platform/…` addresses go straight to the new ones.
- 2f03302: Every address a server provides (a connector sign-in, a device-code page, a
  GitHub or manager connect, a sign-in an agent asks for) opens only after the
  person agrees in one dialog that shows the full address with its domain
  highlighted and warns about a punycode domain, plain http and a user name
  before the domain.

  - ui-react: `externalUrlConsentApiRef` with `ExternalUrlConsentManager`, and
    `ExternalUrlConsentDialogHost`.
  - app: registers the consent API and mounts `ExternalUrlConsentDialogHost` at
    the app root. A desktop notification whose link leads out of the portal
    asks before it opens.
  - muster: `useServerSignIn` no longer opens a tab on the Sign in click; it asks
    to open the sign-in page once muster answers. `ServerSignInState` gains
    `openSignInPage` and loses `isPreparing`; the hook's options gain
    `displayName` and lose `tabWaitMs`. A device code's page is a button, not a
    link.
  - gs: the GitHub auth API asks before it navigates to muster's connect; a
    connect not opened is a `no_grant` error and is not asked again for two
    minutes. Concurrent token requests share one prompt and its answer.
  - plans, roadmap, repositories, platform-capabilities: a missing grant offers
    Connect instead of navigating on first sight.
  - agent-platform: an agent's sign-in, a provider sign-in, a connector
    sign-in link in a message and the toolchain-manager's App install page are
    buttons that ask first.

- afbcd7c: Fixture mode has a `mixed-fleet` scenario (`?fixtures=mixed-fleet`): the base data set, but `fennel` serves no muster API group and `tarragon`'s list of API groups fails with a 503, so the installation inventory says `fennel` runs no muster and cannot read `tarragon`. The Organizations page shows there how it counts the installations it could not check. `FIXTURE_SCENARIOS` in `@giantswarm/backstage-plugin-gs-common` lists it.
- 0ab4ecd: Add the Agent Platform's session panel: in the shell, "Inspect with AI" and "Troubleshoot with AI" buttons start an agent platform session with the page's prompt and show it in a side panel that stays open while you move around the portal. The new `agent-platform-react` library holds the panel's API ref and `AgentPromptButton`, which on classic pages stays the legacy AI chat button. The agent is `agentPlatform.metaAgents.portalAssistant`, or the installation's default agent. The shell's cluster page gets the button in its header, with the classic cluster page's prompt; the classic page's button looks and works as before. Docked, a side panel (the session panel and the create-agent assist) is resized by dragging its left edge or with the keyboard on it, between 320px and half the window; the width is kept per browser.
- 6132b9a: Close the blank strip between the page and the keyboard in Chrome on Android. The viewport meta asks for `interactive-widget=resizes-content`, so Chrome shrinks the page to the space above the keyboard: the bottom bar and the session composer now sit directly on it. Measured on an Android 10 phone with three-button navigation; Safari ignores the setting.
- 22f9eaf: When a sign-in elsewhere ends the portal session in this browser (Dex refuses the refresh with "already been claimed by another client"), the Agent Platform shows "You signed in somewhere else" with a "Sign in again" button. Meanwhile the Customize tabs leave their counts out, the Connectors and Workflows tabs say they could not read the list instead of "None of your environments runs muster", and the sessions rail asks for a sign-in instead of "No sessions yet". After a reload, the sign-in page (shell-style and classic) shows the same notice above the sign-in options. The gs plugin adds `useMainSessionEnd` and `GSAuthProvidersApi.getMainSessionEnd`.
- 01d651b: Model configuration, default changes and deletion of installation and organization models use agent-manager instead of direct Kubernetes writes. Organization models take a display name, with the technical name filled in from it, and a Vertex AI model's Google Cloud project must be a project ID.
- d8b2289: Gate the Organizations pages behind the `agent-platform-organizations` feature flag, off by default. `agentPlatform.organizations.enabled` enables or disables the pages for everyone and overrides saved browser flags. Show their navigation entry only when the pages are enabled and an agent-manager reports support for Agent Platform organizations. Direct links to enabled pages show discovery failures as errors instead of reporting the feature unavailable.
- 2667913: Move Organizations from the main sidebar into the Profile and settings menu on desktop and mobile.
- 55a7ba6: The lists the portal keeps in the browser between visits belong to the signed-in user. Plugin cache keys include the user entity reference, and sign-out removes every plugin's persisted cache and stops pending writes. `usePluginQueryPersister` binds persistence to the current identity; browser storage failures disable persistence without preventing sign-out.

  **Breaking**: callers of `createPluginQueryPersister` must pass `getUserEntityRef: async () => (await identityApi.getBackstageIdentity()).userEntityRef` and use a plugin-specific key ending in `-react-query-cache`. `usePluginQueryPersister` supplies the identity callback for React providers. Unscoped cache keys are removed instead of restored.

- 4d4a022: Fix three issues of the Agent Platform's session panel. The panel is now mounted by the app's layout, inside the shell's providers, instead of as `app-root-element:agent-platform/session-panel` (removed; the app renders the newly exported `SessionPanelGate`): its times are local, as on the shell's pages, and shared components in it behave as in the shell. On the create-agent assist, a resize that ends at the wizard frame's limit no longer replaces the wider width the person chose. The panel offers an agent only once no installation that could change the choice is still loading (for a default, those listed ahead of it; for a `<namespace>/<name>` `portalAssistant`, every installation; for `<installation>/<namespace>/<name>`, that one), and decides without an installation that has not answered 10 seconds after it started loading; `useAgents` gains `pendingInstallations`. A panel that fails, such as its code failing to load after a deploy, is reported as a notice and leaves the page in place.
- a8df306: The Notification inbox of the Agent Platform shell reads the person's sessions without the Agent Platform's fleet-wide lists of Harnesses, MCP servers and model configurations.
- cc7cfb8: The Agent Platform shell renders at once on a reload: the person's display profile and entity refs from the last sign-in (never a token) answer while the session refresh runs in the background, and API calls wait for the refreshed session. A refresh that finds no session or fails signs the person out; one that answers for another person reloads the page. Sign-out forgets the stored profile.
- 65d940b: TelemetryDeck reports every person by their user entity ref: the per-person split of `user:default/guest` is gone with the guest sign-in.
- Updated dependencies [9ebf632]
- Updated dependencies [9ebf632]
- Updated dependencies [fab6ee2]
- Updated dependencies [dc058ef]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [c514d90]
- Updated dependencies [3e7038a]
- Updated dependencies [c0b2e02]
- Updated dependencies [ec7caf1]
- Updated dependencies [21927b0]
- Updated dependencies [313a4fa]
- Updated dependencies [33eac11]
- Updated dependencies [a0b7d56]
- Updated dependencies [d06bfc3]
- Updated dependencies [4ff7414]
- Updated dependencies [2c1d5dd]
- Updated dependencies [345b566]
- Updated dependencies [6ee945f]
- Updated dependencies [2e4f347]
- Updated dependencies [b0d67ca]
- Updated dependencies [2c73c6c]
- Updated dependencies [2acb474]
- Updated dependencies [3e38874]
- Updated dependencies [c0113f8]
- Updated dependencies [918556a]
- Updated dependencies [472e866]
- Updated dependencies [7b2a341]
- Updated dependencies [bd5f42a]
- Updated dependencies [fe0da7c]
- Updated dependencies [501503c]
- Updated dependencies [2f1480c]
- Updated dependencies [33d3caa]
- Updated dependencies [b887270]
- Updated dependencies [44b761d]
- Updated dependencies [5122bc9]
- Updated dependencies [8fda877]
- Updated dependencies [6ead71e]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [1d76543]
- Updated dependencies [771c3c5]
- Updated dependencies [78e874d]
- Updated dependencies [9ebf632]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [b7be9dd]
- Updated dependencies [1e369a6]
- Updated dependencies [95013a3]
- Updated dependencies [f100bad]
- Updated dependencies [a2a8223]
- Updated dependencies [21927b0]
- Updated dependencies [105dc99]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [d553603]
- Updated dependencies [77d1c12]
- Updated dependencies [77d1c12]
- Updated dependencies [5d16007]
- Updated dependencies [28ffdfe]
- Updated dependencies [7621874]
- Updated dependencies [f6b43d6]
- Updated dependencies [19b7345]
- Updated dependencies [9d53fc6]
- Updated dependencies [d1714bc]
- Updated dependencies [63e27ab]
- Updated dependencies [cc7cfb8]
- Updated dependencies [e36a91c]
- Updated dependencies [70c82af]
- Updated dependencies [2f03302]
- Updated dependencies [c74bb35]
- Updated dependencies [e36a91c]
- Updated dependencies [319fce3]
- Updated dependencies [4536f3d]
- Updated dependencies [4536f3d]
- Updated dependencies [6624da6]
- Updated dependencies [dfc4bdf]
- Updated dependencies [08c67c1]
- Updated dependencies [34addee]
- Updated dependencies [b464666]
- Updated dependencies [2cd9d62]
- Updated dependencies [21927b0]
- Updated dependencies [2432cb0]
- Updated dependencies [a4721d8]
- Updated dependencies [4493973]
- Updated dependencies [9d0f295]
- Updated dependencies [8a2faea]
- Updated dependencies [e58b862]
- Updated dependencies [2ca386d]
- Updated dependencies [01a63aa]
- Updated dependencies [41e1c7f]
- Updated dependencies [abe5d89]
- Updated dependencies [d29861d]
- Updated dependencies [d0f4197]
- Updated dependencies [7afecae]
- Updated dependencies [c74bb35]
- Updated dependencies [5ef5343]
- Updated dependencies [b6f1f17]
- Updated dependencies [b6f1f17]
- Updated dependencies [9a64eae]
- Updated dependencies [0f3570e]
- Updated dependencies [e139849]
- Updated dependencies [a955988]
- Updated dependencies [898117b]
- Updated dependencies [a0faf4f]
- Updated dependencies [a0faf4f]
- Updated dependencies [98b31eb]
- Updated dependencies [c0fbc77]
- Updated dependencies [a158256]
- Updated dependencies [b06949e]
- Updated dependencies [b06949e]
- Updated dependencies [b06949e]
- Updated dependencies [913c030]
- Updated dependencies [a0a239d]
- Updated dependencies [2362ef5]
- Updated dependencies [19d820a]
- Updated dependencies [21927b0]
- Updated dependencies [dbd826c]
- Updated dependencies [21927b0]
- Updated dependencies [2f03302]
- Updated dependencies [168ca66]
- Updated dependencies [a673e4c]
- Updated dependencies [afbcd7c]
- Updated dependencies [c775cfb]
- Updated dependencies [cefb9d4]
- Updated dependencies [151d17b]
- Updated dependencies [b3c8677]
- Updated dependencies [6374412]
- Updated dependencies [4536f3d]
- Updated dependencies [371fda2]
- Updated dependencies [d97c11d]
- Updated dependencies [afbcd7c]
- Updated dependencies [d7cd04e]
- Updated dependencies [859651d]
- Updated dependencies [3b65ce4]
- Updated dependencies [959b908]
- Updated dependencies [694e2ae]
- Updated dependencies [0c4b7ce]
- Updated dependencies [01d651b]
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
- Updated dependencies [648228e]
- Updated dependencies [a673e4c]
- Updated dependencies [21927b0]
- Updated dependencies [c0b2e02]
- Updated dependencies [057b19d]
- Updated dependencies [d109b68]
- Updated dependencies [3abf16c]
- Updated dependencies [5e5f7eb]
- Updated dependencies [1c9ef3f]
- Updated dependencies [3600300]
- Updated dependencies [5d4fbbf]
- Updated dependencies [02c1af4]
- Updated dependencies [7d735e1]
- Updated dependencies [c837c1f]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [ce1c97f]
- Updated dependencies [c820339]
- Updated dependencies [8f89413]
- Updated dependencies [7da57e2]
- Updated dependencies [85d4356]
- Updated dependencies [699c7f8]
- Updated dependencies [0ab4ecd]
- Updated dependencies [9156141]
- Updated dependencies [10d77e9]
- Updated dependencies [22f9eaf]
- Updated dependencies [269c67b]
- Updated dependencies [a7ecd9d]
- Updated dependencies [e36a91c]
- Updated dependencies [6aa7bde]
- Updated dependencies [91515f9]
- Updated dependencies [b76a24c]
- Updated dependencies [b0fc821]
- Updated dependencies [7befd90]
- Updated dependencies [c49b0da]
- Updated dependencies [7befd90]
- Updated dependencies [01d651b]
- Updated dependencies [962f6df]
- Updated dependencies [f1d8771]
- Updated dependencies [357b75d]
- Updated dependencies [c44d627]
- Updated dependencies [5dac044]
- Updated dependencies [6819857]
- Updated dependencies [5fb9c5b]
- Updated dependencies [1e6e97f]
- Updated dependencies [9b44abb]
- Updated dependencies [86334f9]
- Updated dependencies [6b24c6d]
- Updated dependencies [1fa2b80]
- Updated dependencies [b5164ce]
- Updated dependencies [44bae01]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [dcab50b]
- Updated dependencies [a84f5ec]
- Updated dependencies [4921d31]
- Updated dependencies [dfa9f3a]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [df46f99]
- Updated dependencies [d9ead9d]
- Updated dependencies [b623ab3]
- Updated dependencies [21927b0]
- Updated dependencies [fbf161e]
- Updated dependencies [6fc99c6]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [06dfa3d]
- Updated dependencies [c514d90]
- Updated dependencies [5122bc9]
- Updated dependencies [a05070d]
- Updated dependencies [21927b0]
- Updated dependencies [0da4230]
- Updated dependencies [023b36a]
- Updated dependencies [e21d10b]
- Updated dependencies [d29861d]
- Updated dependencies [2b04f75]
- Updated dependencies [c837c1f]
- Updated dependencies [54dd04e]
- Updated dependencies [5c9a3ed]
- Updated dependencies [4ba02f4]
- Updated dependencies [4988051]
- Updated dependencies [2dd00c9]
- Updated dependencies [2020566]
- Updated dependencies [99b5956]
- Updated dependencies [54a9736]
- Updated dependencies [846cc93]
- Updated dependencies [23b1bed]
- Updated dependencies [20e6659]
- Updated dependencies [943dab0]
- Updated dependencies [dcab50b]
- Updated dependencies [6b6b73f]
- Updated dependencies [e5a1616]
- Updated dependencies [284c7bb]
- Updated dependencies [23d67d0]
- Updated dependencies [d8b2289]
- Updated dependencies [83eeba9]
- Updated dependencies [a5971c9]
- Updated dependencies [02e9f28]
- Updated dependencies [55a7ba6]
- Updated dependencies [cede9aa]
- Updated dependencies [a955988]
- Updated dependencies [172b3de]
- Updated dependencies [97d47d1]
- Updated dependencies [daa939d]
- Updated dependencies [164b2e4]
- Updated dependencies [416b463]
- Updated dependencies [8949a13]
- Updated dependencies [d29861d]
- Updated dependencies [cac2070]
- Updated dependencies [7577ea2]
- Updated dependencies [9d415e8]
- Updated dependencies [c65ee7b]
- Updated dependencies [a0faf4f]
- Updated dependencies [3627dfd]
- Updated dependencies [8a9fb80]
- Updated dependencies [d8681df]
- Updated dependencies [76c7a89]
- Updated dependencies [7e12f91]
- Updated dependencies [20ec592]
- Updated dependencies [142f4f8]
- Updated dependencies [e7832f5]
- Updated dependencies [f1eb23c]
- Updated dependencies [f7f8bce]
- Updated dependencies [3bcb127]
- Updated dependencies [018fe5a]
- Updated dependencies [2b48a03]
- Updated dependencies [7b7780d]
- Updated dependencies [322c05b]
- Updated dependencies [3099a22]
- Updated dependencies [2e58aaf]
- Updated dependencies [3330d7e]
- Updated dependencies [e59a890]
- Updated dependencies [b9f1c63]
- Updated dependencies [b905271]
- Updated dependencies [719239c]
- Updated dependencies [6d4ec97]
- Updated dependencies [1cb96a7]
- Updated dependencies [3b113f7]
- Updated dependencies [986d5ff]
- Updated dependencies [a136d03]
- Updated dependencies [4d4a022]
- Updated dependencies [13b8d60]
- Updated dependencies [21927b0]
- Updated dependencies [671372c]
- Updated dependencies [2e58aaf]
- Updated dependencies [9893b04]
- Updated dependencies [2366509]
- Updated dependencies [a8df306]
- Updated dependencies [a5971c9]
- Updated dependencies [313a4fa]
- Updated dependencies [f55e45f]
- Updated dependencies [6db0bbf]
- Updated dependencies [dba1399]
- Updated dependencies [287e3f5]
- Updated dependencies [1803275]
- Updated dependencies [129b0af]
- Updated dependencies [b0f7be8]
- Updated dependencies [7bd3a8c]
- Updated dependencies [db30c57]
- Updated dependencies [42adcd6]
- Updated dependencies [c7a9a5d]
- Updated dependencies [8a0680a]
- Updated dependencies [7d5a160]
- Updated dependencies [a9a1827]
- Updated dependencies [3f98404]
- Updated dependencies [7b6f68f]
- Updated dependencies [f5615a0]
- Updated dependencies [f1e56fe]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [148cb80]
- Updated dependencies [21927b0]
- Updated dependencies [710a054]
- Updated dependencies [c42cf98]
- Updated dependencies [30166ef]
- Updated dependencies [9ebf632]
- Updated dependencies [2c1d5dd]
- Updated dependencies [c514d90]
- Updated dependencies [ae00960]
- Updated dependencies [5bff041]
- Updated dependencies [670bf7b]
- Updated dependencies [130ba32]
- Updated dependencies [3f98404]
- Updated dependencies [2843666]
- Updated dependencies [35f1cdd]
- Updated dependencies [19ec951]
- Updated dependencies [c837c1f]
- Updated dependencies [249a84a]
- Updated dependencies [d62e8d3]
- Updated dependencies [c837c1f]
- Updated dependencies [d4230e6]
- Updated dependencies [8a80e0d]
- Updated dependencies [b905271]
- Updated dependencies [f37a3f1]
  - @giantswarm/backstage-plugin-agent-platform@2.0.0
  - @giantswarm/backstage-plugin-agent-platform-common@2.0.0
  - @giantswarm/backstage-plugin-kubernetes-react@2.0.0
  - @giantswarm/backstage-plugin-gs-common@0.24.0
  - @giantswarm/backstage-plugin-analytics-react@0.4.0
  - @giantswarm/backstage-plugin-muster@1.0.0
  - @giantswarm/backstage-plugin-gs@0.73.0
  - @giantswarm/backstage-plugin-ai-chat@0.16.0
  - @giantswarm/backstage-plugin-ui-react@0.11.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.6.1
  - @giantswarm/backstage-plugin-gs-react@0.2.0
  - @giantswarm/backstage-plugin-bot-prs@0.1.2
  - @giantswarm/backstage-plugin-muster-react@0.2.0
  - @giantswarm/backstage-plugin-cluster-manager@0.2.0
  - @giantswarm/backstage-plugin-review-queue@0.2.0
  - @giantswarm/backstage-plugin-repositories@0.1.2
  - @giantswarm/backstage-plugin-plans@0.2.0
  - @giantswarm/backstage-plugin-roadmap@0.1.2
  - @giantswarm/backstage-plugin-platform-capabilities@0.2.0
  - @giantswarm/backstage-plugin-flux@0.10.2
  - @giantswarm/backstage-plugin-flux-react@0.15.2

## 0.43.0

### Minor Changes

- 0314965: Text links in the Agent Platform shell now share one style: the link colour and
  a solid underline on every surface. Links that act as controls (rail items, the
  logo, breadcrumbs, a wizard's steps, Close and Cancel, row and card titles, the
  skill file tree, the connector tool pills) pass bui's `standalone` and keep
  their own look.
  `ExternalLink` now carries its link's underline onto its content, so an
  underline also shows on an external link.
- 6dee1f6: Usage data says how big what people work with is, as exact numbers and never
  by name. Opening an agent's page sends `AgentPlatform.agentViewed` with its
  number of skills and of tools; opening a session sends
  `AgentPlatform.sessionViewed` with its number of turns; opening Customize sends
  `AgentPlatform.customizeViewed` with its number of agents, skills, connectors,
  models, workflows, workspaces and toolchains. Each goes once per opening of the
  page, once its counts have finished loading; a count that could not be read is
  left out. `AgentPlatform.messageSent` now carries the session's number of
  turns.

  `analytics-react` adds count attributes (`COUNT` in `portalEvents`, a whole
  number of 0 or more, which the connector checks) and `useTrackedView`, which
  reports a page's view event once per opening.

### Patch Changes

- db5c770: Agent Platform organizations. `/organizations` lists the organizations the signed-in person belongs to (agent-manager's `list_my_organizations`) and tells a person in none who can add them; an organization's page has Members, Models, Connectors and Egress tabs read from agent-manager's organization tools, adds a group (offered first) or a person to a role and removes one, showing agent-manager's refusal. On installations whose agent-manager reports `organizations`, the New agent form offers only the person's organizations, preselects a single one and has no Platform option; its models, with the organization's default preselected, and its connectors follow the organization. Every page names an agent's organization from agent-manager's answers, never from a namespace name prefix. New events `AgentPlatform.organizationMemberAdded` and `AgentPlatform.organizationMemberRemoved`; exports `ORGANIZATION_PAGE_TABS`.
- Updated dependencies [3745db0]
- Updated dependencies [db5c770]
- Updated dependencies [5ded107]
- Updated dependencies [2fb06f7]
- Updated dependencies [36f0927]
- Updated dependencies [148a689]
- Updated dependencies [8fd67a7]
- Updated dependencies [06967c4]
- Updated dependencies [5bc242c]
- Updated dependencies [8ab4a8f]
- Updated dependencies [ef2cf27]
- Updated dependencies [6c38c40]
- Updated dependencies [e61f4bb]
- Updated dependencies [a665a44]
- Updated dependencies [8b5f520]
- Updated dependencies [a2e34ef]
- Updated dependencies [6bfac24]
- Updated dependencies [6bfac24]
- Updated dependencies [80e27ce]
- Updated dependencies [a85c17f]
- Updated dependencies [c576d7c]
- Updated dependencies [ee27c7f]
- Updated dependencies [aa72ac2]
- Updated dependencies [ded8231]
- Updated dependencies [468c22d]
- Updated dependencies [2f531d8]
- Updated dependencies [c87f4fb]
- Updated dependencies [cf32689]
- Updated dependencies [6b4e6d6]
- Updated dependencies [0314965]
- Updated dependencies [4c325fa]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5bde8bf]
- Updated dependencies [4f2299d]
- Updated dependencies [ded8231]
- Updated dependencies [0f927e4]
- Updated dependencies [c72aab9]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [a2e34ef]
- Updated dependencies [5ded107]
- Updated dependencies [6dee1f6]
- Updated dependencies [ed68f95]
- Updated dependencies [3745db0]
- Updated dependencies [54e92f7]
- Updated dependencies [4c53a2b]
- Updated dependencies [dad7774]
- Updated dependencies [d3af100]
  - @giantswarm/backstage-plugin-agent-platform@1.3.0
  - @giantswarm/backstage-plugin-analytics-react@0.3.0
  - @giantswarm/backstage-plugin-kubernetes-react@1.1.0
  - @giantswarm/backstage-plugin-ui-react@0.10.0
  - @giantswarm/backstage-plugin-gs@0.72.0
  - @giantswarm/backstage-plugin-muster@0.5.0
  - @giantswarm/backstage-plugin-agent-platform-common@1.3.0
  - @giantswarm/backstage-plugin-bot-prs@0.1.1
  - @giantswarm/backstage-plugin-plans@0.1.1
  - @giantswarm/backstage-plugin-roadmap@0.1.1
  - @giantswarm/backstage-plugin-ai-chat@0.15.1
  - @giantswarm/backstage-plugin-platform-capabilities@0.1.1
  - @giantswarm/backstage-plugin-repositories@0.1.1
  - @giantswarm/backstage-plugin-flux@0.10.1
  - @giantswarm/backstage-plugin-flux-react@0.15.1

## 0.42.0

### Minor Changes

- 06c4c55: Usage data can name the deployment a portal belongs to: with
  `app.telemetrydeck.deploymentID` set, every TelemetryDeck signal carries it as
  `deploymentID`, so a portal that agentlab sets up can be read next to the
  agentlab commands that built the lab. `app.telemetrydeck.testMode: true` files
  the signals as test data on any host, not only on `localhost`.

  A portal whose `app.telemetrydeck` is missing or `null` now sends no usage data
  at all, as documented; it used to send signals in test mode under the app ID
  and salt `test`.

### Patch Changes

- Updated dependencies [689b152]
- Updated dependencies [7b1078c]
- Updated dependencies [97c84d4]
  - @giantswarm/backstage-plugin-agent-platform@1.1.0
  - @giantswarm/backstage-plugin-agent-platform-common@1.1.0

## 0.41.0

### Minor Changes

- 2b79a0c: The Agent Platform lives in the agent shell only. Its pages (`page:agent-platform`
  with its sections, muster's Connectors and Workflows among them,
  `page:agent-platform/skills`, `page:agent-platform/profile` and muster's
  `/agent-platform/mcp-servers` redirect) carry the new `AGENT_SHELL_ON`
  extension predicate from `agent-platform-common`, so they are mounted only
  where the shell is available (`app.portals.agentPlatform`, or a person's
  `agent-platform-shell` opt-in).

  - **Agent Platform off** (`app.portals.agentPlatform` unset or `false`): the
    classic portal has nothing of the Agent Platform — no sidebar item, no
    `/agent-platform/**` route, no classic-chrome Agent Platform page — even
    where `app.extensions` lists `page:agent-platform`. Deployments that used
    the classic-chrome Agent Platform section lose it by design.
  - **Agent Platform on**: `/agent-platform/**` always renders in the shell; the
    classic sidebar carries only an **Agent Platform** link to `/agent-platform`
    (a new tab while the classic portal is served), and the shell's **Platform
    Portal** item links back.

  The classic-chrome rendering of `page:agent-platform` (its header and tab
  strip) is gone. Create cluster and Delete cluster on the classic Clusters
  pages are unchanged.

- e49717c: Customize gains a **Workspaces** tab, last after Workflows, on
  installations whose muster lists the workspace-manager (absent elsewhere). It
  lists the workspaces of one Organization: their sources, repository count,
  what the shared volume stores (with the share's size where its class
  provisions one), the last sync's result (when it happened and why it failed
  behind its info icon), and the Sessions with a directory on it, searchable. A
  person in several Organizations picks one with the Organization control beside
  the Environment; a person in one never sees it. Each row offers Sync now and
  Delete; Delete asks first, naming the workspace and the Sessions still using
  it, which keep their directories until each is cleaned up. Open, Edit and
  Create workspace come with the workspace page and editor. New exports:
  `CustomizeWorkspacesPanel` and `WorkspaceOrganizationSelect`.
- 2b79a0c: Make the agent shell and the classic portal coexist in one app, chosen by URL.
  The `agent-platform-shell` feature flag now only gates the shell's
  availability; which chrome renders is decided per location at render time:

  - With the flag on, the agent area (`/`, `/agent-platform/**`, `/customize/**`)
    renders the new shell — rail navigation and the agent theme (`data-agent-shell`
    CSS overrides and the agent MUI palette) — while every other route
    (`/clusters`, `/catalog`, `/deployments`, `/settings`, …) keeps the classic
    sidebar and classic theme, so the old portal stays fully usable. Deep links
    and "open in new tab" pick the right shell from the URL alone.
  - With the flag off, nothing changes: the app behaves exactly as before,
    classic everywhere.
  - Cross-links between the two shells, each opening in a new tab: the rail
    gains a "Platform Portal" entry linking to `/clusters`, and the classic
    sidebar — while the flag is on — replaces its in-place Agent Platform entry
    with an "Agent Platform" link to the shell's home at `/`.

- 2b79a0c: Agent shell rail: the expanded rail is resizable from its right edge, by drag
  or with the arrow keys, Home and End once the edge has keyboard focus, between
  224px and 480px (at most 40% of the window). Each browser remembers its width,
  and a double click on the edge returns the default. The collapsed rail is
  narrower (53px instead of 72px), and its icons, the logo, the menu items,
  Search, the profile avatar and the expand button, all sit centred on one
  vertical axis.
- e9a6141: Add the optional `app.rootRedirect` key. When set, `/` redirects to that in-app path (for example `/agent-platform`) instead of rendering the home page; unset keeps the home page, and so does a value that does not start with `/` or that is `/` itself. It lets a single-product deployment land on that product's page without a code change. The home page extension (`page:home`) must stay enabled, since it owns the `/` route.
- a1292a5: The login page signs in through the main OIDC login provider only; the
  `gs.signInProviders` list and its GitHub-provider card are gone. Which Dex
  connector a sign-in lands on is now a deployment choice: the provider's
  `startUrlSearchParams.connector_id` pins the default connector, and
  `gs.signInFallbackProvider` adds a second card that signs in through the same
  provider pinned to another connector (for people the default one cannot
  authenticate). The Giant Swarm OIDC authenticator forwards a `connector_id`
  passed on `/start` to Dex for that request; `gsFallbackSignInAuthApiRef`
  exposes the fallback sign-in API.
- 364fd54: Pin the public frontend config: `frontendVisibility.test.ts` enumerates every
  frontend-visible path of the app's merged config schema and compares it with
  the committed `frontendVisiblePaths.golden.json`, so a new field, plugin or
  dependency bump that widens what the unauthenticated `index.html` carries
  fails CI until the golden file is regenerated and the diff reviewed. The same
  test refuses `@deepVisibility frontend` in every `config.d.ts` of the
  repository; the app's own schema annotates the theme colors, the Sentry and
  the TelemetryDeck fields one by one instead.
- 8967f50: Backstage's standard GitHub auth API (`githubAuthApiRef`) runs on the person's own
  GitHub grant in muster when `gs.github` is configured -- no GitHub App and no GitHub
  login in the portal. The GitHub Actions and Pull Requests tabs, `ScmAuth` and the
  scaffolder pickers work unchanged with their own GitHub clients; only the token
  source changed.

  - `plugins/gs`: `GSAuthProviders.getGithubAuthApi()` builds `OAuth2` over a
    `GithubGrantAuthConnector` that mints from `POST /api/auth/github-token` with the
    Backstage token and the main Dex ID token, echoes the requested scopes as granted
    (a GitHub App user token carries none) and sets `expiresAt` from the token's
    remaining lifetime, so the session re-mints three minutes before it ends while
    muster refreshes the grant underneath. A person without a grant is sent through
    muster's connect once -- a full-page bounce with `redirect=<current page>` that
    GitHub answers without a prompt for the App already authorized at the Dex login
    -- never the "Login Required" dialog; a bounce that comes back without a grant is
    not repeated. Signing out (`removeSession`) revokes the grant in muster for every
    session and every server of that issuer. `gs.github.brokerAudience` (frontend
    visible) switches the API on; `gs.github.muster` names the installation and
    MCPServer.
  - `plugins/auth-backend-module-gs`: `POST /api/auth/github-token` exchanges the
    caller's Dex ID token through the muster token broker (`gs.clusterTokenBroker`
    credentials, RFC 8693, audience `gs.github.brokerAudience`) for the grant's access
    token, cached per user with 240 s skew; `invalid_target` is disambiguated through
    muster's `core_auth_login` on `gs.github.muster`: a connect that succeeds retries
    the exchange, `auth_required` answers 401 with `reason: no_grant` and muster's
    connect URL, anything else is 502 like the cluster-token route.
    `POST /api/auth/github-token/logout` runs `core_auth_logout`.
  - `plugins/gs-node`: `MusterServerGateway.logout()` (`core_auth_logout`).
  - `packages/app`: the `github-auth` factory uses the GS API when `gs.github` is
    configured and upstream `GithubAuth.create` otherwise; customer portals are
    unchanged.
  - `plans`, `roadmap`: a missing GitHub grant bounces the page through muster's connect
    on its own instead of showing a "Connect GitHub" button and polling a popup; the
    button remains as the fallback when a bounce comes back without a grant.

- 0a21beb: The Grafana dashboards card on entities carrying `grafana/dashboard-selector`
  is disabled by default and enabled per portal through `app.extensions`
  (`entity-card:catalog/grafana-dashboards: true`). The card works only where the
  plugin is wired, a `proxy.endpoints` entry at `/grafana/api` with a
  service-account token for the `grafana` host; the section itself is required
  by the plugin's schema on every portal and the annotated team Groups reach every
  portal through the shared catalog, so until now every portal without the proxy
  entry showed `Request failed with 404 Not Found` on every team page. Portals
  that wire the plugin add the switch; everywhere else the team pages show
  neither the card nor the error. Documented in `docs/configuration.md`.
- 2b79a0c: The agent-platform shell's Customize screen is a tab per area (Agents, Skills, Connectors, Models, Workflows) with each tab's count, an Environment select, an Organization select on Agents and Models, a search and the area's create action. `/customize` opens the Agents tab.
- 4dd47fb: Page views sent to TelemetryDeck carry the template of the route they matched
  (`/sessions/:installation/:sessionId`) as `path`, never the address itself, so
  no installation, namespace, agent, model, connector, cluster or catalog entity
  name, session id, query string or hash leaves the portal; a path no page
  matches is sent as `unknown`. Catalog entity, docs, cluster, deployment and
  software template page views no longer carry the names they used to
  (`entityName`, `entityNamespace`, `installation`, `clusterName`,
  `clusterNamespace`, `deploymentName`, `deploymentNamespace`, `templateName`,
  `templateNamespace`), and their kind and tab are sent only from a closed set,
  anything else as `other`. `page` and `view` are unchanged for every page and tab the app has, so
  dashboards built on them keep working; dashboards built on `path` change.

  A trailing slash now reports the same page as the address without it, and
  the API explorer (`/api-docs`) and Repositories pages report their names
  instead of `Unknown page`.

- d817adf: The plans plugin reaches GitHub through muster as the signed-in person; the
  portal holds no GitHub credential. The frontend forwards the user's main
  login (Dex) ID token in `backstage-muster-authorization`, and the plans
  backend runs the GitHub MCP server's tools through muster with it
  (`plans.muster: { installation, server, toolPrefix? }`), which holds the
  person's GitHub grant. A person without a grant gets a "Connect GitHub" step
  (`GET /api/plans/connection`, a 401 `GithubNotConnectedError` carrying
  muster's sign-in URL) instead of a GitHub App login; inline review comments
  are written through a pending review. The `X-GitHub-Token` header and the
  Backstage `github` auth provider are no longer used by plans. The app wires
  `plansAuthApiRef` to the main login provider (`PlansMainAuth`).

  The muster MCP client and its auth-tool parsing move from
  `@giantswarm/backstage-plugin-muster-backend` to
  `@giantswarm/backstage-plugin-gs-node` (`MusterMcpClient`,
  `readMusterInstallationsFromConfig`, `parseAuthLoginResult`,
  `MUSTER_AUTH_HEADER`, new `callToolContent`), so every backend plugin that
  calls muster on the user's behalf shares one implementation.

- 3cea21c: Add Hive (`/hive`), one sidebar entry that merges Plans, Roadmap and the product magazine: routed tabs Now, History, Roadmap, Plans and Knowledge, with the team and the search in the page header. History shows the last three weeks, epic by epic. Hive takes over the extension id `page:plans`, so a portal that enabled the Plans page shows Hive. `/plans` (extension `page:plans/plans-redirect`), `/roadmap` (`page:roadmap`) and `/product` (`page:plans/magazine`) redirect into Hive with their paths and parameters. `plans.fixtures` and `roadmap.fixtures` serve built-in fixtures for local development.
- 59e31d6: Add the product magazine: a Magazine page at `/product` (extension `page:plans/magazine`) with Now, History (3 days, 3 weeks, 3 months) and Knowledge views, read from the repository in `plans.magazine` through the plans backend, and a Product group in the sidebar with Plans, Roadmap and Magazine.
- 2b79a0c: Deployment config now decides which portals exist: `app.portals.platformPortal`
  (default `true`) and `app.portals.agentPlatform` (default `false`), documented in
  `packages/app/config.d.ts` and `app-config.yaml`. Both are public config, since
  the app decides its pages and navigation at start, before sign-in.

  - **Both on**: the Agent Platform shell on `/`, `/agent-platform/**` and
    `/customize/**`, the classic portal everywhere else, cross-linked in new tabs
    ("Platform Portal" in the rail, "Agent Platform" in the classic sidebar) — for
    everyone, no flag needed.
  - **Only `agentPlatform`**: the shell is the navigation. `/` is the new-session
    screen for everyone and the rail has no "Platform Portal" item. Classic pages
    stay reachable by URL, in classic chrome, whose "Agent Platform" item leads
    back home in the same tab; nothing in the shell links to them.
  - **Only `platformPortal`** (the default): exactly the classic portal — no agent
    shell, no cross-link. The `agent-platform-shell` feature flag remains as a
    per-browser opt-in here only; it is not listed in the settings while the
    deployment has the Agent Platform on. Both off reads as the default.

  The app's FeatureFlagsApi reports `agent-platform-shell` from this config (with
  the person's flag as the opt-in), so the shell's extension predicates and every
  plugin reading the flag follow the deployment. `agent-platform-common` gains
  `readPortals`, `isAgentShellOptInOffered` and the `Portals` type; the app gains
  `usePortals()`. `agentPlatform` still needs `page:agent-platform` enabled in
  `app.extensions`.

- 2b79a0c: Add the `agent-platform-shell` feature flag: when a user turns it on, the classic sidebar is replaced by the Agent Platform rail (New session, Sessions, Customize, Usage, recent sessions and a profile menu).

  Under the flag, `/` is the new-session screen (a greeting and the session composer) instead of the classic home page, and `app.rootRedirect` does not apply.

  Under the flag, the portal uses the Agent Platform look in light mode: Roboto, navy text and primary colour, white background and blue links (Roboto applies in dark mode too). The rail opens with the Giant Swarm mark and the Agent Platform name, linking home, and in light mode the rail, its items, the avatar, status colours and menus take the Agent Platform palette, as do toggle chips, badges and tags, the composers, selectable cards, recent-session titles, chat text and the dots of completed and neutral session states.

  Under the flag, the Agent Platform page shows no tab strip and a session's page no session switcher of its own: the rail navigates between them.

  Under the flag, the rail's Customize item opens `/customize`, a tabbed screen (`/customize/:tab`) with a tab per area — Agents, Skills, Connectors, Models and Workflows — each showing its count in the tab strip. Every tab has a search field, an Environment selector where the area is per-installation, an Organization filter on Agents and Models, and a create action where one exists (New agent, Add connector, Add model). The Skills tab hides when no skill repositories are configured, and `/customize` opens the first tab.

- d7b3983: The roadmap plugin reads and changes the board through muster as the
  signed-in person; the portal holds no GitHub credential and no bot reads the
  board on the user's behalf. The frontend forwards the user's main login (Dex)
  ID token in `backstage-muster-authorization` on every request, and the
  roadmap backend runs pro's board tools (`list_issues`, `get_board_schema`,
  `get_item_by_issue`, `get_issue_details`, sub-issue and field tools) through
  muster with it (`roadmap.muster: { installation, server, toolPrefix? }`),
  which holds the person's GitHub grant. Board reads are cached per person. A
  person without a grant gets a "Connect GitHub" step (`GET
/api/roadmap/connection`, a 401 `MusterServerNotConnectedError` carrying
  muster's sign-in URL). The `X-GitHub-Token` header, the Backstage `github`
  auth provider and the GitHub App installation token are no longer used by
  the roadmap plugin; the pro library dependency is gone.

  `@giantswarm/backstage-plugin-gs-node` gains the shared
  `MusterServerGateway`/`MusterServerClient`, `readMusterServerRef`,
  `asConnected` and `MusterServerNotConnectedError` for backend plugins that
  run one MCP server's tools through muster on the user's behalf.

- 2b79a0c: Under the `agent-platform-shell` flag, `/customize/agents`, `/customize/connectors`, `/customize/models` and `/customize/workflows` show the Customize page with a tab per area, each tab listing that area's cards. `/customize` stays the overview, and an unknown tab returns to it.
- 2b79a0c: Under the `agent-platform-shell` flag, the home page's "Manage agents" link
  leads to the Agents tab of Customize, and the profile menu shows the
  signed-in email under the name.
- 2b79a0c: `RecentSessions` takes a `shellRail` prop that adds an "All sessions" link to the sessions list next to its label and a dot before each session whose agent is working.

  Under the `agent-platform-shell` flag, the rail drops its Sessions item: the recent sessions' "All sessions" link opens the list instead. The mobile bar, which lists no recent sessions, keeps the item.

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

### Patch Changes

- 2b9d403: `/agents` (and anything below it, query and hash kept) redirects to the same place under the Agents tab, `/agent-platform/agents`, instead of answering 404. Where the Agent Platform section is not enabled, `/agents` stays a not-found page.
- 2b79a0c: Customize's Agents, Skills and Models tabs fit a phone. Models drops the Used by column at phone width, and its count joins the model's line ("Anthropic · claude-sonnet-4-5 · Used by 2 agents"); the status column keeps room for its label. Agents wraps a long name, the description and the facts instead of cutting them, says inline why an agent that is not Ready needs a look, and gives the star a 44px target. A skill card breaks a long name inside the card. The tab's search and its create action (New agent, Add connector, Connect a model, Add skill) take a full-width line each on a phone, instead of the action wrapping under the search, left-aligned.
- 2b79a0c: Sessions and the new-session home work on a phone. All Sessions, and an agent's Sessions tab, list stacked rows at phone width instead of a table that left the title ~31px: the title (the link, wrapping to two lines) with its pin and ⋯ menu, then the agent, state, environment and start time under it; the agent's tab shows a page of rows at a time instead of the table's paging. On touch input Enter breaks the line in the session composer, the home composer and a question's answer box, and the Send button sends; the captions say "Tap …" instead of naming Shift+Enter, and the soft keyboard's Enter key is labelled to match. While the agent waits on a question or a permission, the disabled message box folds to its one-line caption (the cost chip stays beside it), and the card's proposed arguments scroll with the card instead of in a box of their own, so the conversation keeps its room. The session's docked composer publishes its height, so a toast lands above it. Tool payloads and reasoning scroll in boxes no taller than two fifths of the view. The command palette's agent rows carry a "Start a session" button on touch, and its keyboard hints are left out there; the new-session dialog is full screen on a phone. The home page no longer scrolls by its own bottom margin, the Slack banner leaves out its decorative thread on a phone, a long email wraps on the profile, and the shell's sign-in page fills the dynamic viewport.
- 2b79a0c: The Agent Platform shell is light-only: on agent-area routes (where `data-agent-shell` is set) the app now renders the light theme regardless of the user's dark theme preference — the MUI theme is built from the light agent-shell palette and the body's `data-theme-mode` follows it, so bui renders light too. Classic routes keep honoring the user's theme choice.
- 2b79a0c: Agent shell on a phone (T22 wave 1B):

  - **Bottom bar**: five labelled items — New session, Sessions, Search,
    Customize, Profile — each a 48px-tall target with its label under the icon
    and the current one marked along the top edge. Usage and the Platform Portal
    link move into the Profile menu, and Profile is marked current on the pages
    only its menu leads to.
  - **Typing a message**: on a touch screen Enter starts a new line and the Send
    button sends; a keyboard keeps Enter to send and Shift+Enter for a new line.
    `isSendKey` answers for the input in use, and `sendKeyCaption` /
    `sendEnterKeyHint` word and label it for the box.
  - **Form fields** are 16px at phone width, so iOS Safari no longer zooms into
    a field on focus.
  - **The bar steps aside** while a text field has focus on a touch phone, so
    the soft keyboard does not leave it eating the conversation's height.
  - **Toasts** sit above the bottom bar, and above the session's docked composer
    wherever the page publishes its height.
  - **bui tables** that still show four or more columns at phone width scroll
    sideways inside themselves instead of clipping their values and action
    buttons, and their sort arrows show on touch screens.
  - **Recent sessions** in the rail keep their pin button visible on touch
    screens, which have no hover to reveal it.

- 2b79a0c: The Agent Platform's sign-in card puts the Giant Swarm ant beside the "Agent Platform" title, as one heading (read as "Giant Swarm Agent Platform"), instead of above it. The pinned rail's profile entry lines up left like the other rail items and shows "Profile and settings" under the name, so it reads as something to open; the phone's bottom-bar Profile item is unchanged.
- 2b79a0c: The Agent Platform's sign-in card drops two lines that only repeated what the
  card already says: "Sign in to continue." under the title, and the default
  message under each button ("Sign in using Dex" under "Sign in with Dex", and
  the fallback option's "Sign in through another identity provider"), also when
  a deployment configures that same text. A message of its own the deployment
  configures (`gs.signInProvider.message`, `gs.signInFallbackProvider.message`)
  still shows beneath its button. The classic sign-in page is unchanged and
  keeps the default messages.
- 2b79a0c: Sign-in window in the Agent Platform's style. A deployment that serves the
  Agent Platform (`app.portals.agentPlatform: true`) now greets people with one
  centered card on the shell's light tinted background: the shell's logo, "Agent
  Platform", and a "Sign in with …" button per sign-in option (the configured
  Dex connector first, the fallback connector as a secondary button) with each
  option's message beneath. It is light whatever the theme preference and on
  any URL, including a deep link to a classic page. A failed sign-in, or an
  error the auth backend redirects back with, shows on the card; a blocked
  sign-in popup gets its own hint. Sign-in behaves as before: the option used
  last is remembered and its session picked up silently, signing out forgets
  it. Classic-only deployments keep the existing sign-in page unchanged, also
  for people who opted into the Agent Platform in their own browser, and local
  guest sign-in is unchanged everywhere.
- 2b79a0c: Agent shell at phone width: the "Skip to content" link no longer floats over
  the page above the bottom bar and takes the clicks meant for what is under it
  (the wizard's Cancel among them). It sits outside the bar now, clipped out of
  sight and out of hit testing until it takes the keyboard focus, when it shows
  at the top left. Tab labels keep their count on the same line — "Agents (6)",
  not "Agents" over "(6)" — with tighter tab padding on phones; when a strip
  still does not fit, whole tabs move to a second row.
- 2b79a0c: Add "Help and feedback" to the agent shell's profile menu, linking to the
  public docs (the same default the homepage Resources card links first) in a
  new tab — completing the prototype's menu alongside the existing name/email
  header, "Profile and settings" (`/settings`), "Feature flags" and "Sign out".
  The prototype's Budgets and Organizations menu variants stay out (deferred by
  decision D3/D4).
- 2b79a0c: The agent-platform shell's tab strips no longer wrap to a second row or
  shrink Customize's labels at phone width: the strip scrolls sideways (from
  ui-react's `RouteTabs`), so the shell stylesheet drops its five-tab squeeze.
- 2b79a0c: Make form fields easy to spot in the agent shell. bui draws its fields as
  borderless fills that vanish on the shell's white surfaces; every field inside
  the shell (text, number, password, multi-line, search, select, combobox and
  date fields, plus the hand-rolled multi-line and secret fields of the creation
  flows) now gets a visible gray-blue edge, a white fill, a 10px radius, and an
  accent edge with a soft halo while focused, per the prototype's input style.
  Invalid fields keep their danger edge. The chat composer keeps its own framed
  look.
- 2b79a0c: The fade above "Show all instructions" on an agent's Overview now blends into the page instead of drawing a grey band. bui's `--bui-bg-inherit` is resolved again wherever a theme is applied, so outside a card it follows the theme's app background (white in the agent shell, bui's dark background in a dark theme) instead of bui's light default.
- 2b79a0c: Live round 2 fixes in the agent shell:

  - Customize's five tabs fit on one row at 375px. A strip of five or more tabs
    sets its labels a size smaller, pads them tighter and reaches a little into
    the page gutter at phone width; whole tabs still wrap to a second row when
    even that does not fit.
  - Each Customize tab titles the browser tab after itself ("Agents · Customize"),
    where every tab said "Customize".

- 2b79a0c: Toggling the Agent Platform opt-in in the settings now takes effect after a reload instead of mixing the shell and classic chrome. With both portals on, the classic logo leads to `app.rootRedirect` when it names a classic page and otherwise opens the Agent Platform in a new tab. Crossing between classic pages and the shell no longer paints a frame in the previous theme.
- 2b79a0c: Agent Platform on a phone: the first tap on **Continue**, **Send** or another button docked above the bottom bar works while the keyboard is up. The tap used to blur the text field first, the layout jumped back 56px under the finger, and the tap was lost.
- 2b79a0c: The StorageApi override is scoped to the agent platform: only the
  `agent-platform` bucket (pinned sessions, favorite agents, dismissed hints) is
  kept per user in `@backstage/plugin-user-settings-backend`. Every other bucket
  (starred entities, home-page visits, …) stays in the browser's localStorage as
  with Backstage's default storage, so the classic portal keeps its behaviour and
  its data. Nothing is migrated between the two.
- aa30d71: TelemetryDeck: an empty `app.telemetrydeck.appID` no longer breaks the frontend's initialisation silently. The app skips TelemetryDeck with one console warning and sends nothing; an initialisation failure (a missing salt, for one) is logged to the console once instead of dropping every signal without a word.
- 2b79a0c: Condense UI copy: the agent platform's descriptions, helper lines, empty states, hints, alerts and dialogs say only what the surrounding UI does not already make clear, and every sentence is complete and grammatical (no half sentences or telegram-style cuts, e.g. the skill form's hand-off banner).
- 8fef703: The GitHub Actions and Pull Requests tabs of a Component, and the GitHub
  Actions recent-runs card, are offered only on a portal with a GitHub login:
  `gs.github` (the person's GitHub grant in muster) or `auth.providers.github`.
  A portal with neither showed both tabs, and opening one led to a "Login
  Required: GitHub" dialog whose popup failed with `No auth provider registered
for 'github'`, over and over. Such a portal now shows neither tab, without
  any `app.extensions` entry. Documented in `docs/configuration.md`.
- 698fb08: Links inside banners in the Agent Platform are underlined and drawn in the link colour, so they stand out from the banner text on every banner colour.
- 89ad470: A server waiting for the person's MCP sign-in when the portal loads is in the
  notification inbox's summary toast again. The inbox's first read now waits the
  few seconds muster's sign-in status takes to settle, once muster has answered,
  instead of taking the waiting server in later as quietly unread. The status
  says when it has settled (`isSettled`).
- ca3ad93: Notification inbox: its toasts go on their own after 6 seconds instead of
  staying until closed — the catch-up summary, a burst, a session waiting,
  failing or finishing its turn, an MCP server waiting for sign-in, and a
  notification from another portal feature. The bell keeps the row. A toast
  still closes sooner once its row is read or its page is opened, and stays while
  the pointer rests on it. One raised while the window is visible but not
  focused counts its 6 seconds from when the window has the focus again.
- 2b79a0c: Lists in Customize and the new-agent flow now fit both a handful of entries and hundreds. The Customize search shows only on tabs with more than eight entries, or when a search is already set (a `?q=` link can now open a tab with that search). The Models and Connectors tabs show 20 rows at a time, and the model picker shows 12 cards at a time and always keeps the selected model visible. In the new-agent Tools step, a catalogue of 20 entries or fewer opens straight away, with no search and no _Browse the catalogue_ toggle.
- 0373fb1: While a person's action waits on the main sign-in, `<body>` names the callers
  that asked for the Login Required dialog in `data-login-requested-by`:
  `portal-fetch` for the portal's own requests, `cluster-token-mint` for a
  broker-backed installation's token. The dialog's text is unchanged. New
  exports: `asLoginRequestCaller`, `LOGIN_REQUESTED_BY_ATTRIBUTE` and the
  `LoginRequestCaller` type.
- 2b79a0c: Agent shell attention signals and list scale:

  - The "is waiting for you" toast now shows however the shell is laid out:
    with the rail collapsed and in the phone's bottom bar too, where it used to
    appear only while the rail was expanded. `NeedsInputToasts` is exported and
    mounted once per shell beside the rail, so it never fires twice.
  - More than three sessions starting to wait at once raise one "N sessions need
    your input" toast that opens Sessions on its Waiting chip, instead of a
    stack.
  - The rail lists the latest 8 pinned sessions; the rest are a "N more pinned"
    link to Sessions on its Pinned chip.
  - The ⌘K palette offers a filter chip only for kinds that have entries (none
    over a single kind), lists up to 50 rows while one kind's chip is on, and
    its "+N more" opens that kind's list searching for the same thing.
  - The shell's Sessions list opens narrowed when a link asks for it
    (`?q=` searches, `?state=` picks a chip).

- 610d01d: Every session-expired notice reads "Your session expired, sign in again.",
  from the one `SESSION_EXPIRED_MESSAGE` the kubernetes-react plugin exports; the
  Cluster access popover no longer says "Your session expired -- sign in again",
  and a rejected session reads "Your session was rejected, sign in again."
- 40e0039: Raise the transitive-dependency CVE `resolutions` to the currently-fixed versions so the High count in the published image is cut substantially (the previous pass cleared all fixable Critical findings but pinned to point-in-time versions that newer CVEs have since flagged). Updated/added pins: `tar` 7.5.11, `undici` v5 line to 6.27.0 and v7 lines to 7.28.0, `axios` v1 line to 1.16.0 and v0 line to 0.32.0, `protobufjs` 7.6.1, `basic-ftp` 5.3.1, `form-data` v2 to 2.5.6 and v4 to 4.0.6, `multer` 2.2.0, `node-forge` 1.4.0, `ws` 8.21.0, `fast-xml-builder` 1.1.7, and `minimatch` (3.x→3.1.4, 5.x→5.1.8, 7.4.x→7.4.8, 9.x→9.0.7, 10.x→10.2.3).
- dcdc3ec: Force fixed versions of vulnerable transitive npm dependencies via yarn `resolutions` to remediate the Critical/High CVEs that dominate the published `giantswarm/backstage` image scan. The OS base (`node:24-trixie-slim`) was already clean; every finding was in the bundled Node.js dependency layer. Pinned: `vm2` 3.11.5, `sha.js` 2.4.12, `protobufjs` 7.5.5, `basic-ftp` 5.2.0, `jsonpath-plus` 10.3.0; `fast-xml-parser` v4 line to 4.5.4 (v5 consumers untouched), `form-data` v2 line to 2.5.4 (v4 already fixed), `path-to-regexp` `~0.1.12` to 0.1.13, `axios` v1 line to 1.8.2, `tar` v6 line to 7.5.3, `undici` v5 line to 6.21.2, and `minimatch` `^10.0.0` to 10.0.3.
- 2b79a0c: Remove the session notifications bell from the agent shell's rail and mobile bar:
  the colored session dots in the rail are the notification mechanism. Removed
  exports: `SessionNotificationsBell`, `SessionNotificationsBellProps`,
  `useSessionNotifications` and `SessionNotificationSetting`. The mute/read
  markers stored under `sessionNotifications` in the `agent-platform` storage
  bucket are no longer read or written. The dots and their polling are unchanged.
- 2b79a0c: Telemetry page names for the Connectors tab follow its route rename
  (`Connectors`, `Connector`, `Connector tool`, `Connector registration`).
- 2b79a0c: The agent shell now works at phone width (375px). The shell publishes how much
  of the viewport's bottom edge its fixed mobile bar covers as
  `--agent-shell-mobile-bar-height` — the bar's 56px plus the iOS home-indicator
  inset — and the session view's docked composer sticks above it instead of
  being covered by it; in-flow pages (the home composer) clear the inset too.
  Tables built on core-components scroll inside their own box at phone width
  instead of widening the page. In the session view, long tool names in timeline
  rows ellipsize rather than overflowing, and the approval card's caption and
  buttons wrap onto separate lines. A workflow step's arguments grid on the
  workflow detail page folds to one column below 420px, like the steps section's
  grid already did.
- 87c03d2: The Agent Platform sign-in page leads with the full Giant Swarm logo, in the brand's own colors, instead of the ant beside "Agent Platform". A branded deployment sees its own logo there instead: its home page logo (`home-logo-light|dark.*`, `home-logo.*`), else its expanded sidebar logo (`logo-full.*`), named after the portal's `app.title`.
- 2b79a0c: Name the agent-platform shell's new pages in page-view telemetry: the Customize tabs (`/customize/<tab>`, the tab as the view), model hosting, the technical usage view and a connector's Used by and Settings tabs.
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [5bdbb49]
- Updated dependencies [1778411]
- Updated dependencies [7dbd60e]
- Updated dependencies [2b79a0c]
- Updated dependencies [34f5fc9]
- Updated dependencies [1fba94a]
- Updated dependencies [e95940e]
- Updated dependencies [2b79a0c]
- Updated dependencies [2978657]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [b2a4e74]
- Updated dependencies [d93da36]
- Updated dependencies [6c82397]
- Updated dependencies [2e425c5]
- Updated dependencies [6c096fb]
- Updated dependencies [60b2c76]
- Updated dependencies [322e58c]
- Updated dependencies [d19ad0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [004bdfe]
- Updated dependencies [5859267]
- Updated dependencies [d7b570d]
- Updated dependencies [e62dd24]
- Updated dependencies [2b9d403]
- Updated dependencies [382f7cc]
- Updated dependencies [7740b89]
- Updated dependencies [f3ab798]
- Updated dependencies [343d4b2]
- Updated dependencies [7b43a16]
- Updated dependencies [244719a]
- Updated dependencies [863da43]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [8988eeb]
- Updated dependencies [d6bec76]
- Updated dependencies [a59b04c]
- Updated dependencies [2c4e7eb]
- Updated dependencies [e59a84c]
- Updated dependencies [b097034]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [17f51ca]
- Updated dependencies [dc97358]
- Updated dependencies [2b79a0c]
- Updated dependencies [e0f7ae7]
- Updated dependencies [74e4a0b]
- Updated dependencies [37c3eb0]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2494c9a]
- Updated dependencies [83ad03b]
- Updated dependencies [0a2a223]
- Updated dependencies [0395e2d]
- Updated dependencies [2b79a0c]
- Updated dependencies [a47a299]
- Updated dependencies [86f7998]
- Updated dependencies [1f3fb8f]
- Updated dependencies [2b79a0c]
- Updated dependencies [69979f8]
- Updated dependencies [6e0bd9d]
- Updated dependencies [1c1f579]
- Updated dependencies [fb7354b]
- Updated dependencies [2b79a0c]
- Updated dependencies [986b054]
- Updated dependencies [3f7455f]
- Updated dependencies [113606d]
- Updated dependencies [b9433d4]
- Updated dependencies [a1e3699]
- Updated dependencies [b02b541]
- Updated dependencies [b6f72fb]
- Updated dependencies [1698bc1]
- Updated dependencies [91c421b]
- Updated dependencies [2d333a6]
- Updated dependencies [32f943c]
- Updated dependencies [f335a7f]
- Updated dependencies [19d8e11]
- Updated dependencies [48cf35b]
- Updated dependencies [55b2dd9]
- Updated dependencies [247709d]
- Updated dependencies [757d619]
- Updated dependencies [b0a1bd2]
- Updated dependencies [a59b04c]
- Updated dependencies [85b1ac8]
- Updated dependencies [4eaec47]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [9a71810]
- Updated dependencies [551e5d5]
- Updated dependencies [c5b9c46]
- Updated dependencies [0c2f870]
- Updated dependencies [7654695]
- Updated dependencies [1a05f26]
- Updated dependencies [f088683]
- Updated dependencies [4cdc2c0]
- Updated dependencies [e06dec9]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [7a49e7f]
- Updated dependencies [bff30cb]
- Updated dependencies [2b79a0c]
- Updated dependencies [9c53996]
- Updated dependencies [2b79a0c]
- Updated dependencies [a036f84]
- Updated dependencies [2b79a0c]
- Updated dependencies [335f7fe]
- Updated dependencies [335f7fe]
- Updated dependencies [ab3560e]
- Updated dependencies [7273a37]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [3373287]
- Updated dependencies [2b79a0c]
- Updated dependencies [a776d8b]
- Updated dependencies [2d1f914]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [c65731d]
- Updated dependencies [55e9be1]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [03a24b1]
- Updated dependencies [a4c4ba2]
- Updated dependencies [2b79a0c]
- Updated dependencies [808fb08]
- Updated dependencies [30e503d]
- Updated dependencies [bf367f1]
- Updated dependencies [5804cd2]
- Updated dependencies [cf61946]
- Updated dependencies [052624a]
- Updated dependencies [b65a95b]
- Updated dependencies [cb06b6c]
- Updated dependencies [e80ae14]
- Updated dependencies [9c69597]
- Updated dependencies [6052701]
- Updated dependencies [9e84495]
- Updated dependencies [2c2d773]
- Updated dependencies [fe372f7]
- Updated dependencies [2e38e0b]
- Updated dependencies [4dfd71d]
- Updated dependencies [6b1e119]
- Updated dependencies [573c689]
- Updated dependencies [42f645b]
- Updated dependencies [5b5d408]
- Updated dependencies [335f7fe]
- Updated dependencies [27e64aa]
- Updated dependencies [2b79a0c]
- Updated dependencies [6ab4cbf]
- Updated dependencies [2b79a0c]
- Updated dependencies [befc0c2]
- Updated dependencies [aa77803]
- Updated dependencies [dfce475]
- Updated dependencies [57df63e]
- Updated dependencies [2aaf08d]
- Updated dependencies [d6bec76]
- Updated dependencies [d6bec76]
- Updated dependencies [e5a5106]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [b5f7aa4]
- Updated dependencies [69bba88]
- Updated dependencies [335f7fe]
- Updated dependencies [2b79a0c]
- Updated dependencies [328ebcb]
- Updated dependencies [2b79a0c]
- Updated dependencies [6fe3050]
- Updated dependencies [335f7fe]
- Updated dependencies [7715042]
- Updated dependencies [fda0620]
- Updated dependencies [3e4bc2a]
- Updated dependencies [28d3fe0]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [9ea8cf0]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [6ce4a71]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [c4f3eca]
- Updated dependencies [2c4e7eb]
- Updated dependencies [9eab10f]
- Updated dependencies [a021ef9]
- Updated dependencies [e1f1c38]
- Updated dependencies [2bb7acd]
- Updated dependencies [839cf0a]
- Updated dependencies [d7c8277]
- Updated dependencies [f47e1e7]
- Updated dependencies [8bcea5e]
- Updated dependencies [e807fa6]
- Updated dependencies [9e57736]
- Updated dependencies [341e658]
- Updated dependencies [4f45e35]
- Updated dependencies [88d2fa8]
- Updated dependencies [69eaff0]
- Updated dependencies [54925ab]
- Updated dependencies [3980275]
- Updated dependencies [83cc49a]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [59f12a0]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [fedd5d8]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [f4fd3d2]
- Updated dependencies [d129ee1]
- Updated dependencies [2e5ece2]
- Updated dependencies [2b94c2a]
- Updated dependencies [e49717c]
- Updated dependencies [2a9d630]
- Updated dependencies [2b79a0c]
- Updated dependencies [9188650]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [9312feb]
- Updated dependencies [5d5877a]
- Updated dependencies [69782ef]
- Updated dependencies [a060513]
- Updated dependencies [4ec284d]
- Updated dependencies [a56114f]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [89dc2ed]
- Updated dependencies [3452758]
- Updated dependencies [af67bbf]
- Updated dependencies [b30a7fc]
- Updated dependencies [408bdfe]
- Updated dependencies [d4ea92f]
- Updated dependencies [aad1e93]
- Updated dependencies [1e1e0e3]
- Updated dependencies [2b79a0c]
- Updated dependencies [9c0ba49]
- Updated dependencies [2b79a0c]
- Updated dependencies [281d787]
- Updated dependencies [ef01d42]
- Updated dependencies [4c69b72]
- Updated dependencies [9dcfef0]
- Updated dependencies [85e7d8c]
- Updated dependencies [bf3b759]
- Updated dependencies [3a5d5e3]
- Updated dependencies [293e889]
- Updated dependencies [be7bd04]
- Updated dependencies [8f3cd85]
- Updated dependencies [9602074]
- Updated dependencies [577c542]
- Updated dependencies [8425eed]
- Updated dependencies [73bc416]
- Updated dependencies [f90366e]
- Updated dependencies [f6f1d50]
- Updated dependencies [55db519]
- Updated dependencies [2b79a0c]
- Updated dependencies [464f5ad]
- Updated dependencies [2fa183d]
- Updated dependencies [9e00143]
- Updated dependencies [d87fd9d]
- Updated dependencies [aad1e93]
- Updated dependencies [602f2a7]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [b63373b]
- Updated dependencies [4f6d765]
- Updated dependencies [698fb08]
- Updated dependencies [2b79a0c]
- Updated dependencies [ea12ebb]
- Updated dependencies [158457a]
- Updated dependencies [600a4c3]
- Updated dependencies [d0bf6da]
- Updated dependencies [c3409fb]
- Updated dependencies [fd4dc77]
- Updated dependencies [4048e91]
- Updated dependencies [67a32ef]
- Updated dependencies [9fd228e]
- Updated dependencies [4c4b507]
- Updated dependencies [f905068]
- Updated dependencies [4bcdf2e]
- Updated dependencies [86eec55]
- Updated dependencies [2b79a0c]
- Updated dependencies [e928a56]
- Updated dependencies [2b79a0c]
- Updated dependencies [205d9b4]
- Updated dependencies [2b79a0c]
- Updated dependencies [99cede2]
- Updated dependencies [2b79a0c]
- Updated dependencies [f088683]
- Updated dependencies [884bd42]
- Updated dependencies [6fe84bd]
- Updated dependencies [a2443de]
- Updated dependencies [884bd42]
- Updated dependencies [6b84a5f]
- Updated dependencies [884bd42]
- Updated dependencies [2f5598e]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [23bfca0]
- Updated dependencies [2b79a0c]
- Updated dependencies [e33193b]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [bebda60]
- Updated dependencies [d82c4c6]
- Updated dependencies [13225d7]
- Updated dependencies [87b1c2e]
- Updated dependencies [3dbde6e]
- Updated dependencies [a1292a5]
- Updated dependencies [6822ed1]
- Updated dependencies [4ea4c78]
- Updated dependencies [ee7fe5a]
- Updated dependencies [d29ac2a]
- Updated dependencies [573b34d]
- Updated dependencies [b4dc429]
- Updated dependencies [d19ad0c]
- Updated dependencies [75cb9fa]
- Updated dependencies [526dd01]
- Updated dependencies [2c383a6]
- Updated dependencies [2789f3d]
- Updated dependencies [3043a1d]
- Updated dependencies [0a05757]
- Updated dependencies [66ac70b]
- Updated dependencies [8967f50]
- Updated dependencies [6720990]
- Updated dependencies [cfb48ae]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [d14ebda]
- Updated dependencies [0811b1e]
- Updated dependencies [74e4a0b]
- Updated dependencies [e807fa6]
- Updated dependencies [e9a6141]
- Updated dependencies [b79cf20]
- Updated dependencies [104d1bc]
- Updated dependencies [5e54675]
- Updated dependencies [1f1b881]
- Updated dependencies [0d6360e]
- Updated dependencies [faaf78e]
- Updated dependencies [0d6d9f3]
- Updated dependencies [6e1050e]
- Updated dependencies [0edc1c4]
- Updated dependencies [bbb9e16]
- Updated dependencies [2c6f671]
- Updated dependencies [0b2fa7f]
- Updated dependencies [a9b5795]
- Updated dependencies [e447f16]
- Updated dependencies [b431a04]
- Updated dependencies [89ad470]
- Updated dependencies [2b79a0c]
- Updated dependencies [8402eee]
- Updated dependencies [6a5c0d4]
- Updated dependencies [e5bd97a]
- Updated dependencies [381d16d]
- Updated dependencies [ea5fd6f]
- Updated dependencies [5c82125]
- Updated dependencies [b820660]
- Updated dependencies [871a9cb]
- Updated dependencies [c25dd0b]
- Updated dependencies [553814b]
- Updated dependencies [4f6d765]
- Updated dependencies [ea12ebb]
- Updated dependencies [2e425c5]
- Updated dependencies [322e58c]
- Updated dependencies [d19ad0c]
- Updated dependencies [61b4c34]
- Updated dependencies [b2c5996]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [25fc7da]
- Updated dependencies [2b79a0c]
- Updated dependencies [4114dde]
- Updated dependencies [0373fb1]
- Updated dependencies [32f7b03]
- Updated dependencies [731296e]
- Updated dependencies [56d8c05]
- Updated dependencies [ee2786b]
- Updated dependencies [b628d71]
- Updated dependencies [ad90805]
- Updated dependencies [f806f76]
- Updated dependencies [2b79a0c]
- Updated dependencies [4f6d765]
- Updated dependencies [87b1c2e]
- Updated dependencies [5b9c5f4]
- Updated dependencies [2b79a0c]
- Updated dependencies [0fd7769]
- Updated dependencies [2b79a0c]
- Updated dependencies [3489cdb]
- Updated dependencies [cfb83c6]
- Updated dependencies [b990251]
- Updated dependencies [846f143]
- Updated dependencies [9e57736]
- Updated dependencies [578b163]
- Updated dependencies [57d8d40]
- Updated dependencies [7b4b7ae]
- Updated dependencies [2b14d41]
- Updated dependencies [55db519]
- Updated dependencies [607d514]
- Updated dependencies [d200952]
- Updated dependencies [578b163]
- Updated dependencies [2b79a0c]
- Updated dependencies [478aa4d]
- Updated dependencies [2b79a0c]
- Updated dependencies [7518832]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [94a61cb]
- Updated dependencies [2b79a0c]
- Updated dependencies [28aada8]
- Updated dependencies [ee800aa]
- Updated dependencies [578b163]
- Updated dependencies [7c9e6d6]
- Updated dependencies [c8743f8]
- Updated dependencies [f2cc1f8]
- Updated dependencies [7b63a47]
- Updated dependencies [5851bba]
- Updated dependencies [2b79a0c]
- Updated dependencies [6f4d55e]
- Updated dependencies [2b79a0c]
- Updated dependencies [4b7522d]
- Updated dependencies [69eaff0]
- Updated dependencies [159c276]
- Updated dependencies [75cb9fa]
- Updated dependencies [1642eed]
- Updated dependencies [578b163]
- Updated dependencies [c4a1640]
- Updated dependencies [9a71810]
- Updated dependencies [4cdc2c0]
- Updated dependencies [c1c65ee]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [f9644fb]
- Updated dependencies [6205cca]
- Updated dependencies [578b163]
- Updated dependencies [f410853]
- Updated dependencies [7ff288f]
- Updated dependencies [ff6278b]
- Updated dependencies [578b163]
- Updated dependencies [28aada8]
- Updated dependencies [5f09b20]
- Updated dependencies [e97558c]
- Updated dependencies [c3a9998]
- Updated dependencies [ab9b7a0]
- Updated dependencies [f8be62f]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [1305e9e]
- Updated dependencies [c604256]
- Updated dependencies [6b18a17]
- Updated dependencies [70eeb29]
- Updated dependencies [2b79a0c]
- Updated dependencies [d68f887]
- Updated dependencies [92f025f]
- Updated dependencies [65d8d60]
- Updated dependencies [0bed874]
- Updated dependencies [6b3ac77]
- Updated dependencies [ff8b3f1]
- Updated dependencies [2995471]
- Updated dependencies [2b79a0c]
- Updated dependencies [954a810]
- Updated dependencies [8d67e83]
- Updated dependencies [f90366e]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [54ea033]
- Updated dependencies [728d50e]
- Updated dependencies [c482453]
- Updated dependencies [5e9b874]
- Updated dependencies [eba6372]
- Updated dependencies [2b79a0c]
- Updated dependencies [32f943c]
- Updated dependencies [4aa60ba]
- Updated dependencies [71d7a44]
- Updated dependencies [5cf5f33]
- Updated dependencies [3383e35]
- Updated dependencies [578b163]
- Updated dependencies [578b163]
- Updated dependencies [f47797c]
- Updated dependencies [28aada8]
- Updated dependencies [59f12a0]
- Updated dependencies [23d3558]
- Updated dependencies [2b79a0c]
- Updated dependencies [28aada8]
- Updated dependencies [b8afa37]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [d19ad0c]
- Updated dependencies [799d6c3]
- Updated dependencies [2b79a0c]
- Updated dependencies [578b163]
- Updated dependencies [d95e52d]
- Updated dependencies [578b163]
- Updated dependencies [2b79a0c]
- Updated dependencies [8e3b668]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [bbb9406]
- Updated dependencies [9180429]
- Updated dependencies [12aaa8b]
- Updated dependencies [610d01d]
- Updated dependencies [ca6ffd8]
- Updated dependencies [398c4b1]
- Updated dependencies [d419735]
- Updated dependencies [cd1b0b0]
- Updated dependencies [f14f7ab]
- Updated dependencies [8fe23f0]
- Updated dependencies [06a9c19]
- Updated dependencies [d817adf]
- Updated dependencies [d1826fa]
- Updated dependencies [22b2ad6]
- Updated dependencies [7174a9c]
- Updated dependencies [3cea21c]
- Updated dependencies [59e31d6]
- Updated dependencies [fd7799f]
- Updated dependencies [b15951d]
- Updated dependencies [0987634]
- Updated dependencies [0bba1e6]
- Updated dependencies [f2af09f]
- Updated dependencies [aed0b9c]
- Updated dependencies [1ed9e31]
- Updated dependencies [7c5e287]
- Updated dependencies [d63665c]
- Updated dependencies [6909d96]
- Updated dependencies [583fb43]
- Updated dependencies [a47a299]
- Updated dependencies [582faca]
- Updated dependencies [f73f82e]
- Updated dependencies [33a02dc]
- Updated dependencies [221d872]
- Updated dependencies [a69dadf]
- Updated dependencies [ce9e155]
- Updated dependencies [7edb60f]
- Updated dependencies [104f638]
- Updated dependencies [1f00656]
- Updated dependencies [7e92eb9]
- Updated dependencies [fa65c45]
- Updated dependencies [5c843a9]
- Updated dependencies [2a02d2f]
- Updated dependencies [a8bb5a6]
- Updated dependencies [5b036fc]
- Updated dependencies [2b79a0c]
- Updated dependencies [e8c6d73]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [c81464c]
- Updated dependencies [a6c427b]
- Updated dependencies [b9aff1b]
- Updated dependencies [741669e]
- Updated dependencies [7a6b30e]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [564456f]
- Updated dependencies [83cc65c]
- Updated dependencies [34d161d]
- Updated dependencies [a7a9a6e]
- Updated dependencies [bfa597e]
- Updated dependencies [f46a45f]
- Updated dependencies [3199a67]
- Updated dependencies [ea1324f]
- Updated dependencies [b6a5641]
- Updated dependencies [93210e4]
- Updated dependencies [f6f1d50]
- Updated dependencies [6ead0ab]
- Updated dependencies [a47a299]
- Updated dependencies [bb9134b]
- Updated dependencies [3c8bcd0]
- Updated dependencies [7a5904a]
- Updated dependencies [b863d7c]
- Updated dependencies [bfe6914]
- Updated dependencies [beda76b]
- Updated dependencies [296a1e0]
- Updated dependencies [d3378b3]
- Updated dependencies [2b79a0c]
- Updated dependencies [92d42d6]
- Updated dependencies [a8bb5a6]
- Updated dependencies [1ec7387]
- Updated dependencies [bddd1c9]
- Updated dependencies [389a40b]
- Updated dependencies [2b79a0c]
- Updated dependencies [0ca1de7]
- Updated dependencies [13e335e]
- Updated dependencies [d7b3983]
- Updated dependencies [77d7831]
- Updated dependencies [f568ed3]
- Updated dependencies [fd05081]
- Updated dependencies [ee7fe5a]
- Updated dependencies [fa4ae37]
- Updated dependencies [b4a3dee]
- Updated dependencies [ebd7572]
- Updated dependencies [2b79a0c]
- Updated dependencies [bf1e9b2]
- Updated dependencies [2b79a0c]
- Updated dependencies [500dedb]
- Updated dependencies [eb7ed35]
- Updated dependencies [69e07c8]
- Updated dependencies [12aaa8b]
- Updated dependencies [e77e553]
- Updated dependencies [eb2bbd1]
- Updated dependencies [565a7b5]
- Updated dependencies [2b79a0c]
- Updated dependencies [aecc202]
- Updated dependencies [4f6d765]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [f205e33]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [f985210]
- Updated dependencies [ba553f1]
- Updated dependencies [eb337fb]
- Updated dependencies [5d7602c]
- Updated dependencies [14e878c]
- Updated dependencies [90f37c4]
- Updated dependencies [2b79a0c]
- Updated dependencies [bce6f2c]
- Updated dependencies [2b79a0c]
- Updated dependencies [14e878c]
- Updated dependencies [14e878c]
- Updated dependencies [a2443de]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [a5ec0eb]
- Updated dependencies [2b79a0c]
- Updated dependencies [220e7c7]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [b44a375]
- Updated dependencies [2b79a0c]
- Updated dependencies [49263b7]
- Updated dependencies [1893681]
- Updated dependencies [f94930d]
- Updated dependencies [b63373b]
- Updated dependencies [cba71a8]
- Updated dependencies [2b79a0c]
- Updated dependencies [0bed874]
- Updated dependencies [483c8f4]
- Updated dependencies [e807fa6]
- Updated dependencies [b097034]
- Updated dependencies [2e425c5]
- Updated dependencies [6e0bd9d]
- Updated dependencies [b9433d4]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [322e58c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [0d6360e]
- Updated dependencies [d19ad0c]
- Updated dependencies [b990251]
- Updated dependencies [2b79a0c]
- Updated dependencies [d9673e8]
- Updated dependencies [9e57736]
- Updated dependencies [2b79a0c]
- Updated dependencies [d95e52d]
- Updated dependencies [ff8b3f1]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [a8bb5a6]
- Updated dependencies [1ec7387]
- Updated dependencies [d63665c]
- Updated dependencies [6ce4a71]
- Updated dependencies [2b79a0c]
- Updated dependencies [9fab6b1]
- Updated dependencies [2b79a0c]
- Updated dependencies [420557f]
- Updated dependencies [3130bf4]
- Updated dependencies [2b79a0c]
- Updated dependencies [600a4c3]
- Updated dependencies [2b79a0c]
- Updated dependencies [ebb3d7a]
- Updated dependencies [2b79a0c]
- Updated dependencies [6079d5b]
- Updated dependencies [e6ced92]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [103014c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [ca3ad93]
- Updated dependencies [af67bbf]
- Updated dependencies [d9673e8]
- Updated dependencies [b773056]
- Updated dependencies [b032f65]
- Updated dependencies [0388b0e]
- Updated dependencies [d400274]
- Updated dependencies [66c658c]
- Updated dependencies [cbab22f]
- Updated dependencies [849157e]
- Updated dependencies [b613f6f]
- Updated dependencies [167c24c]
- Updated dependencies [668fce8]
- Updated dependencies [0af6fea]
- Updated dependencies [2b79a0c]
  - @giantswarm/backstage-plugin-agent-platform@1.0.0
  - @giantswarm/backstage-plugin-muster@0.4.0
  - @giantswarm/backstage-plugin-agent-platform-common@1.0.0
  - @giantswarm/backstage-plugin-kubernetes-react@1.0.0
  - @giantswarm/backstage-plugin-ui-react@0.9.0
  - @giantswarm/backstage-plugin-flux-react@0.15.0
  - @giantswarm/backstage-plugin-gs@0.71.0
  - @giantswarm/backstage-plugin-analytics-react@0.2.0
  - @giantswarm/backstage-plugin-repositories@0.1.0
  - @giantswarm/backstage-plugin-platform-capabilities@0.1.0
  - @giantswarm/backstage-plugin-bot-prs@0.1.0
  - @giantswarm/backstage-plugin-ai-chat@0.15.0
  - @giantswarm/backstage-plugin-plans@0.1.0
  - @giantswarm/backstage-plugin-roadmap@0.1.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.6.0
  - @giantswarm/backstage-plugin-flux@0.10.0

## 0.40.7

### Patch Changes

- 3bcae7c: Cluster access is now established for every broker-covered installation on app load, independent of the current route, and the sidebar cluster-access status element is always visible (each installation starts in a new `connecting` state). Proxy requests — including broker token mints — are bounded by a global concurrency limit (`gs.kubernetes.proxyMaxConcurrency`, default 6) so the startup fan-out no longer overwhelms the broker and apiservers with a storm of simultaneous connections that intermittently time out before recovering.
- ff0fdb0: Migrate the example Grafana plugin config from the deprecated `grafana.domain` to the new `grafana.hosts[]` format to silence the deprecation warning.
- Updated dependencies [3bcae7c]
- Updated dependencies [2ed9ab4]
  - @giantswarm/backstage-plugin-gs@0.70.0
  - @giantswarm/backstage-plugin-flux-react@0.14.2
  - @giantswarm/backstage-plugin-flux@0.9.2

## 0.40.6

### Patch Changes

- Updated dependencies [865790a]
  - @giantswarm/backstage-plugin-kubernetes-react@0.16.0
  - @giantswarm/backstage-plugin-gs@0.69.0
  - @giantswarm/backstage-plugin-flux@0.9.1
  - @giantswarm/backstage-plugin-flux-react@0.14.1

## 0.40.5

### Patch Changes

- Updated dependencies [5b7e7ba]
- Updated dependencies [bc88c69]
  - @giantswarm/backstage-plugin-gs@0.68.0
  - @giantswarm/backstage-plugin-ai-chat@0.14.0
  - @giantswarm/backstage-plugin-muster@0.3.0

## 0.40.4

### Patch Changes

- c117a5e: Support muster MCP servers behind per-user auth (`authProvider` entries in
  `aiChat.mcp`): the muster frontend now forwards the user's OAuth token to the
  muster-backend proxy, which opens per-user MCP sessions. Previously such
  servers were reported as unconfigured and the Workflows page failed with a 503.

  Also addresses review feedback on the initial muster plugins: the shared MCP
  client cache moved from ai-chat-backend to `@giantswarm/backstage-plugin-gs-node`
  and is reused by muster-backend; config parsing no longer throws on unnamed
  `aiChat.mcp` entries; muster-backend uses `@backstage/errors` classes instead
  of a hand-rolled error middleware; query parameter validation rejects empty
  and repeated values; execution fetch errors are surfaced in the UI instead of
  being silently swallowed; duplicate workflow step ids no longer drop nodes
  from the graph; and `formatDuration` is shared instead of copy-pasted.

- Updated dependencies [c117a5e]
  - @giantswarm/backstage-plugin-muster@0.2.0

## 0.40.3

### Patch Changes

- 41a2afb: Add muster workflow visualization: a new `muster` frontend plugin renders
  workflow definitions as flow diagrams (one node per step, dashed condition
  edges) with execution history and live per-step status overlay, backed by a
  new `muster-backend` plugin that proxies the muster MCP server's
  `core_workflow_*` tools over REST (reusing the `aiChat.mcp` entry named
  `muster`).
- Updated dependencies [41a2afb]
  - @giantswarm/backstage-plugin-muster@0.1.0

## 0.40.2

### Patch Changes

- 44c9c69: Migrate the Grafana plugin from `@k-phoen/backstage-plugin-grafana` to the actively maintained `@backstage-community/plugin-grafana` (v0.20.0). The exported symbols (`grafanaPlugin`, `EntityGrafanaDashboardsCard`, `isDashboardSelectorAvailable`) and the `grafana.domain` configuration are unchanged, so this is a drop-in replacement with no behavior change.
- Updated dependencies [6aea60f]
  - @giantswarm/backstage-plugin-flux-react@0.14.0
  - @giantswarm/backstage-plugin-flux@0.9.0
  - @giantswarm/backstage-plugin-gs@0.67.0

## 0.40.1

### Patch Changes

- 9f83c43: Stop reporting "Untracked page view" warnings to Sentry for paths that do not match any registered app route. Bot/scanner probes against the public URLs (e.g. `/wp-login.php`) land on the "Not Found" page and previously created noise issues in Sentry. Untracked page views on real app routes are still reported.

## 0.40.0

### Minor Changes

- ac09102: Add PagerDuty integration: "Who is on call" entity card, catalog processor that auto-annotates entities with PagerDuty IDs, and MCP action to resolve PagerDuty IDs from catalog entities.

## 0.39.1

### Patch Changes

- Updated dependencies [02b1923]
- Updated dependencies [9cf3777]
  - @giantswarm/backstage-plugin-ai-chat@0.13.2
  - @giantswarm/backstage-plugin-ai-chat-react@0.5.0
  - @giantswarm/backstage-plugin-gs@0.66.0
  - @giantswarm/backstage-plugin-flux-react@0.13.3

## 0.39.0

### Minor Changes

- fe962ac: Allow customization of theme colors

## 0.38.5

### Patch Changes

- 1ab6877: Replace the `fa fa-kubernetes` Font Awesome icon in `KubernetesVersion` with an inline `KubernetesIcon` SVG component, and remove the now-unused Font Awesome kit integration (script tag, `faIcon` helper, and `use.fortawesome.com` CSP entry).
- Updated dependencies [b01606a]
- Updated dependencies [d9e4112]
- Updated dependencies [b01606a]
- Updated dependencies [1ab6877]
  - @giantswarm/backstage-plugin-ai-chat@0.13.1
  - @giantswarm/backstage-plugin-gs@0.65.1

## 0.38.4

### Patch Changes

- Updated dependencies [3953b15]
- Updated dependencies [3953b15]
- Updated dependencies [3953b15]
- Updated dependencies [3953b15]
  - @giantswarm/backstage-plugin-ai-chat@0.13.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.4.3

## 0.38.3

### Patch Changes

- 3473759: Avoid flashing the default logo while the branding manifest is loading.
- b47de86: Make sidebar logo image height configurable via `app.branding.logo.height`.

## 0.38.2

### Patch Changes

- 525eedb: Cache-bust custom branding logo URLs by appending the asset's mtime as a `?v=` query string, so replaced logos appear immediately instead of being served stale from the browser cache.
- Updated dependencies [693d573]
- Updated dependencies [0c368e6]
  - @giantswarm/backstage-plugin-ai-chat@0.12.1

## 0.38.1

### Patch Changes

- a240221: Decouple custom branding from the gs-backend plugin. Branding asset serving moves to a dedicated `branding` backend plugin colocated in `packages/backend/src/branding/`, registered unconditionally so it works in deployments without a `gs:` config block. The frontend hook now resolves assets via the `branding` discovery prefix at `/api/branding/*`.

## 0.38.0

### Minor Changes

- 0f6cd54: Add custom branding asset support with logo overrides, allowing organizations to customize UI logos via mounted volumes without code changes.

## 0.37.1

### Patch Changes

- f843e9e: Fix deprecation warning for the user settings General sub-page by migrating
  from the deprecated `config.schema` option to the new top-level `configSchema`
  option using a Standard Schema value from `zod` v4. Adds `zod@^4.3.6` as a
  direct dependency of `packages/app` so the schema resolves against a Zod
  build that includes JSON Schema conversion (the `zod/v4` subpath of Zod v3
  does not).
- 5fc31b3: Fix React "Each child in a list should have a unique key prop" warning
  emitted on the root page by adding a `key` to the scaffolder "Create..."
  `SidebarItem` in the main sidebar.
- Updated dependencies [d8d8e7b]
  - @giantswarm/backstage-plugin-ai-chat@0.12.0

## 0.37.0

### Minor Changes

- 52049ca: Update Backstage to 1.50.2.
- 52049ca: Migrate scaffolder pages to NFS SubPageBlueprint layout.
- 89aa3f2: Use custom X-Backstage-Token header for Backstage identity tokens to avoid conflicts with ingress-level Basic auth on the Authorization header.

### Patch Changes

- 89aa3f2: Allow hiding the Backstage Identity card on the settings general page via extension config.
- 89aa3f2: Use `ProxiedSignInPage` with guest provider as fallback when Dex auth is not configured.
- 89aa3f2: Make sidebar nav items configurable via NFS extensions. Search, catalog, AI chat, and scaffolder sidebar items now respect their extension enabled state. Dividers between groups are only rendered when the group has visible items.

## 0.36.0

### Minor Changes

- b928d80: Add custom review step for scaffolder templates.

### Patch Changes

- Updated dependencies [b928d80]
- Updated dependencies [b928d80]
- Updated dependencies [b928d80]
- Updated dependencies [34f5797]
- Updated dependencies [b928d80]
- Updated dependencies [8a1fbdc]
- Updated dependencies [b928d80]
- Updated dependencies [b928d80]
  - @giantswarm/backstage-plugin-gs@0.65.0
  - @giantswarm/backstage-plugin-kubernetes-react@0.15.0
  - @giantswarm/backstage-plugin-flux@0.8.3
  - @giantswarm/backstage-plugin-flux-react@0.13.2

## 0.35.3

### Patch Changes

- Updated dependencies [fca7f1a]
  - @giantswarm/backstage-plugin-gs@0.64.0

## 0.35.2

### Patch Changes

- Updated dependencies [46094be]
- Updated dependencies [13bfeaf]
  - @giantswarm/backstage-plugin-gs@0.63.0

## 0.35.1

### Patch Changes

- Updated dependencies [c331208]
- Updated dependencies [e7f7b27]
- Updated dependencies [e7f7b27]
  - @giantswarm/backstage-plugin-gs@0.62.0
  - @giantswarm/backstage-plugin-ai-chat@0.11.3

## 0.35.0

### Minor Changes

- 9bd53c6: Add inbound dependency table to component entity page, little title improvements

### Patch Changes

- 8443e6c: Update Backstage to 1.49.3 and fix entity relation cards (Has Components, Has Resources, etc.) showing only one row by forcing deduplication of @backstage/plugin-catalog-react to 2.1.1, which contains the EntityDataTable pagination fix.
- 27a2c97: Add Graph tab with catalog relations graph for system entities.
- Updated dependencies [27a2c97]
  - @giantswarm/backstage-plugin-gs@0.61.3

## 0.34.0

### Minor Changes

- 90343c4: Move route bindings from App.tsx bindRoutes to declarative app-config.yaml for NFS compatibility.

### Patch Changes

- 90343c4: Move ai-chat-verbose-debugging feature flag from app overrides module to the ai-chat plugin.
- 90343c4: Clean up App.tsx: reorganize imports and features by group, move flux overrides to modules directory, remove stale comment.
- 31f7895: Migrate entity pages to NFS composable system, removing legacy EntityPage override and consolidating catalog extensions into NFS modules.
- Updated dependencies [9d911b1]
- Updated dependencies [90343c4]
- Updated dependencies [31f7895]
- Updated dependencies [206058e]
- Updated dependencies [31f7895]
  - @giantswarm/backstage-plugin-gs@0.61.1
  - @giantswarm/backstage-plugin-flux-react@0.13.1
  - @giantswarm/backstage-plugin-ai-chat@0.11.2

## 0.33.0

### Minor Changes

- 0860ea0: Update Backstage to 1.49.2. Migrate test utilities from @backstage/test-utils to @backstage/frontend-test-utils. Add @backstage/cli-defaults. Fix zod v3/v4 resolution, AiChatFab route crash, and TypeScript issues.
- 235dbc4: Refactor NFS migration: extract nav, user settings, scaffolder (page + API), home page, AI chat, kubernetes, api-docs, and app-level overrides into dedicated NFS modules, remove custom search page override in favor of upstream NFS page.

### Patch Changes

- c06f5bf: Replace AI chat floating action button with a sidebar nav item that toggles the chat drawer.
- Updated dependencies [c06f5bf]
- Updated dependencies [0860ea0]
- Updated dependencies [c06f5bf]
- Updated dependencies [c06f5bf]
- Updated dependencies [b5802af]
- Updated dependencies [c06f5bf]
- Updated dependencies [c06f5bf]
- Updated dependencies [584a717]
- Updated dependencies [2fbeb40]
- Updated dependencies [6e7c096]
  - @giantswarm/backstage-plugin-ai-chat@0.11.1
  - @giantswarm/backstage-plugin-gs@0.61.0
  - @giantswarm/backstage-plugin-flux-react@0.13.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.4.1
  - @giantswarm/backstage-plugin-kubernetes-react@0.14.1
  - @giantswarm/backstage-plugin-flux@0.8.2

## 0.32.2

### Patch Changes

- Updated dependencies [b3e9dd7]
- Updated dependencies [c87b451]
- Updated dependencies [35dc69b]
  - @giantswarm/backstage-plugin-ai-chat@0.11.0
  - @giantswarm/backstage-plugin-gs@0.60.0

## 0.32.1

### Patch Changes

- Updated dependencies [5a216f5]
- Updated dependencies [d7cd901]
  - @giantswarm/backstage-plugin-gs@0.59.1
  - @giantswarm/backstage-plugin-ai-chat-react@0.4.0
  - @giantswarm/backstage-plugin-ai-chat@0.10.0
  - @giantswarm/backstage-plugin-flux-react@0.12.2

## 0.32.0

### Minor Changes

- 9997d4a: Add deployment edit mode with DeploymentPicker and EntityPicker scaffolder fields, EditDeploymentButton on deployment pages, disabledWhenField support across pickers, and hidden template filtering.

### Patch Changes

- Updated dependencies [9997d4a]
- Updated dependencies [9997d4a]
- Updated dependencies [a0aa682]
- Updated dependencies [b1526bc]
  - @giantswarm/backstage-plugin-kubernetes-react@0.14.0
  - @giantswarm/backstage-plugin-gs@0.59.0
  - @giantswarm/backstage-plugin-flux@0.8.1
  - @giantswarm/backstage-plugin-flux-react@0.12.1

## 0.31.3

### Patch Changes

- Updated dependencies [9efa04b]
- Updated dependencies [3e52c89]
  - @giantswarm/backstage-plugin-gs@0.58.0

## 0.31.2

### Patch Changes

- 6f3294a: Fix legacy plugin route refs not discovered in NFS app for github-actions, circleci, and github-pull-requests plugins.
- Updated dependencies [b4e604e]
  - @giantswarm/backstage-plugin-gs@0.57.0

## 0.31.1

### Patch Changes

- 8fc5501: Fix "App context is not available" and missing Grafana API errors on group entity pages. Add `@backstage/core-plugin-api` to yarn resolutions to ensure all plugins use the NFS-compatible version, and register the Grafana legacy plugin API via `ApiBlueprint` in the app module.

## 0.31.0

### Minor Changes

- 668ab64: Migrate GS plugin to New Frontend System (NFS) with PageBlueprint, NavItemBlueprint, and ApiBlueprint. Scaffolder field extensions remain on a temporary legacy compat plugin.
- ad5bd10: Migrate icons, sign-in page, and feature flags from legacy `convertLegacyAppOptions` to NFS extensions. Icons use `IconBundleBlueprint`, sign-in page uses `SignInPageBlueprint`, and feature flags use `createFrontendModule({ featureFlags })`. The `convertLegacyAppOptions` compat bridge is now fully removed.
- 915083b: Migrate routes from legacy FlatRoutes to NFS PageBlueprint overrides. Upstream NFS plugins now provide pages directly, with custom override modules for home, catalog, search, and user settings pages.
- 915083b: Remove EntityKubernetesContent and show-kubernetes-resources feature flag from entity page.
- 2f4aec1: Migrate app-level APIs from legacy createApiFactory to NFS ApiBlueprint modules. All 7 core API overrides (error reporter, analytics, discovery, fetch, SCM integrations, SCM auth, GitHub auth) are now registered via `createFrontendModule({ pluginId: 'app' })` in `appModules.tsx`, replacing the legacy `apis.ts`.
- 915083b: Remove convertLegacyAppRoot compat bridge and migrate sidebar to NFS NavContentBlueprint.
- 915083b: Replace GSFeatureEnabled with NFS config-based extension toggling. Page and nav-item blueprints are now disabled by default and enabled via `app.extensions` in app-config.yaml. Delete FeatureEnabled and MainMenu components from gs plugin.
- ebd466f: Update Backstage dependencies from 1.47.3 to 1.48.2.
- d8aa6f6: Migrate scaffolder to NFS: convert field extensions to FormFieldBlueprint, replace legacy scaffolder route with NFS page override, and remove temporary gsScaffolderPlugin.

### Patch Changes

- ebd466f: Fix API_FACTORY_CONFLICT errors by migrating custom API overrides to NFS frontend modules.
- Updated dependencies [668ab64]
- Updated dependencies [cb36dac]
- Updated dependencies [915083b]
- Updated dependencies [ebd466f]
- Updated dependencies [d8aa6f6]
- Updated dependencies [4ef43b2]
- Updated dependencies [0a0bea4]
  - @giantswarm/backstage-plugin-gs@0.56.0
  - @giantswarm/backstage-plugin-flux-react@0.12.0
  - @giantswarm/backstage-plugin-ai-chat@0.9.0
  - @giantswarm/backstage-plugin-flux@0.8.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.3.0
  - @giantswarm/backstage-plugin-error-reporter-react@0.3.0
  - @giantswarm/backstage-plugin-kubernetes-react@0.13.0

## 0.30.2

### Patch Changes

- Updated dependencies [cd72c54]
- Updated dependencies [4ba7cab]
- Updated dependencies [5850ce3]
- Updated dependencies [cb579b3]
- Updated dependencies [dde73a8]
  - @giantswarm/backstage-plugin-ai-chat-react@0.2.1
  - @giantswarm/backstage-plugin-ai-chat@0.8.0
  - @giantswarm/backstage-plugin-gs@0.55.0
  - @giantswarm/backstage-plugin-kubernetes-react@0.12.0
  - @giantswarm/backstage-plugin-flux@0.7.2
  - @giantswarm/backstage-plugin-flux-react@0.11.1

## 0.30.1

### Patch Changes

- Updated dependencies [24c279b]
- Updated dependencies [bb1a3a4]
- Updated dependencies [d3fd8a5]
  - @giantswarm/backstage-plugin-ai-chat@0.7.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.2.0
  - @giantswarm/backstage-plugin-flux-react@0.11.0
  - @giantswarm/backstage-plugin-gs@0.54.0
  - @giantswarm/backstage-plugin-flux@0.7.1

## 0.30.0

### Minor Changes

- f09f501: Migrate flux plugin to New Frontend System
- f09f501: Convert app shell to New Frontend System hybrid mode

### Patch Changes

- f09f501: Migrate ai-chat plugin to New Frontend System
- Updated dependencies [f09f501]
- Updated dependencies [f09f501]
  - @giantswarm/backstage-plugin-flux@0.7.0
  - @giantswarm/backstage-plugin-ai-chat@0.6.0
  - @giantswarm/backstage-plugin-gs@0.53.5

## 0.29.0

### Minor Changes

- 7c1ad33: Replace TelemetryProvider with standard Backstage AnalyticsApi implementation for TelemetryDeck

### Patch Changes

- 7c1ad33: Add missing pages to telemetry tracking (Home, Catalog graph, Deployment details, Flux, AI Chat)
- 23e9f63: Extract error reporter API into dedicated package

  **New package: `@giantswarm/backstage-plugin-error-reporter-react`**
  - Provides `ErrorReporterApi` interface and `errorReporterApiRef` for reporting errors to external services
  - Can be used by any plugin that needs to report errors

  **Breaking change in `@giantswarm/backstage-plugin-kubernetes-react`**
  - Removed `errorReporterApiRef` export (now in `@giantswarm/backstage-plugin-error-reporter-react`)
  - Error reporter is now optional: if not registered, only console logging occurs
  - API version issues are now always logged to console in addition to error reporter

  **Changes in `app`**
  - Removed `ErrorReporterProvider` React context wrapper
  - Error reporter is now registered as a standard Backstage API via `createApiFactory`
  - Simplified implementation by merging `SentryErrorNotifier` into `SentryErrorReporter`

- c77afe4: Report "Unknown page" telemetry events as warnings via errorReporterApi so they surface in Sentry
- Updated dependencies [23e9f63]
- Updated dependencies [8e3e4a4]
- Updated dependencies [4166fda]
- Updated dependencies [8e3e4a4]
  - @giantswarm/backstage-plugin-error-reporter-react@0.2.0
  - @giantswarm/backstage-plugin-kubernetes-react@0.11.0
  - @giantswarm/backstage-plugin-gs@0.53.3
  - @giantswarm/backstage-plugin-flux@0.6.8

## 0.28.1

### Patch Changes

- Updated dependencies [b4b5fc2]
- Updated dependencies [3e3dd4c]
  - @giantswarm/backstage-plugin-kubernetes-react@0.10.0
  - @giantswarm/backstage-plugin-flux@0.6.7
  - @giantswarm/backstage-plugin-gs@0.53.1

## 0.28.0

### Minor Changes

- 7cc2c17: Show icon for entities if giantswarm.io/icon-url annotation is given

### Patch Changes

- Updated dependencies [7cc2c17]
  - @giantswarm/backstage-plugin-gs@0.53.0

## 0.27.0

### Minor Changes

- 2efe3a2: Update Backstage from 1.43.3 to 1.47.3. This update includes new features and improvements from Backstage releases 1.44 through 1.47, including Node.js 22/24 support, Jest 30 compatibility, and various plugin updates.
- 470fceb: Add ability to render APIs of type CRD

## 0.26.3

### Patch Changes

- Updated dependencies [a68a2b2]
- Updated dependencies [d070c3a]
- Updated dependencies [d4b1b9a]
- Updated dependencies [a68a2b2]
  - @giantswarm/backstage-plugin-ai-chat@0.5.0
  - @giantswarm/backstage-plugin-gs@0.52.0

## 0.26.2

### Patch Changes

- Updated dependencies [edee516]
- Updated dependencies [edee516]
- Updated dependencies [edee516]
- Updated dependencies [edee516]
- Updated dependencies [edee516]
- Updated dependencies [edee516]
  - @giantswarm/backstage-plugin-kubernetes-react@0.9.0
  - @giantswarm/backstage-plugin-gs@0.51.5
  - @giantswarm/backstage-plugin-flux@0.6.6

## 0.26.1

### Patch Changes

- Updated dependencies [9fb2244]
- Updated dependencies [31207f3]
- Updated dependencies [ccaf194]
- Updated dependencies [5475c38]
- Updated dependencies [13198eb]
  - @giantswarm/backstage-plugin-gs@0.51.4
  - @giantswarm/backstage-plugin-ai-chat@0.4.0

## 0.26.0

### Minor Changes

- 0384d69: Update ai-sdk packages to v6

### Patch Changes

- Updated dependencies [0384d69]
- Updated dependencies [98f9ffb]
- Updated dependencies [98f9ffb]
- Updated dependencies [009baf6]
  - @giantswarm/backstage-plugin-ai-chat@0.3.0
  - @giantswarm/backstage-plugin-gs@0.51.3
  - @giantswarm/backstage-plugin-flux@0.6.5

## 0.25.1

### Patch Changes

- c9d05b5: Fix react-router version mismatch that caused "useRoutes() may be used only in the context of a Router component" error on Entity pages

## 0.25.0

### Minor Changes

- 1a75706: Add AI Chat plugin.

### Patch Changes

- Updated dependencies [1a75706]
  - @giantswarm/backstage-plugin-ai-chat@0.2.0

## 0.24.0

### Minor Changes

- 4fd2838: Add Helm chart readme overview.

### Patch Changes

- Updated dependencies [4fd2838]
  - @giantswarm/backstage-plugin-gs@0.51.0

## 0.23.0

### Minor Changes

- f665c62: Add Helm chart versions history.

### Patch Changes

- Updated dependencies [f665c62]
- Updated dependencies [f665c62]
  - @giantswarm/backstage-plugin-gs@0.50.0

## 0.22.7

### Patch Changes

- 590fcac: Fix syntax highlighting in the YamlEditor component.
- Updated dependencies [2dfca83]
  - @giantswarm/backstage-plugin-gs@0.49.1

## 0.22.6

### Patch Changes

- b2d62f8: Allow to install only deployable applications.
- Updated dependencies [8812d57]
- Updated dependencies [39eb4f8]
  - @giantswarm/backstage-plugin-gs@0.49.0

## 0.22.5

### Patch Changes

- Updated dependencies [5e8c7e3]
  - @giantswarm/backstage-plugin-gs@0.48.0

## 0.22.4

### Patch Changes

- Updated dependencies [7f837a5]
- Updated dependencies [7f837a5]
- Updated dependencies [7f837a5]
- Updated dependencies [7f837a5]
- Updated dependencies [7f837a5]
- Updated dependencies [7f837a5]
  - @giantswarm/backstage-plugin-gs@0.47.0
  - @giantswarm/backstage-plugin-flux@0.6.3

## 0.22.3

### Patch Changes

- Updated dependencies [a478023]
- Updated dependencies [a478023]
  - @giantswarm/backstage-plugin-gs@0.46.0

## 0.22.2

### Patch Changes

- Updated dependencies [d6b1c2d]
- Updated dependencies [d6b1c2d]
  - @giantswarm/backstage-plugin-gs@0.45.0
  - @giantswarm/backstage-plugin-flux@0.6.2

## 0.22.1

### Patch Changes

- Updated dependencies [644308d]
  - @giantswarm/backstage-plugin-gs@0.44.0
  - @giantswarm/backstage-plugin-flux@0.6.1

## 0.22.0

### Minor Changes

- 1f347ff: Changed Flux UI default view to resources overview.

### Patch Changes

- Updated dependencies [1f347ff]
- Updated dependencies [1f347ff]
  - @giantswarm/backstage-plugin-flux@0.6.0
  - @giantswarm/backstage-plugin-gs@0.43.0

## 0.21.0

### Minor Changes

- 3b06846: Update Backstage to v1.43.

### Patch Changes

- @giantswarm/backstage-plugin-flux@0.5.2
- @giantswarm/backstage-plugin-gs@0.42.3

## 0.20.1

### Patch Changes

- 212cfcb: Code clean-up and refactoring.
- 212cfcb: Switched from standard QueryClientProvider to PersistQueryClientProvider.
- 1cf23cb: Removal of the Quay plugin
- Updated dependencies [212cfcb]
- Updated dependencies [212cfcb]
  - @giantswarm/backstage-plugin-flux@0.5.1
  - @giantswarm/backstage-plugin-gs@0.42.2

## 0.20.0

### Minor Changes

- f206288: Added Flux status card.

### Patch Changes

- Updated dependencies [f206288]
  - @giantswarm/backstage-plugin-flux@0.5.0
  - @giantswarm/backstage-plugin-gs@0.42.0

## 0.19.1

### Patch Changes

- Updated dependencies [9e6fe22]
  - @giantswarm/backstage-plugin-flux@0.4.0
  - @giantswarm/backstage-plugin-gs@0.41.0

## 0.19.0

### Minor Changes

- 043fa87: Use filters layout for Flux overview UI.

### Patch Changes

- Updated dependencies [043fa87]
  - @giantswarm/backstage-plugin-flux@0.3.0
  - @giantswarm/backstage-plugin-gs@0.40.0

## 0.18.0

### Minor Changes

- 8685deb: Added Flux overview UI.

### Patch Changes

- Updated dependencies [cbdf4f6]
- Updated dependencies [8685deb]
  - @giantswarm/backstage-plugin-gs@0.39.0
  - @giantswarm/backstage-plugin-flux@0.2.0

## 0.17.1

### Patch Changes

- 55b7f9b: Fixed catalog routing issue.
- Updated dependencies [b2171b9]
  - @giantswarm/backstage-plugin-gs@0.38.1

## 0.17.0

### Minor Changes

- 2294710: Updated Backstage to v1.40.1.

### Patch Changes

- dc8295d: Fixed catalog routing.
- Updated dependencies [b4f69e9]
- Updated dependencies [2294710]
  - @giantswarm/backstage-plugin-gs@0.38.0

## 0.16.5

### Patch Changes

- Updated dependencies [46ae127]
- Updated dependencies [7307756]
  - @giantswarm/backstage-plugin-gs@0.37.0

## 0.16.4

### Patch Changes

- Updated dependencies [7eb690b]
  - @giantswarm/backstage-plugin-gs@0.36.0

## 0.16.3

### Patch Changes

- Updated dependencies [bb84af1]
  - @giantswarm/backstage-plugin-gs@0.35.0

## 0.16.2

### Patch Changes

- Updated dependencies [8378d2a]
- Updated dependencies [8378d2a]
  - @giantswarm/backstage-plugin-gs@0.34.0

## 0.16.1

### Patch Changes

- Updated dependencies [5ac83b5]
- Updated dependencies [32f30df]
  - @giantswarm/backstage-plugin-gs@0.33.0

## 0.16.0

### Minor Changes

- e9b3d0f: Use one GS context for the application.

### Patch Changes

- Updated dependencies [e9b3d0f]
- Updated dependencies [e9b3d0f]
  - @giantswarm/backstage-plugin-gs@0.32.0

## 0.15.1

### Patch Changes

- Updated dependencies [d37eb78]
  - @giantswarm/backstage-plugin-gs@0.31.0

## 0.15.0

### Minor Changes

- 4c21763: Added a custom scaffolder client to interact with headless backend instances.
- 4c21763: Added a custom discovery API to interact with headless backend instances.

### Patch Changes

- Updated dependencies [4c21763]
- Updated dependencies [4c21763]
  - @giantswarm/backstage-plugin-gs@0.30.0

## 0.14.1

### Patch Changes

- Updated dependencies [df8b489]
  - @giantswarm/backstage-plugin-gs@0.29.0

## 0.14.0

### Minor Changes

- c3eb724: Delegated unimplemented custom Kubernetes client methods to the standard Kubernetes backend client.

### Patch Changes

- Updated dependencies [c3eb724]
  - @giantswarm/backstage-plugin-gs@0.28.0

## 0.13.0

### Minor Changes

- 09bae90: Updated Backstage packages to v1.38.1.
- d121c2e: Updated dependencies.

### Patch Changes

- Updated dependencies [09bae90]
- Updated dependencies [d121c2e]
  - @giantswarm/backstage-plugin-gs@0.27.0

## 0.12.4

### Patch Changes

- Updated dependencies [0126c0d]
  - @giantswarm/backstage-plugin-gs@0.26.0

## 0.12.3

### Patch Changes

- Updated dependencies [763e8fb]
  - @giantswarm/backstage-plugin-gs@0.25.0

## 0.12.2

### Patch Changes

- Updated dependencies [8ff7d5d]
  - @giantswarm/backstage-plugin-gs@0.24.0

## 0.12.1

### Patch Changes

- 58db05e: Fixed how deployments entity content is displayed.
- Updated dependencies [8f11eb3]
- Updated dependencies [93f0340]
  - @giantswarm/backstage-plugin-gs@0.23.0

## 0.12.0

### Minor Changes

- f5731e5: Improved resource entity page layout

### Patch Changes

- Updated dependencies [3c16f4d]
  - @giantswarm/backstage-plugin-gs@0.22.1

## 0.11.3

### Patch Changes

- Updated dependencies [492699f]
- Updated dependencies [492699f]
- Updated dependencies [492699f]
  - @giantswarm/backstage-plugin-gs@0.22.0

## 0.11.2

### Patch Changes

- Updated dependencies [1731002]
- Updated dependencies [2e4b66f]
- Updated dependencies [c43b45a]
- Updated dependencies [e8062d0]
  - @giantswarm/backstage-plugin-gs@0.21.0

## 0.11.1

### Patch Changes

- Updated dependencies [8e45f1b]
- Updated dependencies [d95c4ea]
- Updated dependencies [6c9ae8d]
- Updated dependencies [0423b34]
- Updated dependencies [d95c4ea]
  - @giantswarm/backstage-plugin-gs@0.20.0

## 0.11.0

### Minor Changes

- 1aad32a: Handle cluster creation state.
- 1aad32a: Added custom scaffolder action to apply manifest to a cluster.
- 1aad32a: Added InstallationPicker, OrganizationPicker, ReleasePicker scaffolder fields.

### Patch Changes

- Updated dependencies [1aad32a]
- Updated dependencies [1aad32a]
- Updated dependencies [1aad32a]
  - @giantswarm/backstage-plugin-gs@0.19.0

## 0.10.0

### Minor Changes

- f42edd2: Updated Backstage to v1.37.0.

### Patch Changes

- Updated dependencies [f42edd2]
  - @giantswarm/backstage-plugin-gs@0.18.0

## 0.9.3

### Patch Changes

- bfc0a5f: Pinned dependency versions to fix error "useEntityList must be used within EntityListProvider"
- Updated dependencies [bfc0a5f]
  - @giantswarm/backstage-plugin-gs@0.17.3

## 0.9.2

### Patch Changes

- Updated dependencies [2e9eb19]
- Updated dependencies [2e9eb19]
- Updated dependencies [2e9eb19]
  - @giantswarm/backstage-plugin-gs@0.17.0

## 0.9.1

### Patch Changes

- Updated dependencies [733fcf7]
  - @giantswarm/backstage-plugin-gs@0.16.0

## 0.9.0

### Minor Changes

- d431e37: On installations details, show custom CA info and non-standard access docs

### Patch Changes

- Updated dependencies [d431e37]
- Updated dependencies [6ed2cbb]
  - @giantswarm/backstage-plugin-gs@0.15.0

## 0.8.0

### Minor Changes

- 9e6f3c1: Backstage was updated to v1.36.1.

### Patch Changes

- f99862c: Refactored how GS Kubernetes API is used.
- c5d9972: Enable default auth policy.
- e06b6cd: Update dependencies.
- Updated dependencies [f99862c]
- Updated dependencies [9e6f3c1]
- Updated dependencies [c5d9972]
- Updated dependencies [e06b6cd]
- Updated dependencies [f99862c]
  - @giantswarm/backstage-plugin-gs@0.14.0

## 0.7.1

### Patch Changes

- Updated dependencies [d5e7820]
  - @giantswarm/backstage-plugin-gs@0.13.0

## 0.7.0

### Minor Changes

- 60cf504: Added deployments page.

### Patch Changes

- Updated dependencies [60cf504]
- Updated dependencies [60cf504]
- Updated dependencies [60cf504]
- Updated dependencies [60cf504]
- Updated dependencies [c9d0eb6]
- Updated dependencies [60cf504]
- Updated dependencies [60cf504]
  - @giantswarm/backstage-plugin-gs@0.12.0

## 0.6.3

### Patch Changes

- Updated dependencies [b5f0dcb]
- Updated dependencies [46fdee2]
- Updated dependencies [055dcb4]
  - @giantswarm/backstage-plugin-gs@0.11.0

## 0.6.2

### Patch Changes

- Updated dependencies [219004e]
- Updated dependencies [20eab6a]
- Updated dependencies [20eab6a]
  - @giantswarm/backstage-plugin-gs@0.10.0

## 0.6.1

### Patch Changes

- Updated dependencies [0bfc102]
- Updated dependencies [9c0d7ac]
  - @giantswarm/backstage-plugin-gs@0.9.0

## 0.6.0

### Minor Changes

- d9b40c8: Add configurable home page.

### Patch Changes

- Updated dependencies [3306938]
- Updated dependencies [d9b40c8]
  - @giantswarm/backstage-plugin-gs@0.8.0

## 0.5.0

### Minor Changes

- ca553ba: Update Backstage packages to v1.34.2

### Patch Changes

- Updated dependencies [ca553ba]
- Updated dependencies [5b4002d]
- Updated dependencies [85e6de9]
  - @giantswarm/backstage-plugin-gs@0.7.0

## 0.4.1

### Patch Changes

- 5939854: Fix telemetry user reference for guest users.

## 0.4.0

### Minor Changes

- 3d05628: Use Dex authentication provider for user sign-in.

### Patch Changes

- Updated dependencies [3d05628]
  - @giantswarm/backstage-plugin-gs@0.6.0

## 0.3.0

### Minor Changes

- 3cd9851: Update dependencies.
- cebd404: Update Backstage to v1.33.5.

### Patch Changes

- Updated dependencies [3cd9851]
- Updated dependencies [cebd404]
  - @giantswarm/backstage-plugin-gs@0.5.0

## 0.2.0

### Minor Changes

- f508faf: Update Backstage packages to v1.32.5.
- 06092e9: Add custom Kubernetes and KubernetesAuthProviders APIs to communicate with Kubernetes clusters from client side.
- 06092e9: Add custom OAuth2 implementation for client side OIDC auth providers.

### Patch Changes

- Updated dependencies [f508faf]
- Updated dependencies [06092e9]
- Updated dependencies [06092e9]
  - @giantswarm/backstage-plugin-gs@0.4.0

## 0.1.2

### Patch Changes

- 06c9efc: Fix how GS users are distinguished from customer users.
- Updated dependencies [06c9efc]
  - @giantswarm/backstage-plugin-gs@0.3.1

## 0.1.1

### Patch Changes

- Updated dependencies [e35602f]
- Updated dependencies [291a42f]
- Updated dependencies [291a42f]
  - @giantswarm/backstage-plugin-gs@0.3.0

## 0.1.0

### Minor Changes

- 5c59bf1: Add usage tracking with TelemetryDeck.
- b2b5cce: Update Backstage packages to v1.31.3
- 9aaa464: GS plugins were renamed in preparation to publish them.

### Patch Changes

- Updated dependencies [b2b5cce]
- Updated dependencies [9aaa464]
  - @giantswarm/backstage-plugin-gs@0.2.0
