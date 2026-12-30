# @giantswarm/backstage-plugin-gs

## 0.73.0

### Minor Changes

- 7b2a341: On a public agent the person may not change, the read-only alert (and the edit page) names the organization that shares it, whose admins change it, instead of the platform team. Usage's Organization select still offers the namespace of a removed organization, so its spend stays reachable, but lists it after the current ones with "Removed: this namespace no longer exists" under it: the cluster no longer has the namespace, as kube-state-metrics reports it, and nothing else names it as current. `KubeNamespaceCreated` joins the metrics registry. In fixture mode, `meadow` has the usage of a removed organization's namespace.
- 4536f3d: The HTTPRoutes table on a cluster's Gateways tab shows the backends of each route, with the namespace when it differs from the route's and the weights of an uneven traffic split, and the search finds routes by backend name. The data comes from the `gatewayapi_httproute_rule_backend_info` metric of the Gateway API bundle, which exports the first three backends of each rule. On clusters with an older bundle the column says the backends are not available. gs-common adds the `GatewayApiHttprouteRuleBackendInfo` metric. The HTTPRoutes table keeps its headers and condition labels whole and cuts long hostnames and backends with an ellipsis, the full name on hover; narrower, the parent moves into the route's description, and at phone width or beside the side rail on a tablet the routes stack, each with its failing condition first.
- 6624da6: `useClusterPageTarget` and `ClusterPageTarget` move from gs to gs-react, with `ClusterPageTargetProvider`, which gs's cluster providers render on the classic cluster page and the Platform section's. `useClusterPageTarget` throws outside a cluster page. BREAKING (`@giantswarm/backstage-plugin-gs`): gs no longer exports `useClusterPageTarget` and `ClusterPageTarget`. cluster-manager reads the cluster from gs-react and no longer depends on gs.
- b6f1f17: Add `SharedInstallationScope`. Only below it does `useInstallationScope` read the environment chosen in an Environment selector. There is one choice for Customize (the default, stored as `muster-installation`) and one for Usage (`id="usage"`, stored as `usage-installation`), and neither reads the other. Elsewhere `useInstallationScope` reads every environment, so pages without a selector, such as Bot PRs, no longer follow a choice made on Customize.
- 694e2ae: Fixture mode for the muster and agent-platform plugins, outside production builds only. `muster.fixtures` serves one signed-in installation from memory, its tool calls answered by the fixture MCP servers that plugins attach to `api:muster/muster` (`fixtureMcpServersDataRef`); a tool no fixture handles fails with an error. `agentPlatform.fixtures` serves kagent and model-manager from memory. With `gs.fixtures` the app serves a Kubernetes API without a cluster for the installations, and their cluster access reads as healthy; `gs.authProvider` is optional in the config schema, as the code already treated it. `yarn fixtures start` runs the portal in fixture mode on free ports of its own. `gs-common` exports `FIXTURE_INSTALLATION` and `FIXTURE_MCP_SERVERS`, which every fixture reads.
- baa68c7: The sidebar's cluster access status comes from one backend call per page, `GET /api/gs/installations/access`, instead of a cluster token exchange and a `/version` request from the browser for every broker-covered installation. The call answers at once: an installation the backend has not checked yet is `connecting`, and the sidebar asks again every 2 seconds until none is. The browser still probes the installations the backend cannot read as the person, and probes all of them if the call fails or when `gs.clusterAccess.readOnServer` is false. `SharedCallCache` gains `peek`, which answers from the cache without waiting and starts the load in the background.
- 057b19d: The installation and session APIs move from gs to gs-react: the installations and their config store, the installation scope and `SharedInstallationScope`, the installation inventory and the home installation, the muted installations and the cluster access status (API refs, types and hooks), `gsAuthApiRef`, `gsFallbackSignInAuthApiRef`, `gsAuthProvidersApiRef` with their types and `useMainSessionEnd`, `mimirApiRef` with the Mimir response types and the query hooks `useMimirQuery`, `useMimirRangeQuery` and `useMimirAvailable`, `sanitizePromQLValue`, and the components `InventoryFailureGate`, `InstallationInventoryGate` and `InstallationScopeSelect`. gs keeps registering the API implementations. BREAKING (`@giantswarm/backstage-plugin-gs`): these symbols are no longer exported from gs, and neither are the Agentgateway metric constants and `KubeNamespaceCreated`, which come from gs-common. muster, bot-prs and review-queue no longer depend on gs.
- c820339: `gs.installations.<name>.agentPlatform` configures per-installation routing through `muster.enabled`, `kagent.enabled`, and the shared `agentgateway.origin`. The existing kagent allowlist and explicit endpoint overrides retain precedence. A tunnel changes the backend connection address while the browser keeps the public muster address.

  Manager availability waits for the configured muster inventory before listing servers.

- b0fc821: `gs.installations.<name>.mimir` points an installation's metrics at another Mimir (`url`, `tenant`) and limits every query of the installation to its `matchers`, for a platform on a workload cluster whose series land in its management cluster's Mimir. `MimirService` adds the matchers to every vector and matrix selector of the PromQL and refuses a query it cannot limit: one about another cluster shows as no data, one that doesn't parse as an error. An invalid `mimir` block is logged once at startup and makes only that installation's metrics unavailable. Installations without `mimir` are queried as before. gs-common exports the rewriter, `enforceMatchers`.
- dfa9f3a: Set `gs.github.muster.app` instead of `gs.github.muster.server` to sign in to GitHub and sign out through a muster provider App.
- 416b463: Where `gs.features.platformSection.enabled` is set and the installation has Mimir, a Platform cluster's page has a Gateways tab (`/platform/clusters/<installation>/<namespace>/<name>/gateways`), after Node pools: a table of the cluster's Gateway API Gateways with one status each, one selected (`?gateway=<namespace>/<name>`, the first by default) with its listeners, HTTP routes and Envoy Gateway policies below, the routes and policies no Gateway takes in a section of their own, and a finder that finds a Gateway by a hostname, route, backend or policy on it. Without Mimir there is no such tab, and its address opens Overview. Fixture mode serves three Gateways per ready workload cluster, one of them not programmed, and a route on two Gateways.
- 8949a13: Where `gs.features.platformSection.enabled` is set, a Platform cluster's page has a Node pools tab (`/platform/clusters/<installation>/<namespace>/<name>/node-pools`) with the number of pools on it: a row per AWS machine pool, Karpenter pool or Azure machine pool, with nodes ready, machines, zones, scaling and age. Selecting a pool (`?name=<pool>`, as on the classic page) shows its nodes with their CPU and memory requests and pods, for a machine pool, and its technical details, read as the classic cluster page reads them. The facts column is on Overview only. The Karpenter details' running summary draws CPU in blue and memory in violet on a visible track, an excluded requirement's dashed chip has a stronger border, and a taint wraps only after a `/`, `=` or `:`; these show on the classic page too. On the classic cluster page, the Karpenter node template gives the root volume in GiB, and the nodes table its CPU and memory as the rest of the portal does ("9.1 GiB", not "9.1 Gi"). kubernetes-react's `MachineDeployment` has `getAutoscalerRange()`. Fixture mode serves Karpenter and Azure node pools, every pool's nodes and their Mimir series, and narrows Kubernetes lists by their label selector.
- d29861d: Where `gs.features.platformSection.enabled` is set, each row of the Platform section's clusters list opens the cluster's page at `/platform/clusters/<installation>/<namespace>/<name>`: its state, facts and tool links, and an Overview tab with its release and Kubernetes version, friendly labels and annotations, GitOps source, login command and technical details. The gs plugin exports `PlatformClusterRoute`, `PlatformLinksProvider` and the `PlatformLinks` type; the classic cluster page's readers take an address (`useCluster`, `ClusterProvider`), unchanged in what they read. The fixture clusters have an App each and, for the GitOps-managed ones, a Flux Kustomization and GitRepository. Coming back from a cluster's page, the list is as it was left, without reading the clusters again. The Flux resources table keeps its Source Cluster, Target Cluster and Status Details headers on one line. kubernetes-react's `ControlPlane` has `getReplicas()`.
- cac2070: Where `gs.features.platformSection.enabled` is set, a Platform management cluster's page has an RBAC tab (`/platform/clusters/<installation>/<namespace>/<name>/rbac`), after Node pools: the classic cluster page's RBAC tab in the shell's style, a table of the users, groups and service accounts the cluster's RoleBindings and ClusterRoleBindings grant roles, with their kind, roles and access scope, a switch that shows the system subjects, a search over the subjects and their bindings' names, and each row opening to its bindings. A workload cluster has no such tab, and its address opens Overview. Fixture mode serves RBAC bindings for each management cluster.
- 7577ea2: Where `gs.features.platformSection.enabled` is set, a Platform cluster's page has an SSH access tab (`/platform/clusters/<installation>/<namespace>/<name>/ssh-access`) for Giant Swarm staff, after Node pools: the classic cluster page's SSH access tab in the shell's style, with the Teleport commands for the control plane nodes, the worker nodes and a specific node, each with a copy button, and a link to the cluster's nodes in Teleport. A person known not to be staff has no such tab, and its address opens Overview. A person whose installation token has no `groups` claim counts as not staff instead of breaking the cluster page. In fixture mode the guest is Giant Swarm staff.
- 9d415e8: A cluster `create_cluster` made can be deleted from its page in the Platform section, through Delete cluster… at the end of the page's ⋮ menu, set apart from its other items (disabled there with the reason where it cannot be). `MoreActionsMenu` items take `separatorBefore`. The Delete dialog no longer asks how: a cluster Flux applies from git is removed by a pull request, any other deleted directly, as cluster-manager's `list_clusters` reads it (`commitTarget`), and one line says which; where cluster-manager cannot read where the cluster comes from, it deletes directly and shows why. cluster-manager's notes show in the dialog's body. What goes reads as one sentence, then a list per kind, split into what is deleted directly and what goes with the uninstall, and the dry run in full under a closed Technical details. After a direct delete the dialog stays through the uninstall and Finish removal, also once the page no longer finds the cluster, with cluster-manager's notes on what it leaves, and the page goes to the clusters list once the removal is complete or the dialog is closed. After a pull request, the dialog says what happens after the merge, with cluster-manager's steps under Technical details.
- c65ee7b: Add the Platform section's Environments: `PlatformEnvironmentsPanel` lists every installation of `gs.installations` with its provider, region, Kubernetes version and whether the Agent Platform is available there, and `PlatformEnvironmentRoute` shows one environment with its base domain, Grafana link and a link to its clusters. `PlatformLinks` gains `environments` and `environment`, the clusters list takes `?environment=<installation>`, and `useManagementClusterVersions` can skip the release (`withRelease: false`). `EntryCard` moves from the agent-platform plugin to ui-react.
- 3627dfd: The Agent Platform shell has a Platform section at `/platform`, off unless `gs.features.platformSection.enabled` is set: a rail item and a page whose Clusters tab lists every cluster the person can read, with search, Environment, Organization, Status and Release filters, a column picker and sortable headers. The gs plugin exports `PlatformClustersPanel`, `PlatformClustersProvider` and `usePlatformClustersCount`, and its fixtures serve Cluster API clusters (`gsKubernetesObjectsOf`); ui-react exports `ColumnPicker` and `UnreachableInstallationsAlert`, which moved there from agent-platform unchanged but for an `actions` slot; kubernetes-react's `useClustersInfo` returns `error` and `retry`; the fixture data set has clusters.
- 7e12f91: `/profile`'s Environments section lists every environment as a toggle chip with its access health, with All on, All off and Undo, and Sign in again while a session has expired, sharing its state with the classic sidebar's Cluster access widget. gs exports `useClusterAccessStatus`, `useMutedInstallations`, `useSignInAgain` and the shared access state labels and tones (`CLUSTER_ACCESS_STATE_LABELS` and its neighbours), and `MutedInstallationsApi` gains `setMutedMany`; ui-react's `StatusDot` takes `ring`.
- 3099a22: The cluster page no longer links to the old web UI (happa): the default links of its tools card are now the Grafana cluster overview dashboard alone. An instance that lists its own links in `gs.clusterDetails.resources` keeps them.
- 129b0af: In the Agent Platform shell's Software section, each app of the Apps list opens a page of its own: `/software/apps/<inst>/<kind>/<ns>/<name>` for an App or a HelmRelease, `/software/apps/<inst>/<kind>/<cluster>/<ns>/<name>` for a workload only Mimir reports. Its Overview shows the app's status and conditions, replicas and container diagnostics, version and source with auto-upgrade, CPU and memory against requests, friendly labels, GitOps delivery and technical details, with the environment, cluster, namespace, kind and component beside them; the header has Inspect with AI (Troubleshoot with AI where it fails), which opens the agent side panel, and View manifest. The gs plugin exports `SoftwareAppRoute`, `SoftwareLinksProvider` and the app address types, and the Platform cluster page's GitOps panel is shared as `PlatformGitOpsPanel`. The fixture apps add pod series, a HelmRelease applied by Flux, and one whose OCIRepository is gone (`fixtureAppPath` gives an app's page). ui-react adds `UsageMeter` (used against requested and the limit, a `meter`) and `CopyableErrorAlert` (error text to paste: a part of a page that could not be read, or a failure a resource reports, with Copy error); the app page uses both, and the Platform cluster page's GitOps panel shows its source error the same way. gs-react exports `mimirPollingOptions`.
- b0f7be8: A Software app's page has a Routes tab where its environment has Mimir: the hostnames of the HTTPRoutes in the namespace it runs in, each a link that opens in a new tab, with its certificate's state and expiry. A certificate that expired or expires within two weeks is also a warning above the table.
- 7bd3a8c: A catalog entity tagged `helmchart` has a Deployments tab on its page in the Software section: where its charts run, as rows of the Apps list, each opening its app's page. Fixture mode gains the `kubernetes-error` and `kubernetes-partial` scenarios, and the fixture catalog has entities with charts.
- db30c57: Add a catalog entity's page to the Software section, `/software/catalog/<kind>/<namespace>/<name>`, for every kind: a header with Inspect with AI (Troubleshoot with AI where the catalog reports errors), Use template on a template, and a ⋮ menu; an Overview with a panel per relation and a facts column; and the Dependencies, Definition and Graph tabs. The Catalog list's rows open it, and its Owner cells open the owner's page. The fixture catalog now has relations, links and annotations, and counts ownership per owner.
- 8a0680a: The Agent Platform shell has a Software section at `/software`, off unless `gs.features.softwareSection.enabled` is set: a rail item below Platform and a page whose Apps tab lists the workloads the classic Deployments list shows, from the same sources, with search, the classic list's filters as dropdowns, a column picker and sortable headers, 50 apps a page. ui-react's `ShellPage` takes `width="full"` for a data-heavy list (no maximum, the gutters kept), which the Apps list uses, and ui-react exports `Pager` (first, previous, next and last page, the range and the page shown), `usePageParam`, which keeps the page in `?page=`, and the helpers `pageOf`, `clampPage`, `pageCountOf` and `LIST_PAGE_SIZE`. The gs plugin exports `SoftwareAppsPanel`, `SoftwareAppsProvider` and `useSoftwareAppsCount`; its `DeploymentsDataProvider` takes the installations to read as a prop and reports the installations whose Apps or HelmReleases it could not read (`unlistedInstallations`) and those whose OCIRepositories it could not read (`incompleteInstallations`), and the classic Deployments page is unchanged. The fixture data set has apps from each source (`buildApps`), which gs's fixtures serve as App, HelmRelease, HelmRepository and OCIRepository objects and Mimir workload series.
- 7d5a160: The Software section has a Catalog tab at `/software/catalog`, after Apps and behind the same `gs.features.softwareSection.enabled`: the software catalog the classic `/catalog` shows, filtered, searched, sorted and paged by the catalog backend, 50 entities a page. It opens on Components. It has search, the classic page's filters as dropdowns (Kind, Type, Owner, Lifecycle, Tags, Namespace), a column picker and sortable headers. Its view is kept in the address. The gs plugin exports `SoftwareCatalogPanel`. ui-react exports `ListToolbar`, the search, filter bar and column picker of a full-width list, which the Apps list now uses too, and `LIST_SEARCH_MAX_WIDTH`. A filter option's `count` is optional. `TagList` takes `oneLine`, which shows as many tags as fit the width and then "+N", for a table cell that keeps its row height, and its "+N" names the hidden tags in its tooltip. With `gs.fixtures`, the catalog's `CatalogApi` serves the fixture data set's software catalog (`buildCatalogEntities` in gs-common, `catalogFixtureApi` in gs's fixtures).
- c837c1f: Create clusters in the Platform section: **Create cluster** on `/platform/clusters` opens `/platform/clusters/new`, a wizard of Details and Review built like New agent. It offers the classic dialog's form, with the installation picker labelled Environment, and reviews both modes' dry runs with the manifests folded under Technical details. A Deploy lands on the new cluster's page. `PlatformClustersPanel` takes a `createAction` for the page's header.

### Patch Changes

- 28ffdfe: Customize › Network policies › Blocked outgoing connections lists the destinations the egress gateway refused to agents in the last 24 hours, 7 or 30 days, with attempts, agents, sessions, last seen and whether an egress setting can allow each; a destination's page lists the agents with what allows it and the sessions. Network policies points to it when something was refused in the last 30 days. gs-react adds `useMimirRangeQueryFn`; gs-common registers the refusal counter and its fixture series, which gs's fixture Mimir serves. agent-platform-backend adds `GET /kagent/session-agents`: each session's id and agent, everyone's included, where kagent grants the person `SessionAllCreators`, so the destination page names the agent of someone else's session.
- cc7cfb8: The browser cluster access probe skips its five-minute ticks while the tab is hidden and probes once when it is shown again, so a background tab no longer refreshes the session and mints cluster tokens every five minutes.
- 319fce3: Stop the cluster access probe from retrying an expired session. A probe whose token could not be had is no longer retried, so it keeps the session-expired state instead of turning it into a degraded one. While the main session is gone, a refresh tick asks it once instead of every installation refreshing it again, and probing resumes as soon as the person signs in.
- 4536f3d: The Gateways and Envoy Gateway policies tables on a cluster's Gateways tab fit their width like the HTTPRoutes table: every header and status label (True, Not reported) stays whole, a listener's route count is never cut or wrapped, and listener and ancestor names wrap where the column is too narrow rather than being cut. The listeners and the status get the larger share of the width, so a listener stays on one line at 1280px. Narrower, a policy's kind moves into its description, and where the columns no longer fit both become lists of stacked rows that name the condition shown and list every condition, listener and ancestor. In the condition columns, a failing condition's reason wraps between its words, not inside one.
- dfc4bdf: The cluster-token route coalesces exchanges per person, installation and subject token. Failed broker responses are cached for `gs.clusterTokenBroker.failedExchangeTtl` (default 30 seconds, `0s` disables it); transport failures and the new `broker_timeout` reason are not cached. Broker requests have a 10-second deadline, form-encoded client credentials, redirect rejection and validated token responses. `invalid_grant`, `invalid_token`, muster's `invalid_request` (RFC 8693 §2.2.2) and Dex's `access_denied` count as a rejected subject token (`subject_invalid`); Dex's `invalid_request` (a malformed request) and a bare 401 map to `exchange_failed`, and a 429 to `broker_unavailable`. Cached cluster tokens are keyed by the subject token's hash too, so a token minted for one session is never handed to another. The frontend knows `broker_client_invalid`. A rejected subject token, muster reachability refusals and failed refreshes log at `info`; broker faults (client authentication refused, 503, an exchange the broker rejects, an invalid token response, a timeout, an unreachable broker) stay at `warn`. No log carries broker response bodies or identity values. `gs-node` exports the in-memory `SharedCallCache` used by token exchanges and muster usage reads.
- d29861d: CPU counts read "CPU" instead of "vCPU" or "vCPUs": the clusters' worker capacity, machine type tooltips, the Karpenter node pool requirement label, and the GPU node pool sizes. The reasons cluster-manager gives keep its own wording.
- 7afecae: The consent dialog and the chat's URL prompt name an address on an installation's credential-api origin, `gs.installations.<name>.agentPlatform.credentialApi.origin`, as "Credential page of <installation>". The signed-in config now serves that origin. `ExternalUrlConsentRequest.purpose` is removed: the origin decides, and `ExternalUrlConsentDialogHost` takes the installations' credential pages as `credentialPages`.
- dbd826c: Every link and button that opens a new tab marks it the same way: the launch icon after its text and "(opens in a new tab)" for a screen reader, in place of the "↗" some of them ended in (Review pull request, Edit on GitHub, View on GitHub, the sign-in buttons, All portal settings, the release line, How it works, How alignment works, Workflow runs, the repository phase links). `ui-react`'s `ExternalLink` is now bui's `Link` (always underlined, bui's focus ring) and takes an optional `variant` and `title`; without a `variant` it keeps taking the surrounding font, and off the agent shell it keeps the classic link colour. `ui-react` adds `ExternalButtonLink` (bui's `ButtonLink` with that treatment) and exports `NewTabHint` and `NewTabLabel` (a button label followed by the hint). `ExternalCellText` and `GSReleaseInfo` are built on `ExternalLink`. A skill page's Path links to the SKILL.md on GitHub at the latest commit, and the Instructions file viewer links a file at the commit it was read at, naming no commit when there is none.

  Every text link to outside the portal now opens in a new tab and shows the icon, including the ones that showed nothing before or another external-link icon: docs, GitHub pull requests, commits, releases and issues, Grafana dashboards and endpoints, hostnames, Teleport, PagerDuty, sign-in pages, and the links in rendered markdown (`GSMarkdownContent` renders an `http(s)` link to another origin as an `ExternalLink`). `ui-react` exports `isExternalHref` for telling such a link apart.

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

- c775cfb: Fixture mode's data, outside production builds only. `@giantswarm/backstage-plugin-gs-common/fixtures` builds a seeded data set of installations, organizations, agents, connectors, sessions, workflows and executions, with a count, a least name length and the states for each list; the base data set has every state, and only made-up names. muster and agent-platform map its records onto the types their clients read. Fixture mode serves three made-up installations, `FIXTURE_INSTALLATIONS` in gs-common, instead of one. kubernetes-react exports `AGENT_BLOCKED_REASON`.
- b3c8677: Fixture mode serves the agent gateway's metrics, outside production builds only: with `gs.fixtures`, a fixture `MimirApi` evaluates the pages' PromQL over gateway series derived from the base data set (the agents with sessions, their default model, the person and two teammates), so Usage · Overview, Cost and Your sessions show spend, tokens, calls and gateway health without an observability stack. A query it cannot evaluate answers no series, with a console warning. The person's model cost on Your sessions runs the backend's queries through it, and the backend and fixture mode decide from the answers with the same code, now in `@giantswarm/backstage-plugin-agent-platform-common` (`modelCostQueries`, `modelCostOf`, `callerEmail`). `MimirClient` refuses to query without a token itself, instead of the Mimir hooks, and `@giantswarm/backstage-plugin-gs/fixtures` exports `MimirFixtureApi` for tests.
- 4536f3d: Fixture mode serves the Gateway API and Envoy Gateway series of the fixture clusters, outside production builds only, so a cluster's Gateways tab shows its Gateway, listeners, routes, backends and policies without an observability stack. Every ready workload cluster has the bundle's Gateway and routes in each state the tab shows (an uneven split, a backend the route may not reference, a route without status, a route a ListenerSet rejects, a rule with three backends, a redirect); every third ready one runs older bundles, without the route conditions, policy status and backends; the management cluster and clusters being created or deleted have none. `many` gives the first ready workload cluster 150 routes; on a cluster with a name of 60 characters or more, `long-names` gives the routes, their namespaces and backends, and the policies on those routes names of up to 63 characters. `@giantswarm/backstage-plugin-gs-common/fixtures` exports `gatewayApiSeries` and `gatewayApiSeriesOf`.
- 959b908: Fixture mode serves scenarios, outside production builds only: `?fixtures=empty`, `many`, `long-names`, `loading` or `error` on any page switches the data set of the Agent Platform's and the Kubernetes fixture APIs without a restart, and `?fixtures=base` goes back. In `error`, muster fails with its own signed-out, unauthorised and unreachable errors. The persisted query caches of another scenario are never restored.

  The Toolchains tab and the New toolchain page say "Toolchains could not be checked" when no environment's Muster could say whether it runs the toolchain-manager, with why (a refused sign-in, an ended session, no answer) and a Retry, instead of reading forever. muster's `useMusterServerAvailability` reports each installation's error (`errorOf`).

- 3b4a31f: Set no text below 12px in the muster workflow pages and state badges, and drop the local 12px overrides of `FactsColumn`, `TagList`, `TagsField` and `MarkerBadge`: the app now sets bui's 10px token to 12px everywhere. A problem under the New agent tools selection now shows an error icon beside its text. The 10px that stays uses the app's `--gs-font-size-exception` token. `ui-react/testUtils` adds `applyBuiStylesheets` and `resolvedFontSize` for tests of rendered text sizes.
- c837c1f: A Platform cluster page whose cluster is being created says so as good news, without Try again, which only a failed install keeps. The create-cluster form names the providers (AWS, EKS, Azure, …), lists only the releases it can create, links the chosen release's notes and spaces its rows further apart; its review says what it creates in a sentence and lists the objects one per row with a mark for each action.
- 85d4356: Update `@apidevtools/json-schema-ref-parser` to v16, which resolves the `$ref`s in a Helm chart's values schema. A `$ref` is now only fetched over https from a public host: references to `http:` URLs, localhost, loopback, link-local or private addresses are refused, redirects are not followed, and a referenced file is capped at 5 MB.
- 0ab4ecd: Add the Agent Platform's session panel: in the shell, "Inspect with AI" and "Troubleshoot with AI" buttons start an agent platform session with the page's prompt and show it in a side panel that stays open while you move around the portal. The new `agent-platform-react` library holds the panel's API ref and `AgentPromptButton`, which on classic pages stays the legacy AI chat button. The agent is `agentPlatform.metaAgents.portalAssistant`, or the installation's default agent. The shell's cluster page gets the button in its header, with the classic cluster page's prompt; the classic page's button looks and works as before. Docked, a side panel (the session panel and the create-agent assist) is resized by dragging its left edge or with the keyboard on it, between 320px and half the window; the width is kept per browser.
- 22f9eaf: When a sign-in elsewhere ends the portal session in this browser (Dex refuses the refresh with "already been claimed by another client"), the Agent Platform shows "You signed in somewhere else" with a "Sign in again" button. Meanwhile the Customize tabs leave their counts out, the Connectors and Workflows tabs say they could not read the list instead of "None of your environments runs muster", and the sessions rail asks for a sign-in instead of "No sessions yet". After a reload, the sign-in page (shell-style and classic) shows the same notice above the sign-in options. The gs plugin adds `useMainSessionEnd` and `GSAuthProvidersApi.getMainSessionEnd`.
- b76a24c: The Installations page (`page:gs/installations`) takes the columns of other plugins through its `columns` input, and platform-capabilities attaches its capability columns there instead of being imported by gs. `gs-react` adds `InstallationColumnsBlueprint`, `installationColumnsDataRef` and the types `InstallationColumns`, `InstallationRow` and `UseInstallationColumns`. BREAKING (`@giantswarm/backstage-plugin-platform-capabilities`): `useInstallationCapabilityColumns` and `InstallationCapabilityColumns` are no longer exported; the plugin's `installation-columns:platform-capabilities/capabilities` extension provides the columns. gs no longer declares a dependency on the flux plugin, and muster-backend declares its dependency on gs-common.
- c49b0da: Sign in through a full-page redirect instead of a popup on phones and tablets, and on the sign-in page when a desktop browser blocks the popup. Loading the sign-in page never leaves for Dex. The Login Required dialog keeps the popup and, when the browser blocks it, offers to try again or to continue in this tab. The redirect is used only when the login scopes include `offline_access`. `PopupBlockedError` and `isPopupBlockedError` are exported, and `SignInConnectorMemory` has `rememberPending`, `commitPending` and `dropPending`.
- fbf161e: Never write a read through muster to the browser's storage. `shouldPersistQuery` now drops every query whose key starts with `muster`, in every persisted query client, and the persister drops such entries on restore, so a browser that holds them from an earlier release is cleaned up. The connector credentials of agent-platform's Customize screen, which were persisted, are now keyed under `muster`.
- 55a7ba6: The lists the portal keeps in the browser between visits belong to the signed-in user. Plugin cache keys include the user entity reference, and sign-out removes every plugin's persisted cache and stops pending writes. `usePluginQueryPersister` binds persistence to the current identity; browser storage failures disable persistence without preventing sign-out.

  **Breaking**: callers of `createPluginQueryPersister` must pass `getUserEntityRef: async () => (await identityApi.getBackstageIdentity()).userEntityRef` and use a plugin-specific key ending in `-react-query-cache`. `usePluginQueryPersister` supplies the identity callback for React providers. Unscoped cache keys are removed instead of restored.

- f7f8bce: Pause browser cluster access probes when the main session cannot supply the configured OAuth scopes, checking once per refresh interval before probing installations.
- 1803275: The Software app page's Component fact opens the component's page in the Software section's Catalog tab, instead of the classic catalog page.
- 42adcd6: Deploy an app from the Software section: an entity tagged `helmchart-deployable` has Deploy on its page wherever an environment's cluster-manager deploys one of its charts, asks the person to sign in first, or could not be read, and the wizard at `/software/apps/deploy` takes the version and how it follows newer ones, the workload cluster, name, namespace and registry credentials, and the values as YAML, sent as written. Its review shows cluster-manager's dry run in both modes, and Commit or Deploy asks for muster's approval on the page itself. muster-react adds `approvalPage` to a tool call's options, `useToolCallApproval` and `ToolCallApproval` for that (requests that arrive together are decided one after the other, and a call whose approval the person declined or left undecided ends in `MusterInputNotAcceptedError`); `WizardFrame` takes `isLocked`, which turns Close and Cancel off while a flow's work runs; the gs entity page takes header actions of the app's (`renderActions`); and the portal reports `Software.appDeployed`.
- f5615a0: Polling stops from hidden tabs and after a permanent error. `ui-react` adds
  `pollingQueryOptions`, `isPermanentReadError` and `causeChain`: a query
  spreads the options and polls only while the tab is visible, reads again as
  it becomes visible where its data is stale, and stops after a 401, a 403 or a
  "not connected" answer until a read succeeds again; a stopped query is not
  read on becoming visible either. `inBackground` keeps a poll going from a
  hidden tab while the caller has a reason, and `refetchOnVisible: false`
  leaves the read on becoming visible to the next tick. `muster` adds
  `musterPollingOptions` and `isPermanentMusterReadError`, which also stop on
  muster's `server_sign_in_required` and a portal session that is gone. The
  retry policies of the gs, flux, repositories and muster clients and of the
  Mimir queries build on the same classifier.

  The model-manager reads of the Serving view (`list_backends`, `list_models`,
  `list_nodes`), the pull jobs, the GPU node pools, workspaces, toolchain
  builds, session reads, the Kubernetes and Mimir polls, muster's status and
  connector reads and the repositories watches follow the rule. The GPU node
  pools read polls from a hidden tab only while a pool is being deployed, and
  the inventory only while a served model is on its way in, so a pool's serve
  intent still loads its model meanwhile. Where muster asks the person to sign
  in to model-manager, the Serving view offers the sign-in, and polling resumes
  once it lands.

- Updated dependencies [c0b2e02]
- Updated dependencies [313a4fa]
- Updated dependencies [3e38874]
- Updated dependencies [c0113f8]
- Updated dependencies [7b2a341]
- Updated dependencies [bd5f42a]
- Updated dependencies [6ead71e]
- Updated dependencies [1d76543]
- Updated dependencies [78e874d]
- Updated dependencies [f100bad]
- Updated dependencies [d553603]
- Updated dependencies [77d1c12]
- Updated dependencies [77d1c12]
- Updated dependencies [5d16007]
- Updated dependencies [28ffdfe]
- Updated dependencies [63e27ab]
- Updated dependencies [2f03302]
- Updated dependencies [c74bb35]
- Updated dependencies [4536f3d]
- Updated dependencies [6624da6]
- Updated dependencies [dfc4bdf]
- Updated dependencies [2cd9d62]
- Updated dependencies [e58b862]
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
- Updated dependencies [c0b2e02]
- Updated dependencies [057b19d]
- Updated dependencies [7d735e1]
- Updated dependencies [c820339]
- Updated dependencies [8f89413]
- Updated dependencies [699c7f8]
- Updated dependencies [0ab4ecd]
- Updated dependencies [269c67b]
- Updated dependencies [a7ecd9d]
- Updated dependencies [e36a91c]
- Updated dependencies [91515f9]
- Updated dependencies [b76a24c]
- Updated dependencies [b0fc821]
- Updated dependencies [7befd90]
- Updated dependencies [5dac044]
- Updated dependencies [1e6e97f]
- Updated dependencies [4921d31]
- Updated dependencies [b623ab3]
- Updated dependencies [fbf161e]
- Updated dependencies [21927b0]
- Updated dependencies [06dfa3d]
- Updated dependencies [a05070d]
- Updated dependencies [0da4230]
- Updated dependencies [d29861d]
- Updated dependencies [2b04f75]
- Updated dependencies [4988051]
- Updated dependencies [2dd00c9]
- Updated dependencies [99b5956]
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
- Updated dependencies [2e58aaf]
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
- Updated dependencies [148cb80]
- Updated dependencies [21927b0]
- Updated dependencies [2c1d5dd]
- Updated dependencies [c514d90]
- Updated dependencies [3f98404]
- Updated dependencies [35f1cdd]
- Updated dependencies [c837c1f]
- Updated dependencies [249a84a]
- Updated dependencies [f37a3f1]
  - @giantswarm/backstage-plugin-kubernetes-react@2.0.0
  - @giantswarm/backstage-plugin-gs-common@0.24.0
  - @giantswarm/backstage-plugin-analytics-react@0.4.0
  - @giantswarm/backstage-plugin-ui-react@0.11.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.6.1
  - @giantswarm/backstage-plugin-gs-react@0.2.0
  - @giantswarm/backstage-plugin-muster-react@0.2.0
  - @giantswarm/backstage-plugin-agent-platform-react@0.1.0
  - @giantswarm/backstage-plugin-flux-react@0.15.2

## 0.72.0

### Minor Changes

- 2fb06f7: Make the cluster "Gateways" tab easier to scan on busy clusters.

  - One row per Gateway, with its listeners listed in the row.
  - Search HTTPRoutes by name, namespace, hostname or parent.
  - Concrete hostnames link to the site; wildcards stay plain text.
  - The tab is hidden on installations without Mimir, since everything on it
    comes from metrics.
  - If the Gateway API topology cannot be loaded, the Envoy Gateway policies
    are still shown.

- 36f0927: Show Envoy Gateway policies in the cluster "Gateways" tab.

  - `SecurityPolicy`, `BackendTrafficPolicy`, `ClientTrafficPolicy` and
    `EnvoyExtensionPolicy` with their targets (`spec.targetRefs`, and the
    deprecated `spec.targetRef`; policies using `spec.targetSelectors` show
    "Selected by labels") and the `Accepted` condition per Gateway or
    ListenerSet they attach to. Rejected policies are listed first.
  - A policy without any status on a cluster that exports policy status is
    flagged as "No status reported": Envoy Gateway writes none when the target
    doesn't exist, isn't managed by it, or before reconciling.
  - Policy status and `spec.targetRefs` come from metrics added in
    observability-bundle 3.6.0 (giantswarm/observability-bundle#467); the
    deprecated `spec.targetRef` is read on older bundles too. On clusters with
    an older bundle, or when they fail to load, they are shown as "Not
    available", with a notice saying which of the two it is.
  - `@giantswarm/backstage-plugin-gs-common` exports the Envoy Gateway policy
    metrics (`EnvoyGateway*PolicyCreated`, `*Info`, `*TargetInfo`,
    `*StatusAncestorAccepted`).

- 148a689: Add a "Gateways" tab to the cluster detail page showing the cluster's Gateway
  API setup from Mimir metrics.

  - Gateways with their class, `Accepted`/`Programmed` conditions and listeners
    (protocol, port, hostname, attached routes).
  - HTTPRoutes with their hostnames and Gateway or ListenerSet parents, and the
    `Accepted` and `ResolvedRefs` condition of each parent, with the reason when
    it fails.
  - Failing Gateways and routes are listed first, followed by those without a
    reported status.
  - Route conditions come from metrics added in observability-bundle 3.6.0
    (giantswarm/observability-bundle#467). On clusters with an older bundle they
    are shown as "Not available", never as healthy.

- a85c17f: The installation name in the Deployments and Clusters tables and in the
  workload details pane links to the installation's catalog page, wherever the
  catalog has the installation's entity (a `Resource` of type `installation`).
  Otherwise the name stays plain text. In the workload details pane the link now
  shows the installation's name rather than its entity's title, and a `Resource`
  of another type that shares the installation's name is no longer linked.

### Patch Changes

- 5bde8bf: Report a Mimir that cannot answer a query to Sentry once, under a fixed title,
  and say on the page when older data is temporarily unavailable.

  `MimirService` logs a Mimir that is down, slow or failing once as a warning
  with a fixed message (`Mimir answered a query with HTTP <status>`,
  `Mimir could not be reached`, or
  `Mimir could not read older data: no healthy store-gateway`), with the
  installation, the status and Mimir's own error text in the metadata, and throws
  the new `MimirUnavailableError`. Its message no longer carries Mimir's body;
  that stays in the warning (`mimirError`, left out of the answer to the
  browser), and a connection error no longer names the query. A query Mimir
  refused (a 4xx other than a refused token: bad PromQL, a range over its limits)
  is an `InputError` (400) with Mimir's text instead, not logged and not retried
  by the frontend. `query({ logFailures: false })` logs at `debug` for a caller
  that handles the failure itself, as the model cost route does. The gs
  backend's `/mimir/query` and `/mimir/query_range` routes answer a
  `MimirUnavailableError` 503 themselves, so the error middleware no longer
  reports it again. A Mimir without a healthy store-gateway answers
  with `error.reason: 'older_data_unavailable'` (`MIMIR_UNAVAILABLE_REASONS` in
  gs-common), and the model cost route answers `older-data-unavailable`.

  gs-node's answer-it-in-the-router pattern is now generic:
  `ReportedServiceUnavailableError` with `reportedErrorHandler()`, which replaces
  `musterUnreachableErrorHandler()` (`MusterUnreachableError` is one), and
  `errorResponseBody()` for a router that answers some other error with the body
  the error middleware would send.

  ui-react adds `MetricsUnavailableAlert` (with a `fallback` for a caller whose
  generic failure is a line of text), `describeMimirFailure` and
  `pickMimirError`, which every place that shows a failed Mimir read now uses: a
  deployment's resource usage and hostnames, a cluster's gateways and node pool
  nodes, the workload status summary, the Usage overview and cost pages, the
  activity heatmap, an agent's and a model's Usage tab, and the cost estimate and
  actual-cost hints.
  `MimirClient` throws a `MimirQueryError` that carries the backend's `reason`.

- Updated dependencies [db5c770]
- Updated dependencies [5ded107]
- Updated dependencies [36f0927]
- Updated dependencies [8fd67a7]
- Updated dependencies [8ab4a8f]
- Updated dependencies [a665a44]
- Updated dependencies [a2e34ef]
- Updated dependencies [6bfac24]
- Updated dependencies [ded8231]
- Updated dependencies [0314965]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5bde8bf]
- Updated dependencies [4f2299d]
- Updated dependencies [0f927e4]
- Updated dependencies [c72aab9]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [6dee1f6]
- Updated dependencies [ed68f95]
- Updated dependencies [3745db0]
- Updated dependencies [4c53a2b]
  - @giantswarm/backstage-plugin-analytics-react@0.3.0
  - @giantswarm/backstage-plugin-kubernetes-react@1.1.0
  - @giantswarm/backstage-plugin-ui-react@0.10.0
  - @giantswarm/backstage-plugin-gs-common@0.23.0
  - @giantswarm/backstage-plugin-platform-capabilities@0.1.1
  - @giantswarm/backstage-plugin-flux@0.10.1
  - @giantswarm/backstage-plugin-flux-react@0.15.1
  - @giantswarm/backstage-plugin-gs-react@0.1.1

## 0.71.1

### Patch Changes

- d1486af: `useMimirQuery` and `useMimirRangeQuery` report `isPlaceholderData`: whether
  the answer they return is the previous query key's, held by
  `keepPreviousAnswer` while the new key's first fetch runs. A caller whose key
  moves both with the clock and with its scope can then hold the answer across
  the clock and still report a scope change as loading.

## 0.71.0

### Minor Changes

- 4eaec47: Cluster page: **Delete** shows only on a cluster create_cluster made (rendered
  by a HelmRelease of its own name in its organization's namespace), the only
  kind cluster-manager's `delete_cluster` removes; App-based clusters,
  GitOps-managed ones among them, no longer offer a dialog that can only report
  the refusal. `useClusterPageTarget` reports the cluster's `helmRelease`.
- 551e5d5: One installation scope for the Agent Platform section. A selector in the page header lists "All installations" (the default) and every installation whose inventory has kagent, muster or KServe, home first, each with its state (signed out, not reachable from this portal, no kagent/muster here); it scopes Agents, Sessions, Models and MCP Servers alike, is kept in `?installation=` and in localStorage under the key the muster picker always used, and is not rendered on a portal that knows one installation. Under "All installations" the three fleet-wide lists query the home installation first and render its rows before any other installation is asked; the others stream in as groups below, each headed by installation name, pipeline and a status line (loading, N items, none here, could not be read, not reachable from this portal). The MCP Servers tab shows the home installation under "All installations" and follows a pinned installation otherwise; its picker pins the shared scope instead of owning one, and no default is written back any more. Detail pages (agent, session, model) carry an installation chip in the header; the New-session composer names the installation in every picker row and in the selected value when the offered agents span more than one installation. The gs plugin exports `useInstallationScope`, `useInstallationScopeUrlSync`, `InstallationScopeSelect`, `applyInstallationScope` and the store (`setInstallationScope`, `INSTALLATION_SCOPE_STORAGE_KEY`, `INSTALLATION_SCOPE_SEARCH_PARAM`, `ALL_INSTALLATIONS`). The agent-platform tabs share one live react-query client. The Model configs list and the Add-model form take their installations from the inventory's kagent installations, home first, instead of every reachable installation.
- 0c2f870: The Agent Platform section follows the kagent line onto the `api.kagent.dev/v1alpha3`
  **Agent** object and the controller's **Session** records.

  **kubernetes-react.** `Agent` wraps the `Agent` kind (`agents`, group
  `api.kagent.dev`): the template readers (`getDescription`, `getModelConfigName`,
  `getSystemMessage`, `getSkills`, `getMcpBindings`, the new `getSubAgentBindings`)
  answer for the inline `spec.template`, `getTemplateRef` names a template run by
  reference, `getHarnessName` is `spec.harnessRef.name`, and readiness derives from
  `status.conditions` (`ready` / `notReady` / `failed` / `pending`; `notAdmitted` is
  gone with the admission label). `getHarnesses`, `getDecidingHarness`, `getAgentRefs`,
  `getHarnessLabel`, `HARNESS_LABEL`, `deriveHarnessReadiness`, `decidingHarnessStatus`
  and the `AgentHarness*` / `HarnessReadiness` types are removed. `Harness` loses
  `getAdmittedHarnessLabel` and `getAgentTemplateSelector` (`allowedAgentTemplates` no
  longer exists) and gains `getLimits` and `getEgress`. `ModelConfig` and
  `RemoteMCPServer` move to the `api.kagent.dev` group. The `api.kagent.dev` shapes are
  declared locally (`kagentApi.ts`) until `@giantswarm/k8s-types` publishes them.

  **agent-platform-common.** The session wire module reads `SessionService` responses
  (`{sessions: […]}`, `{session}`, `RUNTIME_STATE_*`) instead of
  `AgentInstanceService`; a session carries `agent` instead of `agentTemplate`.

  **agent-platform-backend.** The kagent client speaks `SessionService`; a create names
  the Agent and no longer picks a Harness, and an Agent without a ready revision is a
  409 naming it. The generated stubs are pinned to `giantswarm/kagent-upstream`
  `f7bf3dafd6a8c21e084015a9310f4692778ebaeb`.

  **agent-platform.** An agent's extra egress origins (`Agent.spec.egress`, kagent-dev/kagent#3019) are typed on
  the create form and the edit page, carried as agent-manager's `egress`, and listed on
  the agent's Configuration card; `Agent.getEgress()` reads them in kubernetes-react. The
  runtime picker offers every Harness of the namespace by name,
  the agent pages read the Agent's own status and the Harness it names, and
  agent-manager's responses are read in their Agent shape (`status.agent`, `harness`,
  `agentDeleted`). Installation inventory detects kagent by the `api.kagent.dev` group;
  cached kagent reads are keyed and busted by that group. The create and save progress
  and the System prompt card speak of the agent instead of its template.

- fedd5d8: Make Mimir the source of the Agent Platform's usage figures, add estimated
  cost, and split the Usage tab into sub-tabs.

  The Usage tab previously showed only numbers derived from kagent's REST API.
  That could never cover anyone but the signed-in user — kagent's session list is
  `WHERE user_id = <caller>` with no cross-user endpoint — and knew nothing about
  cost, because kagent records none. agentgateway's LLM metrics are gateway-side,
  so they cover every user by construction and carry priced spend.

  The tab now has four views:

  - **Overview** — cost, tokens, model calls, agents and models active, blended
    $/1M tokens and the cache-read share; cost per day stacked by model, tokens
    per day stacked by token type, and the gateway's request duration, error rate
    and 429 count. Every user's traffic.
  - **Cost** — the same metrics broken down by agent and by model, with share of
    spend, $/1M and average tokens per call, plus a table of models the gateway
    cannot price.
  - **Your sessions** — the previous kagent-derived section, now with an
    estimated cost. Only ever the caller's own, which the tab makes structural.
  - **MCP tools** — the section the muster plugin contributes, unchanged. Hidden
    when muster is not registered.

  Two kinds of cost figure, named apart. Per agent and per model it is
  **"Cost"** — measured, priced per call by the gateway from its model catalogue
  as the call happens. Per session it is **"Est. cost"** — the metrics carry no
  session label, so it cannot be read at all: it is kagent's token counts priced
  at an observed $/token over the last 7 days.

  That rate resolves in tiers, and the session detail stat carries a tooltip
  naming which one it used: the **session's own model** where the gateway has
  priced it, then nothing at all when the model is known but unpriced, and only
  when no model is resolvable does it fall back to the agent's or the
  installation's blend. A known model never borrows another model's price — a
  real `claude-opus-5` session read $0.194 against a catalogue price of $0.40
  because it was charged the installation's Sonnet-derived blend, so that case
  now shows `—` with the reason instead of a number that is half right. A model missing from `llmRouting.modelCatalog` contributes no
  cost rather than an error, so anywhere no rate can be derived reads `—` rather
  than `$0.00`, and the "models with no usable price" table says how much is
  uncounted.

  Per-_user_ breakdowns remain impossible: the gateway metrics carry no user
  label.

  Also in this change:

  - `MimirService` gains `queryRange`, exposed as `GET /mimir/query_range` and
    `useMimirRangeQuery` — the Mimir path was instant-query only, so no
    time-series chart could be built on it.
  - The daily charts render one bar per day of the window, zeros included, so a
    young metric cannot draw a single bar across the whole chart; today's bar
    comes from its own instant query over elapsed-time-since-midnight, which is
    real spend so far rather than a part-day extrapolated to a whole one.
  - The five agentgateway metrics are registered in the central metrics registry,
    and `useMimirQuery`/`useMimirRangeQuery`/`useMimirAvailable` are exported from
    the gs plugin so other plugins can query Mimir.
  - `ui-react` gains a validated categorical chart palette (`assignSeriesColors`),
    a `DataBar` component (a number with a proportional bar beneath it, for a
    table column whose rows are worth comparing), and `StackedBarChart` gains
    `showLegend`, `allowDecimalTicks` and `maxBarWidth`.
  - Every numeric column on all four Usage tables carries a data bar, scaled to
    that column's own maximum and coloured per **measure** — so money is the same
    hue everywhere, and the separate hues signal that bars compare rows down a
    column rather than across columns. Error counts take the reserved status red
    rather than a categorical slot.
  - The MCP tools tab's two tables now stack instead of sharing a row: at half
    width the tool-name column wrapped to three lines and the numeric columns
    were too narrow for a bar to be worth reading. Their numeric columns are also
    left-aligned now, matching every other Usage table — bars grow from the
    left.

- 281d787: Show node pool configuration alongside node metrics on a cluster's "Node pools" tab, which previously only answered how a pool was doing and never what it is.

  - Selecting a node pool now opens a tabbed details section: **Configuration** (shown first) and **Nodes**, the latter being the existing per-node metrics table. The active tab lives in the URL next to the pool name (`?name=<pool>&tab=<tab>`), so a specific pool's configuration is linkable. Closing the section clears both parameters, and an unrecognised `tab` value falls back to Configuration rather than rendering an empty section.
  - For **Karpenter** node pools the Configuration tab reads the `KarpenterMachinePool`, which inlines the upstream Karpenter `NodePool` and `EC2NodeClass` specs. This data was already being fetched and discarded — the row only ever used it to print the word "Karpenter".
  - Because a Karpenter pool is a set of constraints rather than a fixed shape, the constraints are presented as a comparison: what the configuration **allows** beside what is **actually running**, one row per constraint. The running side is read from Karpenter's own metrics, which carry `capacity_type`, `arch` and instance labels that `kube_node_labels` does not. It is additive — when those metrics are unavailable, or a pool has no nodes yet, the configuration still renders in full and the running column is omitted rather than shown as zero.
  - The tab is grouped by the questions a reader has rather than by the CRD's field layout: what is running now (node count, and CPU/memory against the pool's limits), what it may provision, when nodes churn (consolidation, expiry, disruption budgets, and the live disruption headroom), and what new nodes look like (AMI, root volume, taints, IAM role).
  - Exclusions are unmistakably exclusions. A `NotIn` requirement renders as "any except" with outlined chips, distinguished by wording and shape rather than colour alone, and a key with no requirement at all reads as "Any" rather than blank — which is Karpenter's actual behaviour.
  - The **Scaling** column now shows a Karpenter pool's real CPU/memory limits, or "Unlimited", in place of the uninformative literal "Karpenter-managed".
  - AWS autoscaling-group and Azure node pools get the same tabbed section with a correspondingly briefer Configuration tab, so it behaves consistently whichever row is selected.
  - An AWS installation that does not serve the Karpenter CRD no longer raises an error banner on this tab; a 404 there is a legitimate installation shape, not a fault.
  - `ui-react`: new shared `FactList` — a compact list of label/value pairs laid out as horizontal rows separated by hairline rules, rendered as a `dl`/`dt`/`dd` so the pairing reaches assistive technology. The existing shared primitives (`ContentRow`, and `StructuredMetadataList` by default) stack a label _above_ its value, which is what made these detail cards several times taller than their content.
  - `kubernetes-react`: `KarpenterMachinePool` gains configuration accessors (requirements, limits, weight, disruption and budgets, expiry, taints, node labels, AMI family and selector terms, block device mappings, kubelet, metadata options, IAM role, provider IDs, status conditions) plus exported types for the inlined `NodePool` and `EC2NodeClass` specs.

- 2fa183d: Show the build verdict and the declared build toolchain in the component
  catalog.

  - **"Build" column** — `BuildStatusProcessor`'s verdict, failing first, with the
    confirmed failing checks on hover. Gated on any entity carrying the label, so
    it is absent where the processor is off.
  - **"Build toolchain" column** — the architect orb version the default branch
    declares, as the catalog importer publishes it, with the app-build-suite and
    app-test-suite versions that orb pins on hover. Sorts newest orb first; a pin
    that is not a release (`dev:…`, `volatile`) shows its raw ref and sorts last.
  - **Sidebar pickers** for build status and architect orb version. The orb picker
    orders by semver rather than by a fixed option list, so `EntityCheckboxesPicker`
    gains an optional `compareOptions` comparator for open-ended value sets.
  - **Readiness card gains a "Build" section** — the verdict, the failing checks and
    the toolchain, shown for a declared toolchain alone too, worded as _declared on `<default branch>`_: it is read from the
    CircleCI config, not from the last build, so an orb bump that landed after the
    last successful build is already reflected there.

  `partitionReadinessFlags` now returns three buckets — `release`, `build`,
  `chartMetadata` — so `BUILD-RED` is never listed under "Blocking the release"
  or under the chart-metadata "Fails a build today".

- 602f2a7: Catalog: the "Build toolchain" column and the "Architect orb" filter are both called **Architect Orb Version** now. Sorting the column puts the newest orb version on top and rows without an orb last; sorting again reverses that exactly. The filter is a dropdown like Owner, Lifecycle and Tags, with the newest version first.
- 4f6d765: Explain an installation whose inventory probe was refused, and stop re-probing it.

  The installation inventory (`GET /apis` per installation) decides which
  installations the Agent Platform tabs query. When the API server rejected the
  person's token (401 -- the ID token carried no audience it accepts) or refused
  the read (403), the installation silently dropped out of every tab, and the
  probe was re-run on every mount of the hook: one rejected token showed up as ten
  `401 GET /api/kubernetes/proxy/apis` per page load.

  - The probe fails with an `InventoryProbeError` carrying the status and the
    reason; `isInventoryAuthError` tells a 401/403 apart from a failure worth
    retrying. A refused probe is not re-run on mount (`retryOnMount: false`); an
    explicit `refresh()` and an installation turning healthy again still re-run it.
  - `selectInventoryFailure` / `classifyInventoryFailure` / `inventoryFailureCopy`
    name the failure a section has to explain (the pinned installation's, or the
    home's) and word it: a rejected token offers the sign-out (a silent refresh
    cannot repair it), a refused or failed read offers a retry.
  - `InventoryFailureGate` renders that as the muster-style gate;
    `InstallationInventoryGate` reads the section scope and the inventory itself,
    for a tab to drop in next to its scope note.

- 600a4c3: Let the sidebar Cluster access widget narrow the Agent Platform section.

  Switching an installation off in the widget now removes it from the
  installation selector in the Agent Platform page header, and the section stops
  probing it: no `GET /apis` inventory read, and nothing on the Agents, Sessions,
  Usage, Models or MCP Servers tabs queries it. Until now the fan-out already
  skipped a switched-off installation, but the selector kept offering it — the
  inventory answer is cached for an hour and survives the switch — so pinning it
  emptied the whole section with nothing on the page saying why.

  An installation pinned in the selector and then switched off falls back to
  "All installations" rather than leaving every tab blank; the pin is cleared
  from the URL and from local storage too. Switching an installation back on
  brings it straight back, from the cached answer, while a background read
  confirms what it runs.

  Switching every installation off now reports an empty scope instead of leaving
  the tabs loading indefinitely.

  The Clusters page no longer records cluster-access status for a switched-off
  installation. A cluster list already in flight when the switch was flipped used
  to resolve afterwards and report the installation healthy again, quietly undoing
  the switch until it was toggled a second time.

- fd4dc77: Handle a cluster in the Deleting state on the cluster details page. The page
  says the cluster is being deleted and since when, and it no longer reports
  objects the deletion already removed (a control plane, provider cluster, AWS
  identity or node pool not found) as errors, neither in the error panel nor as
  error icons in the About card. Other errors, such as missing permissions or an
  API the installation does not serve, are still shown. A cluster being deleted
  whose App or HelmRelease is already gone opens from its Cluster resource
  instead of failing with a not-found error. While the deletion runs, the page
  re-reads everything it shows every 10 seconds and shows "Cluster not found"
  once the cluster is gone; a re-read that fails for another reason keeps the
  cluster on the page and says why. A live cluster is re-read every minute, so a
  deletion that starts while the page is open is noticed. **Delete** is no longer
  offered on a cluster already being deleted, and a Delete dialog left open stays
  open through the deletion, for its **Finish removal** step.

  - `gs`: `ClusterPageTarget` has `isDeleting`.
  - `kubernetes-react`: `ErrorsProvider` takes an `ignoreError` predicate that
    leaves matching errors out of its list, the `ErrorItem` type is exported,
    `k8sResponseError` names the object a 404 did not find (`notFoundName`), and
    `isObjectNotFound(error)` tells such a 404 from one for an API path the
    apiserver does not serve.

- 4048e91: The `GSClusterPicker` scaffolder field accepts the `excludeManagementClusters` ui:option, which offers only workload clusters and leaves out the installation's management cluster. When no workload cluster is left, the field says so.
- 67a32ef: Add an **RBAC tab** to the cluster details page, giving customers an overview of
  who can do what in a cluster.

  The tab groups every RoleBinding and ClusterRoleBinding by subject, so each row
  is one user, group or service account with the roles it holds and where they
  apply (cluster-wide and/or per namespace). Expanding a row lists the individual
  bindings behind the summary. Subjects whose name starts with `system:` (or whose
  service-account namespace starts with `kube-`) are hidden behind a "Show system
  subjects" toggle, so the Kubernetes control-plane plumbing does not drown out
  the grants customers actually manage. The table's filter box searches subjects,
  roles and scopes.

  The tab only appears on **management cluster** pages: Backstage's Kubernetes
  access terminates at the management clusters, so a workload cluster's own RBAC
  (which lives inside the workload cluster) is not reachable — showing the
  management cluster's bindings on a workload cluster page would be wrong rather
  than helpful. Listing role bindings cluster-wide also requires read access the
  viewer may not have; a denied request surfaces as the usual errors banner plus
  an empty-state message that names permissions as a likely cause.

  `kubernetes-react` gains `RoleBinding`, `ClusterRoleBinding`, `Role` and
  `ClusterRole` resource classes (`rbac.authorization.k8s.io/v1`) with
  `RbacSubject`/`RbacRoleRef`/`RbacPolicyRule` types. `Role`/`ClusterRole` are not
  fetched by the tab yet — they are there for the natural next step of showing a
  role's rules.

- f905068: Clusters show their worker capacity. The cluster About card gains a **Worker capacity** field ("12 nodes · 48 vCPUs · 192 GiB RAM"), and the Clusters table gains optional, sortable **Worker CPU** and **Worker memory** columns. Capacity is the ready worker nodes of each node pool times its machine size: the instance type on AWS and EKS, the VM size on Azure and AKS, the machine template's CPUs and memory on vSphere. Pools without a fixed size (Karpenter, VCD) take the capacity their ready nodes report in Mimir. A pool counted by neither is named in a hint next to the figure, with the reason.

  `kubernetes-react` adds the `VSphereMachineTemplate`, `AzureASOManagedMachinePool` and `AWSManagedMachinePool` resource classes. `AzureASOManagedClusterInterface` is now the generated `crds.capz.v1beta1.AzureASOManagedCluster` type from `@giantswarm/k8s-types` 0.11.0, so its `spec.resources` entries are untyped objects, as in the CRD; `AzureASOManagedClusterResource` still types the fields the plugins read. `ui-react` adds `numberCompareSort`, a table comparator that sorts items without a number last.

- e928a56: The "Configure with AI" scaffolder step option (`configureWithAi`) accepts `mode: edit` with `deploymentName`/`deploymentNameField` and `deploymentNamespace`/`deploymentNamespaceField`, for the Edit App Deployment template. In edit mode the assistant is asked to read the HelmRelease's inline values and referenced ConfigMaps and suggest changes per value source; Secrets are referred to by name only, and confidential changes are given as keys to merge into the existing Secret values. Details without a value are no longer printed as `undefined` in the prompt.
- e33193b: Customize › Agents explains an empty or incomplete list again. A fleet that
  answered with no agent, and has an environment that can take one, shows "No
  agents yet" with "Create your first agent". An environment in scope without
  kagent shows "kagent is not installed on <environment>" (or "on any
  environment") with "Go to Installations"; one that could not be asked whether
  it runs kagent shows the inventory gate with its remedy; a pinned environment
  the portal does not know reads "Unknown environment"; and where no environment
  in reach runs kagent the tab says "No agents to list", naming any environment
  that runs kagent but is switched off in Cluster access. While more
  environments are still read, a thin "Loading more agents" bar sits in the gap
  above the list without moving it.

  gs exports `installationsWithoutComponent`, the one rule behind "<component>
  is not installed on <installation>", which `InstallationScopeNote` now uses
  too.

- d82c4c6: Add a "Gateways" tab to the deployment detail page listing the hostnames
  exposed via Gateway API HTTPRoutes, together with their serving TLS
  certificates.

  - New tab shows a table of hostnames (from the
    `gatewayapi_httproute_hostname_info` metric, scoped to the workload's target
    namespace), each linking to `https://<hostname>/`.
  - Each row resolves its serving certificate by walking the Gateway API chain
    (HTTPRoute → parentRef → Gateway listener → cert-manager Certificate, matched
    by the conventional `gateway-<gateway>-<listener>` name) and shows readiness
    and expiry, color-coded by severity. Issuer, certificate name/namespace and
    the matched host pattern are available behind an info tooltip.
  - The deployment "About" card now shows the workload's target namespace when it
    differs from the HelmRelease/App namespace.

- a1292a5: The login page signs in through the main OIDC login provider only; the
  `gs.signInProviders` list and its GitHub-provider card are gone. Which Dex
  connector a sign-in lands on is now a deployment choice: the provider's
  `startUrlSearchParams.connector_id` pins the default connector, and
  `gs.signInFallbackProvider` adds a second card that signs in through the same
  provider pinned to another connector (for people the default one cannot
  authenticate). The Giant Swarm OIDC authenticator forwards a `connector_id`
  passed on `/start` to Dex for that request; `gsFallbackSignInAuthApiRef`
  exposes the fallback sign-in API.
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

- 74e4a0b: The Clusters pages take actions other plugins attach to `page:gs/clusters` — `listActions` beside the list's header, `clusterActions` beside a cluster's — and export `useClusterPageTarget` for a cluster action to read its cluster.
- e9a6141: Drive the OIDC scopes of the Giant Swarm login providers from `gs.auth.extraScopes`, so the portal can run against an issuer other than Dex.

  Every provider requests the fixed set `openid profile email groups offline_access`, plus whatever `gs.auth.extraScopes` lists. The Dex-specific `federated:id` and `audience:server:client_id:dex-k8s-authenticator` scopes are no longer compiled in and have no default.

  A Dex deployment must set both explicitly:

  ```yaml
  gs:
    auth:
      extraScopes:
        - federated:id
        - audience:server:client_id:dex-k8s-authenticator
  ```

  Without `federated:id` the sign-in resolver falls back to the email of the token and the connector-based catalog lookups stop running. Without the cross-client audience scope, a service that trusts the `dex-k8s-authenticator` audience rejects the token the portal forwards to it, which takes the AI chat muster server and the Muster management UI with it. A deployment on Keycloak or Entra ID leaves the key unset.

- 1f1b881: One installation inventory, from one `GET /apis` per installation, tells every Agent Platform tab where its component is installed — home first.

  **gs: `useInstallationInventory()`.** Per `gs.installations` entry the hook yields whether it is the _home_ installation (the one whose `oidcTokenProvider` is the frontend's `gs.authProvider` — the portal's own management cluster on a central portal, the release itself on a standalone install), its cluster-access state, and which platform components it runs: `kagent`, `muster`, `kserve`, `capi`, read from the API group list (`kagent.dev`, `muster.giantswarm.io`, `serving.kserve.io`, `cluster.x-k8s.io`). The home installation is probed first, as a foreground request, the moment its access state is `healthy`; every other installation as a background request (behind foreground page reads) as it turns healthy; an installation that is not healthy is never asked. `installationsWith(component)` lists the installations a tab may query for a component — answered, present and healthy, home first. Also exported: `useHomeInstallation()`, `installationInventoryQueryKey(installation)` (`['gs', 'installation-inventory', 'v1', <installation>]`), `parseApiGroupList`, `isPlatformComponents`, `PLATFORM_API_GROUPS`, `INVENTORY_PROBE_PATH`.

  Answers are cached for an hour and, under the agent-platform QueryClientProvider, persisted to localStorage. The data shape is versioned in the key; a persisted entry of another shape reads as "not answered yet" and is fetched again. `refresh()` re-reads every healthy installation, and an installation turning healthy again after `degraded`, `session-expired` or leaving the status set is re-read on its own. A 403 or 404 on `/apis` is a failed probe with its error, never "no components".

  **agent-platform: the providers follow the inventory.** `AgentsDataProvider` and `ModelConfigsProvider` list CRDs only on `installationsWith('kagent')`; `SessionsDataProvider` intersects the backend's kagent installations with `installationsWith('kagent')` instead of with every reachable installation; `ServingProvider` reads KServe on `installationsWith('kserve')`. On a portal with many installations and few Agent Platform ones this replaces two doomed list requests per installation per tab (404s on `kagent.dev`), one KServe discovery request per installation, and a sessions request — with a broker token mint before it — to every installation the backend derives a kagent URL for, by one `GET /apis` per healthy installation for all tabs together. `useKServeInstallations` is removed (folded into the inventory); `useKServeServingSource` takes the inventory's KServe verdict. `useReachableInstallations` keeps its role as the access filter (used for model-manager, which registers no API group) and orders the home installation first. A single-installation portal behaves as before: its inventory is one entry.

- e447f16: Home explains an empty agent picker the way Customize › Agents does. When
  every environment in scope answered without kagent, the new-session composer
  gives way to the same "kagent is not installed on <environment>" card with "Go
  to Installations", instead of "No agents are deployed on the reachable
  environments." Where the environments that run kagent are switched off in
  Cluster access, where none in reach runs kagent, and where the portal knows no
  environment, Home says Customize's sentence; where an environment could not be
  asked whether it runs kagent, Home leaves it to the same inventory gate,
  including for an environment other than home. `useAgents()` now carries what
  both pages read: `kagentMissing`, `kagentSwitchedOff`, `unknownPin` and
  `inventoryFailure`.

  gs exports `installationsWithComponent` (what the inventory's
  `installationsWith` answers) and `installationsSwitchedOffWithComponent`, next
  to `installationsWithoutComponent` and sharing its test of whether an
  installation runs a component.

- b431a04: Let users ask the AI chat to explain Flux error messages. ai-chat-react exports a new `buildExplainErrorMessage` prompt builder that embeds a resource's failing condition message plus context (kind, name, namespace, cluster, reason, revision). The Flux resource card's "Troubleshoot with AI" button now sends the actual error message instead of asking the AI to look the resource up, and the HelmRelease conditions card on the deployment details page gets an "Explain this error" button on failing conditions. The buttons render nothing on installations without ai-chat enabled.
- 2b79a0c: Add `gs.installations.<name>.currency` (`code`, and `usdRate` for any code but USD) to choose the currency the Agent Platform shows an installation's costs in, and export its type `InstallationCurrency`. Without it, costs stay in USD.
- 8402eee: Serve installation configuration (`gs.installations`) from the `gs-backend`
  plugin through a new authenticated endpoint, and load it in the frontend after
  sign-in instead of reading it from static frontend config. The boot-time
  frontend APIs (Kubernetes, discovery, auth) now obtain installation data
  asynchronously from a shared source, and per-installation auth providers
  initialize lazily once the main sign-in completes.
- 6a5c0d4: The Installations page shows each management cluster's Kubernetes version (end of life marked) and Giant Swarm release, read live from the installation, sortable in semver order and matched by the table search.
- 0373fb1: While a person's action waits on the main sign-in, `<body>` names the callers
  that asked for the Login Required dialog in `data-login-requested-by`:
  `portal-fetch` for the portal's own requests, `cluster-token-mint` for a
  broker-backed installation's token. The dialog's text is unchanged. New
  exports: `asLoginRequestCaller`, `LOGIN_REQUESTED_BY_ATTRIBUTE` and the
  `LoginRequestCaller` type.
- 2b79a0c: `InstallationScopeSelect` takes an optional `label`, shown above the control and naming it in place of "Installation scope".
- 398c4b1: Migrate the Plans page to the bui design system and share markdown rendering.

  - `ui-react`: add a shared `GSMarkdownContent` component wrapping
    `@backstage/core-components`' `MarkdownContent` with a GFM default and
    consistent typography — matched `<p>`/`<li>` line-height, spacing between
    list items, and padded non-highlighted code blocks (language-tagged blocks
    keep their `CodeSnippet` styling).
  - `plans`: move the Proposed/Merged tabs to bui `Tabs`, relocate the repository
    picker to a bui `Select` in the plugin header (via the shared page-header
    actions slot), and rebuild the proposed/merged/review lists on bui
    `List`/`ListRow`. The Merged tab now renders each plan document in a bui
    `Accordion` (expanded by default), hides dot files/folders and loose
    repository-root documents, strips the redundant folder prefix from document
    titles, and shows friendly labels for well-known files (e.g. `PRD.md` →
    "Product Requirements Document"). Comments, chips (→ `Badge`), alerts and the
    Rendered/Diff toggle move to bui equivalents, and plan/comment markdown now
    renders through `GSMarkdownContent`.
  - `gs`: render the app/chart component README and SOUL cards
    (`CollapsibleMarkdownCard`) through the shared `GSMarkdownContent`.

- e8c6d73: Show a warning banner on the deployment details page when an ancestor Flux Kustomization is suspended or failing and therefore blocking updates to the deployment. The banner names the topmost blocked Kustomization, shows its Ready condition message, and links to the Flux overview with the resource selected. flux-react exports the new `FluxBlockedByCard` component and the `findKustomizationAncestors`/`findBlockedAncestors` utilities.
- a6c427b: Show release readiness in the component catalog, from the
  `giantswarm.io/readiness` label `AppReadinessProcessor` writes and the
  chart-metadata verdict `backstage-catalog-importer` publishes.

  - A sortable **Release readiness** column, blocked first — sorting a health
    column should surface what needs attention. Each verdict has a distinct icon
    silhouette via `StatusLabel`, so it survives greyscale, and the hover names the
    release blockers or, where there are none, explains what the verdict means.
    `unknown` is the verdict a reader can least interpret unaided, so it never
    renders as a bare chip.
  - A sidebar filter (`EntityReadinessPicker`), a thin wrapper around the existing
    generic `EntityCheckboxesPicker`, keying on the label because the catalog API
    only filters server-side on labels.
  - A per-component card (`EntityAppReadinessCard`) that keeps three claims apart:
    the release verdict, the chart-metadata verdict
    (`giantswarm.io/readiness-standards`), and advisory gaps. Both verdicts write
    to `giantswarm.io/readiness-flags`, so the card splits that list back apart by
    the flag that owns it — **Blocking the release** versus **Fails a build
    today** — rather than listing them under one claim. Advisory gaps are
    documented in the chart metadata standard but gated nowhere, and four charts in
    five carry at least one, so they sit under **Not enforced** in neutral styling:
    showing them as failures would turn a rollout nobody has run into hundreds of
    broken apps. Each flag carries an explanation in the reader's terms, naming the
    file and the app-build-suite rule that gates it.
  - The card appears wherever there is readiness data from either source, since the
    importer publishes for every component today while the processor ships
    disabled; the column needs the release verdict specifically. The card titles
    itself "Readiness" rather than "Release readiness" when it holds no release
    verdict.
  - New `components/utils/readiness.ts` owns how verdicts are presented — labels,
    intents, meanings, the verdict order, and the release-flag partition — so the
    column, the card and the picker cannot disagree about a verdict's label or its
    place in the order. The release blocker names come from
    `@giantswarm/backstage-plugin-gs-common`, so the processor and the devportal
    cannot disagree about which half of `readiness-flags` a flag belongs to.

- 741669e: Silent re-logins of the main OIDC login provider reuse the Dex connector the
  person signed in with. A sign-in through the login page's fallback card
  (`gs.signInFallbackProvider.connectorId`) is remembered for the browser in
  localStorage (`gs.auth.connector`); the main provider's login popups and
  redirects then carry that `connector_id`, so the re-login popups that AI chat,
  cluster access or muster open once the refresh token is gone land on the
  connector the person can actually use instead of the deployment's default one.
  `/refresh` is untouched. Picking the main card on the login page, or signing
  out, forgets the connector. `SignInConnectorMemory` and
  `LocalStorageSignInConnectorMemory` are exported; `GSAuthProviders` takes an
  optional `signInConnectorMemory`.
- 7a6b30e: Remove Kratix support. Kratix is an unused internal-developer-platform tool being removed org-wide (refs giantswarm/giantswarm#36422). This drops the Kratix status entity card, the Kratix resources entity content tab, the `entityKratixResourcesContent` route, the `isEntityKratixResource` entity helper, the `kratix` components directory (`ResourceRequestsTable`, `ResourceRequestStatus`), and the now-unused `useResourceRequests` / `useResourceRequestStatusDetails` hooks.
- fd05081: Templates mint their cluster tokens when the person selects Create instead of while the form is filled, when they could expire before submit. `GSScaffolderApiClient.scaffold` mints them for every caller, once per installation, for the `GSOIDCToken` fields in the form as submitted (including array items and the selected `oneOf`/`anyOf` option), and routes the task to the installation of the first such field. It now takes `kubernetesApi` and `kubernetesAuthProvidersApi`. A token that fails for any reason other than a sign-in is left out as before. A sign-in that did not complete stops the submit with the new `TemplateSignInError` once every sign-in it asked for has settled. New export `useStartTemplateTask` starts a template's task and reports the new `Scaffolder.taskStarted` event. `ClusterTokenError`, `isSessionExpiredError` and the new `isSignInDeclinedError` are exported from `@giantswarm/backstage-plugin-kubernetes-react`. When Create fails, the template wizard keeps the entries, disables Create while a submit is under way, and shows on the review step an alert that tells an expired session from a declined sign-in.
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

- 9fab6b1: Uninstall an app from its deployment page. The page header gets an **Uninstall** button next to **Edit**, which confirms and then deletes the `HelmRelease` through the Kubernetes proxy as the signed-in user, so the apiserver decides. The chart's `OCIRepository` goes with it when the deployment owns it (same name and namespace as the release, the shape the deploy flow creates); a source under any other name may feed other releases and stays. The `valuesFrom` ConfigMaps and Secrets stay, and the dialog says so. The button is withheld when a Flux `Kustomization`, a parent Helm release or another tool owns the deployment, because the reconciler would re-create it, and when a `SelfSubjectAccessReview` says the user may not delete it.
- e6ced92: Usage Overview: the Gateway health strip gains **Tokens per second**, the
  platform's output speed over the window.

  It comes from `agentgateway_gen_ai_server_time_per_output_token`, now registered
  in the central metric registry and exported from the gs plugin. The histogram
  observes one value per streamed call — that call's own mean seconds per output
  token — and the query inverts the **median** of those values. Not the mean,
  which is unweighted by reply length: a reply that emitted three tokens after a
  long wait is seconds per token, and a handful of those pulled `graveler`'s
  63 tok/s median down to a reported 2 tok/s.

  Call duration already on the strip is the whole model call, so a long answer
  reads as a slow one; this is the figure that separates the two. It is printed
  to two significant figures, because the gateway's buckets are coarse enough
  that a third digit would be invented, and a platform slower than a token a
  second reads `<1/s` rather than `0/s`. It covers the
  streamed calls only: a reply asked for in one piece observes no per-token time,
  and an installation where nothing streams shows `—` rather than a zero.

  The comments and docs saying the gateway's streaming histograms are
  permanently empty, and that its metrics carry no `user` label, are corrected —
  both claims are false against agentgateway 2.0.0 on `gazelle`. No view breaks
  usage down per user yet.

  Every stat on the Overview — the cost totals and the gateway health strip —
  also gains an info affordance next to its label that says how the figure is
  arrived at: which window, which subset of the traffic, mean or median. `Stat`
  in `ui-react` takes an optional `hint` for it, rendered as a focusable button
  with a bui tooltip rather than a `title`, so the explanation is reachable by
  keyboard.

- 103014c: The Version History card and tab list only stable releases by default. A "Show all" switch brings back release candidates and dev builds. Stable means a semantic version without a pre-release part (`isStableVersion` in `gs-common`).

  The backend parses and compares versions with `@giantswarm/semver-ts` instead of npm `semver`, so tags are read the way Flux reads them (Masterminds/semver): `sortVersions` in `gs-node` now also drops tags that are no version, and accepts incomplete ones such as `1.2`. GitHub release tags in the app readiness check are still parsed strictly, so a date-named release is not mistaken for a version.

  `ContainerRegistryService.getTags` without a `limit` now follows the registry's pagination (`Link: rel="next"`), so the version history lists every tag instead of the 100 most recent ones ACR returns on its first page. With a `limit` it stops once it holds that many tags, which for the catalog processors' limit of 500 is a single request. The OCI path now honours `limit` and asks for pages of 1000 tags, as the ACR path asks for 999.

### Patch Changes

- 6c096fb: Add the agent detail page. Clicking an agent in the list now opens
  `/agent-platform/agents/<installation>/<namespace>/<name>` — all three segments,
  because an `Agent` name is only unique within a namespace on one installation.

  **Read-only.** Editing an agent means changing the values its HelmRelease renders
  from, and deleting one must remove only that release and never the `OCIRepository` a
  namespace's agents share — so neither is a menu item yet, and neither is "Launch
  session".

  Two columns from `lg` up, one below: the **status card takes a third of the width,
  beside the configuration**, and everything under that row spans the full width.
  Status is the one section that does not want the whole page — a rejected spec's
  admission-webhook message is several hundred words of prose, and across a full-width
  card it runs to line lengths nobody can follow. The sections below it do use the
  width: three skill cards per row, four columns in the sessions table.

  The page has seven sections:

  - **Header** — avatar, display name, derived readiness, technical name,
    installation/namespace, creation age, description. A kebab in the shared plugin
    header opens a **manifest dialog** with the Agent CR as read-only YAML, minus
    `metadata.managedFields` (server-side-apply bookkeeping, and the bulk of a
    reconciled Agent) and the `last-applied-configuration` annotation. That dialog is
    the escape hatch for what the page does not surface — `deployment`, `sandbox`,
    `a2aConfig`, labels.
  - **GitOps** — the shared `GitOpsCard`, but only when the agent's desired state
    really is in Git.
  - **Status** — readiness, the controller's explanation, an `UnsupportedFeatures`
    warning when present, a note naming both generations when the status is stale, and
    every condition verbatim. This is what makes a broken agent debuggable without
    `kubectl`, so it leads the page rather than following the configuration.
  - **Configuration** — type, model, installation, namespace, created, the owning
    HelmRelease (linked to its deployment page, where the release's Flux status already
    lives), and the MCP-server and agent tool references. A Muster gateway reference
    links to muster's Tool Explorer with the installation preselected.
  - **System prompt** — copyable. An unset value says so explicitly: the agent still
    has a prompt, just not one configured here.
  - **Skills** — the same card grid the create flow's picker uses, so an agent's
    skills look like the things that were picked, plus the `ref` each is pinned to
    (the picker has no equivalent: it always reads a repo's default branch). Via a new
    read-only `StaticCard` sharing the picker's card shell — deliberately not a
    `SelectableCard` with the indicator hidden, since a `role="checkbox"` button that
    does nothing is announced as operable and invites a click with no effect.
  - **Recent sessions** — the newest few, over a single-installation query sharing the
    Sessions tab's cache key.

  Decisions worth knowing:

  - **No stats strip.** The prototype's sessions all-time / sessions 30d / success rate
    have no data behind them: kagent keeps no per-agent counters and scopes its session
    list to the caller, so each would be a number invented from one person's history —
    wrong by orders of magnitude on a shared agent. Creation age moved into the header
    instead. The sessions section says whose sessions they are, and switches wording on
    an installation whose kagent is not user-scoped rather than claiming ownership it
    cannot.
  - **The agent is fetched directly**, not read out of the list's provider, so a deep
    link works without the list having loaded. It polls on the same two tiers as the
    list (`isAgentConverging` is now shared): 5 s while converging, 60 s once settled or
    durably broken.
  - **The model is read by name in the agent's own namespace**, not through the
    cluster-wide `ModelConfigsProvider` list, which is admin-only — reusing it would
    deny a non-admin the model name on a page they can otherwise read in full. A failed
    read falls back to the bare reference, never to "no model".
  - **A missing agent is a not-found state, not an error**, and the copy covers the
    case where kagent simply isn't installed on that installation.
  - **Rows link with a real anchor** on the agent name as well as a whole-row click, so
    cmd- and middle-click open a new tab and keyboard users have something focusable.
    Not `rowConfig.getHref`: `BUIProvider` is not mounted in this app, so react-aria's
    `RouterProvider` is inactive and a bui `href` would trigger a full page reload. The
    `stopRowPress` guard that keeps both affordances from firing on one click is now
    shared between the agents and sessions tables.

  **GitOps provenance is de-duplicated.** `readProvenance` / `isGitOpsManaged` /
  `provenanceReleaseId` (previously in `muster`) and `isManagedByFlux` with the
  Kustomization label readers (previously in `flux-react`) now live in one module in
  `kubernetes-react`, alongside new `getHelmReleaseName`/`getHelmReleaseNamespace`.
  `flux-react` and `muster` re-export from it, so their public APIs are unchanged.

  The distinction mattered here: `isManagedByFlux` is **false** for a kagent `Agent`,
  which is rendered by a Helm chart and so carries `helm.toolkit.fluxcd.io/*` rather
  than Kustomization labels. `GitOpsCard` therefore gained a hop — with no
  Kustomization label of its own it resolves the owning `HelmRelease` and follows
  _its_ labels to the Kustomization and GitRepository — and now takes any `KubeObject`
  as `resource` instead of an `App`/`HelmRelease` as `deployment`.

  It also stops equating "reconciled by Flux" with "GitOps-managed": where that chain
  ends without a Kustomization it now renders **nothing**. An agent created through
  this plugin is exactly that case, since the create flow applies its `HelmRelease` and
  `OCIRepository` through the scaffolder — Flux reconciles the agent, but no file in
  Git describes it, and saying otherwise sends the reader looking for something that
  does not exist. The "Deployed by" row remains, and is the whole truth for such an
  agent. The gs cluster and deployment pages gate on `isManagedByFlux` and so always
  have a Kustomization already; their behaviour is unchanged.

  **New in `ui-react`: `SimpleAccordion`** — one collapsible section, carrying the
  bottom padding bui's accordion trigger lacks, so an expanded header does not sit
  flush against its panel. Four places had composed bui's accordion primitives
  directly and fixed that locally in three different ways — one of them with a
  selector scoped to the trigger element rather than the button that actually carries
  `aria-expanded`, so it matched nothing. `useSimpleAccordionStyles` exposes the rule
  on its own, for cases needing controlled or exclusive expansion.

  gs's own `SimpleAccordion` is removed in favour of this one — its two call sites
  (the cluster access card and the workload details pane) import from `ui-react`
  directly and gain the spacing they never had. `plans`' `MergedTab`,
  agent-platform's `TimelineEntry` and muster's `DisclosureAccordion` still carry
  their own copies of the fix and could adopt it.

  **New in `ui-react`: `ConditionsList`** — a bui renderer for a resource's status
  conditions. One collapsible entry per condition with its type, satisfaction, relative
  transition time, reason and message; newest transition first, and the first failing
  condition expanded, because that is the one the reader came for. Takes an `isFailing`
  override for abnormal-true conditions (`Stalled`, `UnsupportedFeatures`), where
  `status: True` is the bad news.

- 5859267: Agents list: the agent name gets most of the width, a search field filters by
  name, description and installation, and the intro line above the table is gone.
  A status that needs explaining carries an info icon whose tooltip gives the
  reason, now the unresolved reference itself (e.g. a missing ModelConfig) rather
  than "blocked by ResolvedRefs"; the "on kagent" line under every status is
  dropped. The Installation column is left out when the list comes from one
  installation, Namespace while every agent shares one, and "No tools" reads as
  an absence. A pinned installation without kagent says so with a link to the
  Installations page, and "New agent" is disabled there.

  ui-react adds `InfoHint`, the info icon with a tooltip that `Stat` already
  used. The installation scope selector lists the home installation first and
  the rest by name instead of reshuffling as installations answer, and the gs
  plugin exposes its Installations page as the `installationsPage` route.

- 85b1ac8: Query only confirmed-healthy installations for the Agent Platform fleet lists,
  and stop flagging kagent-absent clusters as read failures.

  - `agent-platform`: `useReachableInstallations` now treats only `healthy` (not
    `connecting`) cluster-access state as reachable, so the agents list and the
    create-flow installation select no longer query or flag known-degraded /
    unreachable installations (the list stops churning wide-then-narrow on load).
    The "couldn't read" card is refined to `errored ∩ currently-healthy`.
  - `agent-platform`: a `404` — the `kagent.dev` API group isn't installed on an
    otherwise-reachable cluster — is treated as a successful empty read. Such an
    installation contributes zero Agents / ModelConfigs and is no longer surfaced
    as "couldn't read"; only `403` (forbidden) and unreachable clusters are
    flagged. Applies to both the agents list and the create flow.
  - `kubernetes-react`: add `isNotFoundError(errorInfo)` to classify a 404
    list/get error, distinct from a 403 or a transport failure.
  - `gs`: raise the cluster-access probe timeout from 2s to 5s so slow-but-healthy
    clusters aren't transiently flagged degraded during load spikes.

- 2d1f914: Explain unpriced models against agentgateway's built-in price catalogue. The gateway prices from the catalogue its release ships, with the platform's `llmRouting.modelCatalog` as an overlay on top (giantswarm/giantswarm#37975). The "Models with no usable price" card and the lookup-status metric description now say a model is `Missing` when neither prices it, and that the fix is a gateway release that prices it or an overlay entry.
- 9312feb: The agent page's Technical details drop the Resource card's "Copy system
  prompt" button, show the agent's namespace and name as two facts, Namespace
  and Name, and link each skill version to its skill's page. The model and
  connector pages' Technical details split their resources the same way; a
  reference in the agent's own namespace (its ModelConfig, a sub-agent, the
  HelmRelease behind it) is named alone. The Configuration card's "See tools" is
  bui's link.

  Every git SHA the portal shows is 7 characters, a digest 12, with the full
  value as its title and a copy button on touch screens: skill pins and
  versions, agent revisions, workspace heads, Flux revisions and digests,
  branch-build versions, the release footer, scaffold and revert commits, and
  the backend's messages.

  New in `gs-common`: `shortSha`, re-exported by `ui-react`. New in `ui-react`:
  `CommitSha` and `namespacedNameFacts`.

- aad1e93: Show the Kubernetes version, the provider and the location of an AKS cluster.

  The cluster details page showed "n/a" for the Kubernetes version and the
  provider of a cluster created with `cluster-aks`, and the clusters list left
  the same columns empty. Three gaps caused this: the `cluster-aks` app label
  was not mapped to a provider; the `AzureASOManagedControlPlane` a CAPZ managed
  cluster references had no model, so the version was never read; and the
  `AzureASOManagedCluster` infrastructure kind was unknown to the location
  lookup.

  The About card and the clusters list now read the version from the
  `AzureASOManagedControlPlane`, the location from the `AzureASOManagedCluster`,
  and show the Azure provider for `cluster-aks` clusters. A control plane kind
  that still has no model (an EKS cluster's `AWSManagedControlPlane`) is left
  alone as before: no request, no error, version not available.

- 9c0ba49: Report meaningful portal actions through Backstage's analytics API: a new
  `analytics-react` library with the typed event list and `useTrackedMutation`.
  Creating an agent (`AgentPlatform.agentCreated`), starting a session
  (`AgentPlatform.sessionStarted`) and registering an MCP server
  (`Muster.mcpServerAdded`) are tracked; every other write opts out explicitly.
- 4c69b72: A provider's sign-in cookie is changed by one request at a time, across the portal's tabs: concurrent refreshes near a token's expiry no longer refuse each other's rotated cookie and end the session with a Login Required dialog.
- 9dcfef0: A deployment's automatic upgrades ("None", "Patch", "Minor and patch", "Any") are read from its OCIRepository reference the way Flux reads it: a digest pins the version, a semver range takes precedence over a tag, and the range is evaluated from the version Flux currently resolves it to. Bounded ranges were misread: `>=1.2.3 <2.0.0` and `>=1.2.0, <1.3.0` showed "Any", `1.2.3 - 1.4.0` showed "None". Ranges with gaps (`>=1.2.3, !=2.0.0`, `~1.2.3 || ~1.4.0`) are read by whether any higher version is admitted. The edit form's chart version follows the same precedence: the current version, else the lowest version the range admits.
- 464f5ad: Migrate the cluster and deployment pages to a single BUI `PluginHeader`.

  - Replace the classic `<Page>`/`<Header>` (blue banner) on the cluster and
    deployment list and detail pages with the BUI `PluginHeader`, and suppress the
    app-shell header (`noHeader`) so the two headers no longer stack.
  - Detail-page tabs move from the classic `RoutedTabs` strip to BUI tabs rendered
    in the plugin header (via a shared `useLayoutTabs` hook), matching the muster
    and flux sections.
  - Header actions are now BUI buttons: the new `AIChatButtonBui` variant and a
    BUI-converted "Edit deployment" button. The troubleshoot state uses BUI's
    `destructive` styling.
  - The dropped header "type" line and the cluster description subtitle now live in
    the respective "About" cards.

  `ai-chat-react` gains a new exported `AIChatButtonBui` component for use in BUI
  contexts; the existing Material UI `AIChatButton` is unchanged.

- ea12ebb: Stop the cluster details page from fetching a `KubeadmControlPlane` for
  clusters that do not have one.

  The About card resolved every cluster's `spec.controlPlaneRef` by name only
  and always requested it from the `kubeadmcontrolplanes` endpoint. For a
  managed control plane — an AKS cluster references an
  `AzureASOManagedControlPlane`, an EKS cluster an `AWSManagedControlPlane` —
  that request can only 404, and the page showed an error banner
  (`Failed to fetch resources from <installation> at
/apis/controlplane.cluster.x-k8s.io/v1beta2/namespaces/<ns>/kubeadmcontrolplanes/<name>/.
Reason: .`) for a perfectly healthy cluster.

  The card now checks the ref's kind and API group first, with
  `ControlPlane.matchesRef` — the same match `findResourceByRef` uses. When
  the ref is not a `KubeadmControlPlane`, the query is disabled, no error is
  shown, and the Kubernetes version reads "not available" until the portal
  learns to read managed control planes.

- 158457a: Render the cluster About card for a Cluster without a control plane
  reference.

  A Cluster that has no `spec.controlPlaneRef` yet — one still being created, or
  an imported one — made the card throw `There is no control plane reference
defined in the cluster resource.`, and the cluster overview showed an error in
  its place. The card now renders, and only the Kubernetes version reads "n/a".

  `ClusterSwitch` passes the infrastructure reference it checked to what it
  renders, so the AWS account and AWS/Azure location fields take it as a
  required prop instead of looking it up again and throwing when it is missing.
  The AWS account field also no longer shows an `AWSClusterRoleIdentity` error
  or incompatibility cached for another cluster when this cluster's identity is
  of another kind.

  In kubernetes-react, `useResource` and `useResources` no longer report API
  version issues to Sentry while disabled; those come from discovery another
  caller cached, and that caller reports them. `useResource` without a name is
  disabled: the request would otherwise go to the list's path, and the list
  would be read as if it were one resource.

- d0bf6da: Fix a grey-flicker regression in the sidebar Cluster access widget: muting or
  un-muting one installation reset every other installation's dot back to
  "connecting" (grey) until it re-probed. The connector re-runs its probe effect
  on every muted-set change and was re-seeding all installations to `connecting`
  each time; it now seeds only installations not already tracked, so
  already-resolved (healthy/degraded) clusters keep their state when another
  installation is toggled.
- c3409fb: Make the "Cluster access" sidebar widget cleaner and cover non-broker installations.

  - Compacted the popover: the header now shows a problem-first count summary
    ("1 degraded · 4 healthy", or "All N healthy" when nothing needs attention)
    instead of a single worst-state word, and each installation is a single-line
    row. Healthy/connecting rows drop the redundant status label, while degraded
    and session-expired rows show the reason left-aligned next to the name so the
    list is easy to scan.
  - Surfaced non-broker installations (per-cluster OIDC popup logins), which were
    previously invisible because only broker-covered installations are probed.
    They can't be probed proactively without triggering a login popup, so the
    connector now mirrors their auth session state: an installation appears while
    the user is signed in and drops off on sign-out. Adds a `remove` method to the
    cluster-access status store to support this.

- 9fd228e: Cluster access: a token broker that answers 503 (`temporarily_unavailable`, `service_unavailable` or an empty body) is reported as `broker_unavailable` -- "Token broker is briefly unavailable" in the cluster-access status -- and logged as `Cluster token exchange failed: token broker temporarily unavailable`, apart from the broker's genuine rejections (`exchange_failed`). A broker outage hits every installation at once and clears by itself; it was reported as a rejected exchange for each of them.
- 4c4b507: The cluster details page no longer shows an Alerts link by default. It pointed at Grafana's alerting page in the Giant Swarm organization, which customers can't open. An instance that wants the link configures it in `gs.clusterDetails.resources`.
- 4bcdf2e: Degrade the Clusters page gracefully on installations without Cluster API.

  A standalone installation with the Clusters page enabled doesn't serve
  `cluster.x-k8s.io` at all. That 404 is now rendered as an empty cluster list
  instead of a permanent error banner, and the sidebar cluster-access status
  treats it as healthy (the apiserver answered authoritatively) instead of
  degraded. Companion to the Deployments-pages change from #2169.

- 86eec55: Add a reusable `CodeBlock` component (`ui-react`) that renders a code block with
  a copy-to-clipboard button, and migrate the `gs` plugin's code blocks to it.

  The copy button is now correctly aligned to the top-right of its code field
  (removing the previous negative-margin workaround), uses a neutral bui
  `ButtonIcon` (`tertiary` variant) instead of the oversized primary-colored
  `CopyTextButton`, and shows a text-sized icon with a "Copy"/"Copied" tooltip and
  check-icon feedback. This fixes the displaced copy button in the "Kubernetes API
  access" and "SSH access" cluster detail boxes.

- 23bfca0: Consolidate the duplicate `ContentRow` components onto the shared `ui-react`
  library.

  - `ui-react`: `ContentRow` now renders bui (`@backstage/ui` `Flex`/`Text`)
    instead of MUI v4, and adopts the proven stacked layout (bold title above its
    value). This fixes the previous inline variant, whose title and value touched
    because it had no gap/separator.
  - `gs`: the `components/UI/ContentRow` duplicate is removed; the `UI` barrel and
    its consumers now re-export/import `ContentRow` from
    `@giantswarm/backstage-plugin-ui-react`.

- 13225d7: The Deployments page scopes its Mimir workload queries to the clusters it
  shows — the one cluster of a cluster's deployments tab, otherwise each
  installation's management cluster and the target clusters of its Apps and
  HelmReleases — instead of aggregating over every cluster of the installation,
  which timed Mimir out under load. Every Mimir query now retries at most once
  (and never after a 401, 403 or 404), so a slow Mimir no longer multiplies one
  timeout into four logged failures.
- 87b1c2e: Degrade gracefully when an installation does not serve an optional API group.

  Standalone installations legitimately run without app-platform
  (`application.giantswarm.io`) or kustomize-controller
  (`kustomize.toolkit.fluxcd.io`). Previously a 404 on API group discovery was
  surfaced as a permanent red error banner on the Deployments pages
  ("Failed to discover API group … Reason: .") and a fallback list query was
  sent that could only 404 again.

  - API version discovery now treats a 404 on `/apis/{group}` as absence: no
    GVK is resolved for that cluster, so no list query is started and the
    resource set is simply empty. The `NotFoundError` remains visible in the
    hook's errors, so callers can still distinguish "not installed" from
    "couldn't read".
  - The Deployments data provider and the Flux "blocked by" card no longer
    report `NotFoundError` through the error banner.
  - Discovery error messages now fall back to the HTTP status code when the
    response carries no reason phrase (HTTP/2), instead of ending in
    "Reason: .".

- 3dbde6e: Stop the Deployments pages from crashing when the Clusters page is disabled.

  With `page:gs/deployments` enabled but `page:gs/clusters` disabled in
  `app.extensions`, the clusters routes are never registered and `useRouteRef`
  returns `undefined`. Four call sites asserted the result non-null and crashed
  the page with `TypeError: t is not a function` when calling it:

  - the Cluster column and the Name column in `DeploymentsTable`
  - the Installation link in `DeploymentAboutCard`
  - the shared `ClusterLink` component (used by the deployment About card and
    the workload details pane)

  These now degrade gracefully: when the target page's route is not registered,
  the cluster (or deployment) is rendered as plain text instead of a link.

- 6822ed1: Stop racing resource requests against API discovery, and render a "Cluster not
  found" state on the cluster details page.

  During the persisted-cache restore window, enabled queries report fetchStatus
  'idle', which the discovery-settled check mistook for "settled": a fallback
  GVK was resolved for one render and the resource request fired alongside
  discovery. On installations that don't serve the API group at all (standalone
  installations without Cluster API or app-platform) that raced request is a
  guaranteed 404 whose error sticks in the query cache even after discovery
  correctly resolves no GVK — the cluster details page rendered it as a
  permanent error banner. Discovery now only counts as settled once its queries
  have produced a result, and the cluster details page shows a "Cluster not
  found" empty state instead of an error when neither the Cluster nor the
  cluster App exists.

- b4dc429: The Flux UI shows the Flux Operator's resources: FluxInstance, ResourceSet,
  ResourceSetInputProvider and FluxReport (`fluxcd.controlplane.io/v1`). They are
  listed, have a details panel with their spec and status, and can be reconciled,
  suspended and resumed (FluxReport excepted, which the operator regenerates).

  The tree descends into the inventory of a ResourceSet or FluxInstance as it does
  into a Kustomization's, so the objects a ResourceSet renders nest under it and a
  FluxInstance is the root above the Kustomization it syncs. The default "Flux"
  view keeps the operator kinds, and the details panel names a resource's parent
  by kind ("Parent ResourceSet"). A ResourceSet's panel lists its input providers
  and dependencies, a provider's panel the ResourceSets using it, and a
  FluxInstance's panel its sync source and FluxReport.

  `kubernetes-react` adds the resource classes on a `FluxOperatorObject` base,
  which suspends through the `fluxcd.controlplane.io/reconcile` annotation instead
  of `spec.suspend` (`FluxObject.getSuspendPatch`) and, like the operator's own
  UI, records the signed-in user in `fluxcd.controlplane.io/suspendedBy` (cleared
  on resume), and a `matchesLabelSelector` helper. `@giantswarm/k8s-types` moves to v0.9.0, whose App types mark nullable
  fields as such.

- 66ac70b: The frontend parses and compares versions with `@giantswarm/semver-ts` instead of npm `semver`, like the backend: `semverCompareSort`, the version filters on the Clusters and Deployments pages, the chart tag and release pickers, and the version label. Versions are read the way Flux reads them, so an incomplete version such as `1.3` now sorts as 1.3.0 instead of after every other version, and the cluster version filters no longer throw on a value that is no version. The version label shows a version as written, without a leading `v` and build metadata. The unused `compare` helper in `gs` is removed.

  `semverCompareSort` takes a `descending` option that sorts newest first and still puts items without a version last, and it parses each value once per comparator.

- 6720990: The deployment page's About card and Edit button agree on the automatic upgrades mode: a range that admits exactly a fixed mode's upgrades from the current version, such as `>=5.12.0 <6.0.0` or `>=0.2.0 <1.0.0`, pre-fills the edit template with that mode instead of a custom version range.
- cfb48ae: The deployment page's Edit button keeps the custom version range for a range with a pre-release floor and a plain upper bound, such as `>=1.0.0-0 <3.0.0`, which admits the bound's pre-releases that the fixed modes' ranges do not; and it pre-fills the fixed mode again for a deployment whose current version has a `v` prefix.
- d14ebda: The Cluster access popover opens above its sidebar item in the mobile sidebar,
  where the item is a full-width row in the Menu, instead of to the item's right.
- 0811b1e: Cluster page: a cluster installed by a Flux HelmRelease, as every cluster cluster-manager creates is, opens its Overview instead of an `apps.application.giantswarm.io … not found` error. Where a cluster has no App, the page reads the HelmRelease of the same name in its namespace: an **Installed by** card on the Overview shows its name (linked to its deployment page), chart, version, status and, while it is not ready, its Ready message; the GitOps card reads it; and while its Cluster does not exist yet, the page shows the release's conditions as it shows the App's status today. An App-based cluster's page is unchanged.
- e807fa6: The README and SOUL entity cards use the shared `CollapsibleMarkdownCard` from
  ui-react; their "Show full …" toggle now reports whether it is expanded to
  assistive technology.
- b79cf20: Drop the custom catalog entity-page header in favour of the upstream Backstage
  UI header.

  Backstage v1.53.0 ships the BUI entity-page header, so the entity page now
  renders the upstream header for every entity. The GS custom header
  (`EntityHeaderBlueprint` wiring plus the `CustomEntityHeader` reimplementation
  and the DOM-injected `EntityHeaderIcon`) has been removed. This gives a
  consistent header across all entities and keeps the upstream context menu
  (Copy URL / Inspect / Unregister) intact. The former GS header icon is dropped;
  the icon still appears next to the entity name in catalog tables and entity ref
  links via the custom entity presentation renderer.

- 104d1bc: Deployment page: the **Edit** button pre-fills the edit template's custom version range mode with the OCIRepository's `spec.ref.semver` when the fixed modes would not write that range back as it is (`~`, `^` or `>=` followed by the chart version, with a `-0` floor for pre-releases). A range with an upper bound (`>=1.0.0 <3.0.0`) or a pre-release floor below the current version (`>=0.0.0-0`) now survives an unchanged edit.
- 5e54675: Stop a single-cluster Kubernetes proxy read from being serialized behind the whole-fleet cluster-access warm-up, which made CRD-backed pages (e.g. the muster dashboard) show a multi-second spinner on a cold first load.

  The headless `ClusterAccessConnector` proactively mints a cluster token and probes `/version` for every broker-covered installation on app load. Those probes shared the `KubernetesClient` concurrency lane with the page's own single-cluster read and were enqueued first, so the foreground read waited for the warm-up to drain (~9s on a 23-cluster fleet, with an unreachable cluster holding a slot for the full 10s default timeout).

  - `KubernetesClient.proxy` now serves foreground (page) reads ahead of background warm-up probes when a concurrency slot frees, so a single-cluster read is no longer queued behind the whole-fleet warm-up.
  - `KubernetesClient.proxy` accepts a per-request `timeoutMs` override; the cluster-access `/version` probe uses a short (2s) timeout so an unreachable cluster releases its slot quickly instead of dominating the tail.

- 0d6360e: The installation scope keeps the router state when it writes `?installation=` into the URL. Dropping it lost the first message of an Agent Platform session started from an agent's page: the session page opened without it, and the agent never got the prompt.
- faaf78e: The installation inventory reports `isProbing` while any installation's cluster-access probe is still `connecting`, even when that installation's inventory answer is already cached from an earlier visit. Such an installation is not listed by `installationsWith` yet (it is not `healthy`), so the Agent Platform tabs had nothing to query for it _for now_ and read that as nothing to load: pinned to an installation other than the home, a cold reload showed "No agents found." for the seconds until its `/version` probe answered. They now keep their loading state until it settles.
- 0d6d9f3: Deployment page: **Auto-upgrade** reads the OCIRepository's `spec.ref.semverFilter` and whether its `spec.ref.semver` admits pre-releases along with the range. The release stages of the SemVer automatic upgrades guide show as "Dev builds only", "Release candidates only" and "Release candidates or stable" instead of "Any", a stage whose range admits no pre-release is flagged, any other filter shows as its regular expression, and a pre-release range without a filter reads "Any, including pre-releases". The **Edit** button passes the filter and the pre-release admission to the edit template with the mode and the chart version.
- 6e1050e: Submitting a template after the portal's sign-in expired and declining the
  sign-in it asks for shows "Your sign-in expired" on the review step, with the
  entries kept, instead of "Couldn't start the template". The sign-in asked for
  first is the portal's own, for the template read before the cluster tokens are
  minted, and `scaffold` now reports it like a sign-in a cluster token needs.
- 0edc1c4: An installation the token broker does not cover is no longer exchanged at
  muster. With `gs.clusterTokenBroker.tokenUrl` set, the portal minted a cluster
  token through muster for every installation but the main one, including those
  without `clusterTokenAudience`, which muster can only refuse with
  `invalid_target`: a warning in the backend log and in Sentry on every access,
  and a degraded cluster in the sidebar. Only a covered installation
  (`clusterTokenAudience`, or a Dex target) takes the silent broker path now; an
  uncovered one keeps its own entry on the provider settings page, as it already
  did. An `invalid_target` for a covered installation is a registration gap in
  muster and still logs at `warn`.
- e5bd97a: The Installations page shows every installation's versions again. The backend reads only the installations it can read as the signed-in person (the main installation, the ones the cluster token broker covers, the ones the Kubernetes plugin authenticates to itself) within one 15-second deadline per installation, and leaves the others (their own OIDC sign-in, a `backendUrl` override) to the browser, as before. An expired session shows "Not signed in", a failed read a short status with the details on hover, and the answer is no longer persisted to the browser's storage, where the next person to sign in on the same browser saw it. The subject token header and the endpoint's types live in `gs-common`.
- 381d16d: The Installations page reads the Kubernetes version and release of every management cluster in one request (`GET /api/gs/installations/versions`): the backend asks all installations at once as the signed-in person and keeps each answer for five minutes, so both columns fill together within the slowest installation's answer instead of one queued request after another.
- ea5fd6f: The Installations page's management cluster versions never open the Login
  Required dialog on a background refetch: without a user gesture the query asks
  the main login optionally, and after the portal session expired the page shows
  its installations as "Not signed in" instead of a sign-in popup.
- 2b79a0c: Dropdowns over environments, clusters, repositories, serving targets, presets
  and nodes now offer type-ahead search once they list more than eight options,
  and stay plain lists at eight or fewer. This covers the environment pickers of
  the new-agent and new-model flows, the add-backend and add-GPU-node-pool
  dialogs (environment, cluster and _I want to serve_), the serve, pull and
  download dialogs (target, preset or model, serving preset and target node),
  the add-skill repository picker, and the Agent Platform installation scope
  selector. The gs `InstallationScopeSelect` offers it only where the caller opts
  in with the new `searchable` prop (off by default, a plain select as before);
  the Agent Platform's scope controls pass it.
- 4114dde: A page whose first read failed no longer says "No items" while the retry
  waits for the tab to come back to the foreground: it shows its loading state
  until the retry answers, then the data or the error. `isAwaitingData` in
  `ui-react` is the shared check (no data yet, fetching or waiting to retry),
  used in place of react-query's `isLoading`, which is false while a retry is
  paused.
- 32f7b03: The Login Required dialog's `data-login-requested-by` names every caller that may open it: the Kubernetes token, the stored settings, the GitHub grant, the Installations version columns and the plugins that forward the main login's ID token, beside the portal fetch and the cluster-token mint.
- 731296e: A footnote reference in a template's description, a scaffolder step's note and
  an installation's non-standard access docs jumps to its footnote: they render
  through `GSMarkdownContent`. `GSMarkdownContent` takes a `linkTarget`, the
  target of links out of the document; a footnote's links stay in the page.
- 87b1c2e: Add a per-installation Mimir opt-out: `gs.installations.<name>.mimirEnabled`.

  `baseDomain` alone cannot signal that an installation runs the observability
  stack — standalone installations must set it for other features (e.g. agent
  avatars) while having no Mimir at `observability.<baseDomain>`, so every
  metrics-backed card rendered a permanent error there (e.g. "Workloads (error)"
  with an HTTP 406 from whatever answers that host).

  With `mimirEnabled: false` (default: true):

  - the frontend never sends Mimir queries for that installation,
  - the workload status summary renders a neutral "Workloads (unavailable)"
    state with "Workload metrics are not available on this installation.",
  - the metrics-only cards (Resource Usage, Hostnames and certificates) are
    hidden entirely,
  - the backend Mimir proxy refuses queries for the installation with a 404.

- 4b7522d: A portal tab left open past the Dex ID token's lifetime no longer sends muster
  an expired token. The portal session now expires with the ID token's own `exp`,
  so it is refreshed before the token lapses, or the person is asked to sign in
  again when the refresh fails. The muster client never forwards an expired ID
  token, and muster's "token has expired … re-authenticate" answer reads "Your
  session expired, sign in again." with the Sign in again action instead of the
  raw text. `idTokenExpiresAt` and `isIdTokenExpired` are new in gs-react.
- 610d01d: Every session-expired notice reads "Your session expired, sign in again.",
  from the one `SESSION_EXPIRED_MESSAGE` the kubernetes-react plugin exports; the
  Cluster access popover no longer says "Your session expired -- sign in again",
  and a rejected session reads "Your session was rejected, sign in again."
- c81464c: Give each plugin's persisted react-query cache its own localStorage key, with a
  size guard.

  The gs, flux and agent-platform `QueryClientProvider`s all persisted under the
  library's default key `REACT_QUERY_OFFLINE_CACHE`. Every client rehydrated the
  others' entries on restore and wrote them back on its next save, so the three
  caches merged into one blob — 4.9 MB on the Dev Portal, 3.6 MB of it flux
  Kustomization lists — against a per-origin localStorage budget of roughly 5 MB,
  where one quota error would have silently ended persistence for all of them.

  - `kubernetes-react`: new `createPluginQueryPersister({ key, throttleTime?, maxChars? })`.
    Writes under the plugin's key, removes the legacy shared blob, keeps the
    persisted copy under 2 MB by leaving out the oldest queries first
    (`trimPersistedClient`), retries a quota error with the client halved, and
    reads garbage under the key as "nothing persisted" instead of an error per
    mount (`deserializePersistedClient`). The rule from #2264 stands: a new data
    shape needs a new _query_ key, and what is iterated from the cache is guarded.
  - `gs` persists under `gs-react-query-cache`, `agent-platform` under
    `agent-platform-react-query-cache`, `flux` under `flux-react-query-cache`.
    The first load after the upgrade refetches once; reloads after that rehydrate
    as before.

- b9aff1b: Relative links in a chart's README card, and in a SOUL card, now point to the
  file in the source repository at the README's version, instead of to a
  Backstage page that does not exist. `GSMarkdownContent`, `CollapsibleMarkdown`
  and `CollapsibleMarkdownCard` take a new `sourceUrl` prop for this, and
  `createMarkdownLinkResolver` is exported.
- 564456f: Rename the deployment detail "Gateways" tab to "Routes" (route path
  `/routes`), and rename the underlying `DeploymentGateway` component to
  `DeploymentRoutes` to match.
- 389a40b: Revert `@apidevtools/json-schema-ref-parser` to v15. v16 resolves remote
  `$ref`s through Node-only dynamic imports (`undici`, `node:dns/promises`) that
  the frontend bundle cannot resolve, which failed the app build on every commit
  since the bump.
- ee7fe5a: Secret store picker: say why stores can't be listed (an API version the cluster
  doesn't serve, a refused or failed read) instead of `[object Object]`, show the
  field's description once stores load, and use the template's `title` and
  `description` when it sets them.
- fa4ae37: A deployment's automatic upgrades are read from semver ranges exactly as Flux reads them, for three more range shapes. A range with a bare wildcard behind an operator (`>*`, `!=*`) keeps its operator. A caret range with a wildcard or missing part (`^1`, `^1.2.x`) no longer admits a pre-release of its base version. A hyphen range with a wildcard end (`1.2.x - 1.4`, `* - 1.0`) is read as a range.
- aecc202: Explain and name every failed Kubernetes proxy request the same way.

  kubernetes-react now exports `k8sResponseError`, the helper its own reads and
  writes use, along with its two parts: `k8sResponseReason` (the Kubernetes
  `Status` message, the Backstage proxy's error message, or the HTTP status;
  `withStatus` keeps the status in front of a message) and
  `k8sErrorNameForStatus` (401 `UnauthorizedError`, 403 `ForbiddenError`, 404
  `NotFoundError`, 409 `ConflictError`).

  The three requests that built their own errors use it now:

  - The deployment picker (gs) warns when a `valuesFrom` ConfigMap or Secret
    could not be read, naming each one and why. Such a source used to look
    exactly like an empty one, so its values were silently missing from the
    configuration being edited.
  - The pod lists behind the Agent Platform's KServe serving view name a 401
    `UnauthorizedError`, so an expired token is no longer retried, and quote the
    apiserver's `Status` message.
  - The installation inventory probe (gs) quotes the apiserver's `Status`
    message after the HTTP status, e.g.
    `HTTP 403: forbidden: User "jane" cannot get path "/apis"`, instead of only
    the status. It keeps naming a 503 `ServiceUnavailableError`.

- f985210: `ClusterAccessStatusSidebarItem` renders on a portal without a main auth provider (`gs.authProvider` unset, for example the guest sign-in of a local start). It resolved the main auth API at render, which threw there and took the host's whole sidebar down; it now resolves it only for "Sign in again" and reports a failure through the error API.
- 5d7602c: Only offer an installation selection when there is an actual choice.

  - `agent-platform`: when several installations are configured but, once the
    fleet has settled, only one of them is usable (has models and agent-manager),
    the "Create an agent" installation card selects it and says where the agent
    runs instead of offering a one-option dropdown. The card now also explains
    installations whose muster server list couldn't be read and installations
    whose cluster access isn't healthy, instead of leaving them out silently.
  - `gs`: the `GSInstallationPicker` scaffolder field selects the only selectable
    installation, regardless of `autoSelectFirstValue`, and hides itself when it
    is the only allowed one. It waits for the installations' health checks before
    deciding, withdraws a selection that becomes disabled, and withdraws an
    automatic pick when the list widens again.

  `muster`: remove the "Add ad-hoc server" button and its create dialog from the
  MCP Servers page. "Register server" is now the single way to add an MCP server.
  stdio servers and non-default settings (`autoStart` off, a custom timeout, and
  so on) are no longer created from the portal; add those through GitOps. An
  existing server's settings can still be changed through its JSON edit dialog.
  User-facing copy no longer calls these servers "ad-hoc".

- 2b79a0c: An installation pin remembered from an earlier visit (`muster-installation` in
  localStorage) that names an installation the portal does not know is now
  forgotten once the installations config has loaded, and the Agent Platform
  section shows all installations. On a single-installation portal, which has no
  selector, any unknown pin (a deep link included) falls back to the one
  installation. Before, the pages went blank with nothing to click.
- a5ec0eb: Explain every figure in the stats strips with an info hint: the session detail
  and session usage totals, the muster dashboard, MCP usage and workflow run
  stats, and the bot PR queue. The workload details pane's replica counts now use
  the shared `Stat` component too, and the session detail and muster dashboard
  strips use the same spacing as the others.
- 0af6fea: Usage → Your sessions shows your actual model cost, as the gateway priced
  it, instead of an estimate: in the totals strip ("Cost", "All your model
  calls") and per agent. It covers every model call made as you, in your
  sessions or not, and the tooltips say so. Where it cannot be read (kagent
  names no one, the gateway records no user, none of your calls was priced, or
  Mimir is down), the page falls back to the estimate, labelled "Est. cost",
  with the reason. The description drops "Overview and Cost cover every user's
  model calls."

  The figure comes from a new route, `GET /api/agent-platform/usage/model-cost`,
  which takes the person from kagent (`GetCurrentUser`, with their own token)
  and builds the query itself, so no request can read anyone else's cost.
  `MimirService` and `mimirServiceRef` move from gs-backend to gs-node, the
  metric registry from gs to gs-common (`mimirMetrics.ts`, still re-exported
  by gs), and `counterIncrease` to agent-platform-common.

- Updated dependencies [1fba94a]
- Updated dependencies [2978657]
- Updated dependencies [6c096fb]
- Updated dependencies [5859267]
- Updated dependencies [d7b570d]
- Updated dependencies [e62dd24]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2494c9a]
- Updated dependencies [b0a1bd2]
- Updated dependencies [85b1ac8]
- Updated dependencies [c5b9c46]
- Updated dependencies [0c2f870]
- Updated dependencies [1a05f26]
- Updated dependencies [7a49e7f]
- Updated dependencies [9c53996]
- Updated dependencies [a036f84]
- Updated dependencies [2b79a0c]
- Updated dependencies [a776d8b]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [9c69597]
- Updated dependencies [5b5d408]
- Updated dependencies [57df63e]
- Updated dependencies [d6bec76]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [c4f3eca]
- Updated dependencies [fedd5d8]
- Updated dependencies [2b79a0c]
- Updated dependencies [d129ee1]
- Updated dependencies [2b94c2a]
- Updated dependencies [9312feb]
- Updated dependencies [a060513]
- Updated dependencies [1e1e0e3]
- Updated dependencies [2b79a0c]
- Updated dependencies [9c0ba49]
- Updated dependencies [281d787]
- Updated dependencies [21ae39b]
- Updated dependencies [ef01d42]
- Updated dependencies [9602074]
- Updated dependencies [464f5ad]
- Updated dependencies [2fa183d]
- Updated dependencies [9e00143]
- Updated dependencies [d87fd9d]
- Updated dependencies [aad1e93]
- Updated dependencies [2b79a0c]
- Updated dependencies [b63373b]
- Updated dependencies [2b79a0c]
- Updated dependencies [158457a]
- Updated dependencies [fd4dc77]
- Updated dependencies [67a32ef]
- Updated dependencies [f905068]
- Updated dependencies [86eec55]
- Updated dependencies [884bd42]
- Updated dependencies [23bfca0]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [87b1c2e]
- Updated dependencies [6822ed1]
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
- Updated dependencies [2c6f671]
- Updated dependencies [b431a04]
- Updated dependencies [e5bd97a]
- Updated dependencies [5c82125]
- Updated dependencies [b820660]
- Updated dependencies [871a9cb]
- Updated dependencies [c25dd0b]
- Updated dependencies [4f6d765]
- Updated dependencies [ea12ebb]
- Updated dependencies [2e425c5]
- Updated dependencies [322e58c]
- Updated dependencies [d19ad0c]
- Updated dependencies [61b4c34]
- Updated dependencies [b2c5996]
- Updated dependencies [2b79a0c]
- Updated dependencies [4114dde]
- Updated dependencies [731296e]
- Updated dependencies [56d8c05]
- Updated dependencies [ee2786b]
- Updated dependencies [ad90805]
- Updated dependencies [5b9c5f4]
- Updated dependencies [cfb83c6]
- Updated dependencies [846f143]
- Updated dependencies [94a61cb]
- Updated dependencies [7b63a47]
- Updated dependencies [4b7522d]
- Updated dependencies [c604256]
- Updated dependencies [6b3ac77]
- Updated dependencies [4aa60ba]
- Updated dependencies [b8afa37]
- Updated dependencies [8e3b668]
- Updated dependencies [bbb9406]
- Updated dependencies [9180429]
- Updated dependencies [12aaa8b]
- Updated dependencies [610d01d]
- Updated dependencies [ca6ffd8]
- Updated dependencies [398c4b1]
- Updated dependencies [22b2ad6]
- Updated dependencies [fd7799f]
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
- Updated dependencies [e8c6d73]
- Updated dependencies [2b79a0c]
- Updated dependencies [c81464c]
- Updated dependencies [b9aff1b]
- Updated dependencies [fd05081]
- Updated dependencies [b4a3dee]
- Updated dependencies [ebd7572]
- Updated dependencies [eb7ed35]
- Updated dependencies [69e07c8]
- Updated dependencies [eb2bbd1]
- Updated dependencies [aecc202]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [f205e33]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [ba553f1]
- Updated dependencies [eb337fb]
- Updated dependencies [14e878c]
- Updated dependencies [2b79a0c]
- Updated dependencies [14e878c]
- Updated dependencies [a2443de]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [b44a375]
- Updated dependencies [2b79a0c]
- Updated dependencies [1893681]
- Updated dependencies [f94930d]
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
- Updated dependencies [600a4c3]
- Updated dependencies [6079d5b]
- Updated dependencies [e6ced92]
- Updated dependencies [2b79a0c]
- Updated dependencies [103014c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [ca3ad93]
- Updated dependencies [af67bbf]
- Updated dependencies [b032f65]
- Updated dependencies [0388b0e]
- Updated dependencies [0af6fea]
- Updated dependencies [2b79a0c]
  - @giantswarm/backstage-plugin-kubernetes-react@1.0.0
  - @giantswarm/backstage-plugin-ui-react@0.9.0
  - @giantswarm/backstage-plugin-flux-react@0.15.0
  - @giantswarm/backstage-plugin-analytics-react@0.2.0
  - @giantswarm/backstage-plugin-gs-common@0.22.0
  - @giantswarm/backstage-plugin-platform-capabilities@0.1.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.6.0
  - @giantswarm/backstage-plugin-flux@0.10.0
  - @giantswarm/backstage-plugin-gs-react@0.1.0

## 0.70.0

### Minor Changes

- 3bcae7c: Cluster access is now established for every broker-covered installation on app load, independent of the current route, and the sidebar cluster-access status element is always visible (each installation starts in a new `connecting` state). Proxy requests — including broker token mints — are bounded by a global concurrency limit (`gs.kubernetes.proxyMaxConcurrency`, default 6) so the startup fan-out no longer overwhelms the broker and apiservers with a storm of simultaneous connections that intermittently time out before recovering.

### Patch Changes

- Updated dependencies [2ed9ab4]
  - @giantswarm/backstage-plugin-flux-react@0.14.2
  - @giantswarm/backstage-plugin-flux@0.9.2

## 0.69.0

### Minor Changes

- 865790a: Make broker-backed cluster auth broker-only and surface per-cluster access health in the sidebar.

  Broker-covered kubernetes providers no longer fall back to the cookie `/refresh` or open per-cluster login popups: `createSession`/`refreshSession` mint silently through the muster token broker and, on failure, throw a typed `ClusterTokenError` carrying the installation and a coarse `reason`. The auth backend's cluster-token route now returns that `reason` (`broker_unreachable`, `exchange_failed`, `subject_invalid`) alongside the error. When the main Dex session is gone the connector triggers the single main SSO login automatically (the only popup a broker-backed cluster ever causes).

  A new in-memory `ClusterAccessStatusApi` records per-installation access outcomes (healthy / degraded / session-expired), fed by both the broker token flow and the clusters list, and rendered by a `ClusterAccessStatusSidebarItem` connection-status element with a "Sign in again" action when the main session has expired.

  The clusters list now loads fleet-wide fail-fast: API discovery and list queries are enabled per cluster as each one settles, the k8s proxy bounds each request with a configurable timeout (`gs.kubernetes.proxyTimeoutMs`, default 10s), and the table renders as soon as the first installation resolves instead of freezing on a single unreachable management cluster.

### Patch Changes

- Updated dependencies [865790a]
  - @giantswarm/backstage-plugin-kubernetes-react@0.16.0
  - @giantswarm/backstage-plugin-flux@0.9.1
  - @giantswarm/backstage-plugin-flux-react@0.14.1

## 0.68.0

### Minor Changes

- 5b7e7ba: Mint per-management-cluster tokens silently through the muster token broker instead of per-cluster OAuth popups. The auth backend module gains an authenticated `POST /api/auth/cluster-token/:installation` route that exchanges the user's main Dex ID token (forwarded in the `gs-subject-token` header) for a short-lived cluster token via RFC 8693 token exchange against the broker configured in `gs.clusterTokenBroker`, cached per (user, installation) with expiry-aware re-exchange. The frontend kubernetes auth connectors try this silent path in `refreshSession` before the cookie-based refresh, so broker-covered clusters never open a login popup; the legacy popup remains as fallback when the broker is unreachable or a cluster is not migrated. Installations marked with `gs.installations.<name>.clusterTokenAudience` are considered fully covered and their entries disappear from the provider settings page, collapsing it to the single main login.

## 0.67.0

### Minor Changes

- 6aea60f: Migrate the Clusters, Deployments, Installations, Catalog, and Flux pages to the new frontend system page header (rendered automatically from the page blueprint's title and icon), replacing the classic `Header`/`PageWithHeader` from `@backstage/core-components`.
  - The Flux page's "List view" and "Tree view" are now sub-pages, rendered as tabs in the page header. `/flux` redirects to `/flux/list`; the tree view remains at `/flux/tree`.
  - BREAKING (`@giantswarm/backstage-plugin-flux-react`): the `FluxPageLayout` component has been removed. `FluxListFilterBlueprint` and `FluxTreeFilterBlueprint` extensions now attach to `sub-page:flux/list` and `sub-page:flux/tree` (input `filters`) instead of `page:flux`.
  - The page subtitles on the Clusters and Deployments pages have been dropped, as the new header does not support subtitles.
  - The catalog page title no longer includes the organization name (`organization.name` config); it is now just "Catalog". Installations can override it via app-config: `app.extensions` → `page:catalog` → `config.title`.
  - The `SupportButton` on the Catalog and Installations pages has been removed, as the new header has no place for it.

### Patch Changes

- Updated dependencies [6aea60f]
  - @giantswarm/backstage-plugin-flux-react@0.14.0
  - @giantswarm/backstage-plugin-flux@0.9.0

## 0.66.2

### Patch Changes

- 610ead0: Add `LatestOciReleaseProcessor` that annotates `Component` entities carrying `giantswarm.io/helmcharts` with `giantswarm.io/latest-release-tag` and `giantswarm.io/latest-release-date` from the referenced OCI registry. For multi-chart entities the highest-semver stable tag wins; prerelease tags are skipped. Toggle via `catalog.processors.latestOciRelease.enabled`.

  Introduce a new `@giantswarm/backstage-plugin-gs-node` node-library package and move the container-registry client code (`ContainerRegistryService`, `AcrRegistryClient`, `OciRegistryClient`, `RegistryAuthClient`, `RegistryError`, registry utils, and `containerRegistryServiceRef`) into it so it can be shared between `gs-backend` and the catalog module. Move `parseChartRef` from `plugins/gs` to `gs-common` so it can be used backend-side.

- Updated dependencies [610ead0]
  - @giantswarm/backstage-plugin-gs-common@0.21.1

## 0.66.1

### Patch Changes

- 87680d7: Fix Helm charts column in the catalog showing "Yes (0)" for entities without charts.

## 0.66.0

### Minor Changes

- 9cf3777: Add "Configure with AI" button to App Deployment template

### Patch Changes

- Updated dependencies [9cf3777]
  - @giantswarm/backstage-plugin-ai-chat-react@0.5.0
  - @giantswarm/backstage-plugin-flux-react@0.13.3

## 0.65.1

### Patch Changes

- 1ab6877: Replace the `fa fa-kubernetes` Font Awesome icon in `KubernetesVersion` with an inline `KubernetesIcon` SVG component, and remove the now-unused Font Awesome kit integration (script tag, `faIcon` helper, and `use.fortawesome.com` CSP entry).

## 0.65.0

### Minor Changes

- b928d80: Add custom review step for scaffolder templates.
- b928d80: Add multi-source value editing for app deployment scaffolder templates:
  - New `GSValueSourcesEditor` field extension: edit multiple `valuesFrom` sources (ConfigMaps/Secrets) with per-source YAML editors, name validation, drag-to-reorder, and merged Helm schema validation
  - New `MultiSourceDeploymentPicker` variant: populates editors from existing HelmRelease `valuesFrom` entries in edit mode
  - Warn when an app deployment is managed through GitOps (read-only notice)
  - Pass `valuesMode` via URL formData so edit templates can distinguish single- vs multi-source flows

### Patch Changes

- 34f5797: Discover app deployment templates by label instead of hardcoded name.
- b928d80: Add `height` and `maxHeight` ui:options to `GSValueSourcesEditor` scaffolder field extension.
- 8a1fbdc: Fix version truncation not working on deployment details page.
- b928d80: Disable Edit Deployment button when deployment structure is incompatible with the edit template (e.g., non-OCIRepository source, mismatched names/namespaces, digest pinning).
- b928d80: Fix YAML block-style autocompletion in CodeMirror editors (patch for codemirror-json-schema).
- Updated dependencies [b928d80]
- Updated dependencies [b928d80]
- Updated dependencies [8a1fbdc]
  - @giantswarm/backstage-plugin-ui-react@0.8.4
  - @giantswarm/backstage-plugin-kubernetes-react@0.15.0
  - @giantswarm/backstage-plugin-flux@0.8.3
  - @giantswarm/backstage-plugin-flux-react@0.13.2

## 0.64.0

### Minor Changes

- fca7f1a: Add authenticated GitHub content fetching for private repositories. Helm chart README, values schema, and values YAML are now fetched through a backend endpoint that adds GitHub credentials, instead of direct unauthenticated browser fetches.

## 0.63.0

### Minor Changes

- 46094be: Add Deployments tab to cluster details page showing apps deployed in that cluster

### Patch Changes

- 13bfeaf: Remove redundant App column from entity deployments table

## 0.62.0

### Minor Changes

- c331208: Improve cluster access component by showing kubectl-gs login command

## 0.61.3

### Patch Changes

- 27a2c97: Fix entity icons not rendering in catalog relations graph by using SvgIcon with SVG image element instead of HTML img tag.

## 0.61.2

### Patch Changes

- a79d45d: Replace `giantswarm.io/deployment-names` annotation with `giantswarm.io/helmcharts` for mapping catalog entities to deployments.
- 75eabf3: Migrate scaffolder field schemas from deprecated `makeFieldSchemaFromZod` to `makeFieldSchema`, removing direct zod dependency and fixing TypeScript OOM without needing a zod version resolution.
- fcac92e: Detect "x.x.x" as auto-upgrade Any instead of None on HelmRelease/OCIRepository details page
- c146a52: Replace portal-based EntityHeaderIcon with EntityHeaderBlueprint custom header so the entity icon persists across all tabs on catalog entity pages.

## 0.61.1

### Patch Changes

- 9d911b1: Migrate card components from Material-UI to @backstage/ui Card primitives.
- 31f7895: Use EntityChartProvider for deployments tab to get chart name from entity context instead of deployment names annotation.
- 206058e: Change installation sorting in InstallationPicker to show eu-north on top
- 31f7895: Add NFS entity extensions (content tabs, cards, content layouts) and portal-based EntityHeaderIcon for the New Frontend System.
- Updated dependencies [9d911b1]
  - @giantswarm/backstage-plugin-ui-react@0.8.3
  - @giantswarm/backstage-plugin-flux-react@0.13.1

## 0.61.0

### Minor Changes

- 0860ea0: Update Backstage to 1.49.2. Migrate test utilities from @backstage/test-utils to @backstage/frontend-test-utils. Add @backstage/cli-defaults. Fix zod v3/v4 resolution, AiChatFab route crash, and TypeScript issues.
- 584a717: Show auto-upgrade setting in HelmRelease details page

### Patch Changes

- c06f5bf: Replace SelectedResourceDrawer with shared DetailsPane component from ui-react. Add prefix support and open() method to useDetailsPane hook. Rename installationName to cluster in DetailsPane params.
- c06f5bf: Move DetailsPane component and useDetailsPane hook from gs plugin to ui-react for reuse across plugins.
- 2fbeb40: Add row highlighting for selected node pool
- 6e7c096: Fix EntityReadmeCard height clipping when content doesn't need expansion.
- Updated dependencies [0860ea0]
- Updated dependencies [c06f5bf]
- Updated dependencies [c06f5bf]
- Updated dependencies [b5802af]
- Updated dependencies [c06f5bf]
- Updated dependencies [c06f5bf]
  - @giantswarm/backstage-plugin-flux-react@0.13.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.4.1
  - @giantswarm/backstage-plugin-kubernetes-react@0.14.1
  - @giantswarm/backstage-plugin-ui-react@0.8.2
  - @giantswarm/backstage-plugin-flux@0.8.2

## 0.60.0

### Minor Changes

- c87b451: Add node pool details panel to cluster details / node pools

## 0.59.2

### Patch Changes

- 843fedf: Replace SelectFormField with Autocomplete in ClusterPicker and InstallationPicker for consistent UX. Use TextField helperText prop in ChartPicker instead of separate FormHelperText. Clear dependent scaffolder fields (ChartPicker, ChartTagPicker) when parent entity is cleared, preventing stale values from persisting.
- Updated dependencies [843fedf]
  - @giantswarm/backstage-plugin-ui-react@0.8.1

## 0.59.1

### Patch Changes

- 5a216f5: Use SPA navigation for Edit Deployment button instead of full page reload.
- Updated dependencies [d7cd901]
  - @giantswarm/backstage-plugin-ai-chat-react@0.4.0
  - @giantswarm/backstage-plugin-flux-react@0.12.2

## 0.59.0

### Minor Changes

- 9997d4a: Add deployment edit mode with DeploymentPicker and EntityPicker scaffolder fields, EditDeploymentButton on deployment pages, disabledWhenField support across pickers, and hidden template filtering.
- b1526bc: Dereference external schema references in app deployment configuration

### Patch Changes

- a0aa682: Show Troubleshoot button in case a Deployment workload is not ready
- Updated dependencies [9997d4a]
  - @giantswarm/backstage-plugin-kubernetes-react@0.14.0
  - @giantswarm/backstage-plugin-flux@0.8.1
  - @giantswarm/backstage-plugin-flux-react@0.12.1

## 0.58.0

### Minor Changes

- 3e52c89: Add workload status to deployment details page

### Patch Changes

- 9efa04b: Fix invalid semver version case

## 0.57.0

### Minor Changes

- b4e604e: Add AWS account ID to cluster details page

## 0.56.0

### Minor Changes

- 668ab64: Migrate GS plugin to New Frontend System (NFS) with PageBlueprint, NavItemBlueprint, and ApiBlueprint. Scaffolder field extensions remain on a temporary legacy compat plugin.
- 915083b: Replace GSFeatureEnabled with NFS config-based extension toggling. Page and nav-item blueprints are now disabled by default and enabled via `app.extensions` in app-config.yaml. Delete FeatureEnabled and MainMenu components from gs plugin.
- ebd466f: Update Backstage dependencies from 1.47.3 to 1.48.2.
- d8aa6f6: Migrate scaffolder to NFS: convert field extensions to FormFieldBlueprint, replace legacy scaffolder route with NFS page override, and remove temporary gsScaffolderPlugin.
- 4ef43b2: Add GSSecretYamlValuesEditor scaffolder field extension that routes secret values through the template secrets context instead of regular parameters, preventing them from being persisted in the scaffolder task database. Also fix potential secret content leak in YAML validation console logging.
- 0a0bea4: Add workload display based on Mimir metrics

### Patch Changes

- cb36dac: Fix config visibility annotations to prevent sensitive backend configuration from being exposed to the frontend.
- Updated dependencies [668ab64]
- Updated dependencies [915083b]
- Updated dependencies [ebd466f]
  - @giantswarm/backstage-plugin-flux-react@0.12.0
  - @giantswarm/backstage-plugin-flux@0.8.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.3.0
  - @giantswarm/backstage-plugin-gs-common@0.21.0
  - @giantswarm/backstage-plugin-kubernetes-react@0.13.0
  - @giantswarm/backstage-plugin-ui-react@0.8.0

## 0.55.0

### Minor Changes

- cb579b3: Add metrics display to deployments details page
- dde73a8: Add node pools table to cluster details

### Patch Changes

- 4ba7cab: Remove unused `apiEndpoint` field from installation config schema.
- Updated dependencies [cd72c54]
- Updated dependencies [dde73a8]
  - @giantswarm/backstage-plugin-ai-chat-react@0.2.1
  - @giantswarm/backstage-plugin-kubernetes-react@0.12.0
  - @giantswarm/backstage-plugin-flux@0.7.2
  - @giantswarm/backstage-plugin-flux-react@0.11.1

## 0.54.0

### Minor Changes

- d3fd8a5: Add Inspect/Troubleshoot with AI button

### Patch Changes

- Updated dependencies [24c279b]
- Updated dependencies [d3fd8a5]
  - @giantswarm/backstage-plugin-ui-react@0.7.3
  - @giantswarm/backstage-plugin-ai-chat-react@0.2.0
  - @giantswarm/backstage-plugin-flux-react@0.11.0
  - @giantswarm/backstage-plugin-flux@0.7.1

## 0.53.5

### Patch Changes

- Updated dependencies [f09f501]
  - @giantswarm/backstage-plugin-flux@0.7.0

## 0.53.4

### Patch Changes

- b1b1b7a: Move ExternalLink component from gs plugin to ui-react.
- b1b1b7a: Move GitOpsCard and related utilities from gs plugin to flux-react.
- b1b1b7a: Move `AsyncValue` component from `gs` plugin to `ui-react` shared library.
- Updated dependencies [b1b1b7a]
- Updated dependencies [b1b1b7a]
- Updated dependencies [b1b1b7a]
- Updated dependencies [cd3f13e]
- Updated dependencies [b1b1b7a]
- Updated dependencies [b1b1b7a]
- Updated dependencies [cd3f13e]
- Updated dependencies [134df14]
  - @giantswarm/backstage-plugin-ui-react@0.7.2
  - @giantswarm/backstage-plugin-flux-react@0.10.0
  - @giantswarm/backstage-plugin-gs-common@0.20.1
  - @giantswarm/backstage-plugin-kubernetes-react@0.11.1
  - @giantswarm/backstage-plugin-flux@0.6.9

## 0.53.3

### Patch Changes

- 4166fda: Fix AsyncValue component to properly handle falsy values
  - Make `value` prop required instead of optional
  - Use explicit loading/error state checks instead of truthiness check on value, so falsy values (empty string, `0`, `null`) render correctly
  - Update consumers to handle nullable values with explicit `<NotAvailable />` fallbacks

- 8e3e4a4: Enhance Flux details panel with additional metadata
  - Add creation timestamp, interval, and resource-specific metadata to details panel and list view
  - Extract `findHelmReleaseChartName` utility into flux-react for shared use
  - Add convenience accessors to HelmRelease, GitRepository, OCIRepository, and HelmRepository resource classes

- Updated dependencies [23e9f63]
- Updated dependencies [8e3e4a4]
- Updated dependencies [8e3e4a4]
  - @giantswarm/backstage-plugin-kubernetes-react@0.11.0
  - @giantswarm/backstage-plugin-flux-react@0.9.0
  - @giantswarm/backstage-plugin-flux@0.6.8

## 0.53.2

### Patch Changes

- 7cd0eac: Fix EntityHeaderIcon selector to use structural selector instead of class names that break in production

## 0.53.1

### Patch Changes

- Updated dependencies [b4b5fc2]
- Updated dependencies [3e3dd4c]
- Updated dependencies [3e3dd4c]
  - @giantswarm/backstage-plugin-kubernetes-react@0.10.0
  - @giantswarm/backstage-plugin-flux-react@0.8.0
  - @giantswarm/backstage-plugin-flux@0.6.7

## 0.53.0

### Minor Changes

- 7cc2c17: Show icon for entities if giantswarm.io/icon-url annotation is given

## 0.52.1

### Patch Changes

- b535e10: Add OCIRepository support to getSource helper functions for HelmRelease resources.
- 68b52c4: Refactor Version component to extract helper components for better maintainability.
- 286d31a: Improve Helm chart name resolution with OCIRepository support.
- Updated dependencies [286d31a]
  - @giantswarm/backstage-plugin-kubernetes-react@0.9.2

## 0.52.0

### Minor Changes

- a68a2b2: Add OAuth2 PKCE authentication support for MCP servers
  - Add custom OAuth2 authenticator with PKCE (Proof Key for Code Exchange) support for secure public client authentication
  - Add CIMD (Client ID Metadata Document) router to serve OAuth client metadata for MCP server authorization flows
  - Register MCP auth providers (prefixed with `mcp-`) in the backend auth module
  - Add `MCPAuthProviders` API in ai-chat plugin to fetch credentials for configured MCP auth providers
  - Update AI Chat page to automatically inject MCP auth tokens into request headers
  - Refactor `GSAuthProviders` to separate Kubernetes and MCP auth providers with dedicated methods

### Patch Changes

- d070c3a: Improve container registry error handling with user-friendly messages for missing repositories and consistent HTTP status code reporting.
- d4b1b9a: Fix GitOpsCard source URL generation for new Flux CD revision formats. The revision field now correctly parses formats like `main@sha1:abc123...` and `sha256:abc123...` to extract the commit SHA for URL construction.

## 0.51.5

### Patch Changes

- edee516: Refactor ProviderClusterLocation to separate components per provider
  - Split ProviderClusterLocation into AWSClusterLocation and AzureClusterLocation
  - Use ClusterSwitch pattern for provider-specific rendering
  - Remove useProviderClusterForCluster hook (was calling 4 useResource hooks with only one enabled)
  - Each provider component now uses a single useResource hook

- edee516: Handle missing namespace in TypedLocalObjectReference for CAPI v1beta2
  - Update Cluster.getInfrastructureRef() and getControlPlaneRef() to handle both v1beta1 ObjectReference and v1beta2 TypedLocalObjectReference formats
  - Update ProviderCluster.getIdentityRef() with the same namespace fallback pattern
  - Include apiGroup in returned refs for proper resource matching with findResourceByRef()
  - When namespace is missing from a reference, fall back to the parent resource's namespace

- edee516: Improve findResourceByRef to support multi-version API matching
  - Match resources by API group instead of exact apiVersion to handle version differences
  - Support both ObjectReference (apiVersion) and TypedLocalObjectReference (apiGroup) formats
  - Add comprehensive test coverage

- edee516: Integrate API version incompatibility errors into the error display system
  - Add IncompatibilityErrorInfo type and ErrorInfoUnion discriminated union
  - Update useShowErrors to handle both regular fetch errors and incompatibility errors
  - Include incompatibilities in errors array from useResource and useResources hooks
  - Add IncompatibilityPanel component for displaying incompatibility details
  - Move getIncompatibilityMessage and getErrorMessage helpers to kubernetes-react

- Updated dependencies [edee516]
- Updated dependencies [edee516]
- Updated dependencies [edee516]
- Updated dependencies [edee516]
  - @giantswarm/backstage-plugin-kubernetes-react@0.9.0
  - @giantswarm/backstage-plugin-flux-react@0.7.1
  - @giantswarm/backstage-plugin-flux@0.6.6

## 0.51.4

### Patch Changes

- 9fb2244: Fix Card display of the ClusterAboutCard component.
- 5475c38: Remove feature flag experimental-data-fetching
- Updated dependencies [40626f8]
  - @giantswarm/backstage-plugin-kubernetes-react@0.8.2

## 0.51.3

### Patch Changes

- 009baf6: Add search widget to Flux Tree view
- Updated dependencies [009baf6]
  - @giantswarm/backstage-plugin-flux-react@0.7.0
  - @giantswarm/backstage-plugin-flux@0.6.5

## 0.51.2

### Patch Changes

- e42fd25: Fix Mosaic styles not being cleaned up when JsonSchemaViewer component unmounts
- e42fd25: Remove custom markdown style overrides from EntityReadmeCard now that Mosaic styles are properly isolated

## 0.51.1

### Patch Changes

- f3f3a50: Consistent errors handling for chart tags requests.
- Updated dependencies [f3f3a50]
  - @giantswarm/backstage-plugin-flux@0.6.4

## 0.51.0

### Minor Changes

- 4fd2838: Add Helm chart readme overview.

## 0.50.0

### Minor Changes

- f665c62: Add Helm chart versions history.

### Patch Changes

- f665c62: Fix ChartPicker and ChartTagPicker to respect initial form value.
- Updated dependencies [f665c62]
  - @giantswarm/backstage-plugin-ui-react@0.7.1

## 0.49.2

### Patch Changes

- 9059740: Expose isManagementCluster value in ClusterPicker scaffolder field.
- 9059740: Improve formatTemplateString utility to replace clusterNamePrefix placeholders.

## 0.49.1

### Patch Changes

- 2dfca83: Configuration docs refactoring.

## 0.49.0

### Minor Changes

- 39eb4f8: Improve cluster details (about card)

### Patch Changes

- 8812d57: Remove policy compliance component from cluster details page
- Updated dependencies [578b11d]
  - @giantswarm/backstage-plugin-flux-react@0.6.3

## 0.48.0

### Minor Changes

- 5e8c7e3: Add YAML values docs to the custom scaffolder step layout.

## 0.47.1

### Patch Changes

- a6688e0: Added custom scaffolder fields improvements.

## 0.47.0

### Minor Changes

- 7f837a5: Add ChartTagPicker custom scaffolder field.
- 7f837a5: Add YamlValuesValidation custom scaffolder field.
- 7f837a5: Add YamlValuesEditor custom scaffolder field.
- 7f837a5: Add Container Registry API client
- 7f837a5: Add ChartPicker custom scaffolder field.
- 7f837a5: Change helmcharts catalog entity annotation format.

### Patch Changes

- Updated dependencies [7f837a5]
  - @giantswarm/backstage-plugin-ui-react@0.7.0
  - @giantswarm/backstage-plugin-flux@0.6.3
  - @giantswarm/backstage-plugin-flux-react@0.6.2
  - @giantswarm/backstage-plugin-kubernetes-react@0.8.1

## 0.46.2

### Patch Changes

- 3d4d3f2: Use custom discovery API in custom auth connector.

## 0.46.1

### Patch Changes

- 7233c8c: Fix KubernetesClient race condition problem.

## 0.46.0

### Minor Changes

- a478023: Change custom Kubernetes client to use standard backend proxy.
- a478023: Handle Kubernetes plugin by custom Discovery service.

## 0.45.0

### Minor Changes

- d6b1c2d: Use types from @giantswarm/k8s-types package.

### Patch Changes

- d6b1c2d: Fixed cluster status icon alignment.
- Updated dependencies [d6b1c2d]
- Updated dependencies [d6b1c2d]
  - @giantswarm/backstage-plugin-kubernetes-react@0.8.0
  - @giantswarm/backstage-plugin-gs-common@0.20.0
  - @giantswarm/backstage-plugin-flux@0.6.2
  - @giantswarm/backstage-plugin-flux-react@0.6.1

## 0.44.0

### Minor Changes

- 644308d: Handle rejected cluster authentication.

### Patch Changes

- Updated dependencies [644308d]
  - @giantswarm/backstage-plugin-kubernetes-react@0.7.0
  - @giantswarm/backstage-plugin-flux-react@0.6.0
  - @giantswarm/backstage-plugin-flux@0.6.1

## 0.43.0

### Minor Changes

- 1f347ff: Changed Flux UI default view to resources overview.

### Patch Changes

- 1f347ff: Aligned pagination size options between tables.
- Updated dependencies [1f347ff]
- Updated dependencies [1f347ff]
- Updated dependencies [1f347ff]
- Updated dependencies [1f347ff]
- Updated dependencies [1f347ff]
  - @giantswarm/backstage-plugin-flux@0.6.0
  - @giantswarm/backstage-plugin-flux-react@0.5.5
  - @giantswarm/backstage-plugin-ui-react@0.6.1

## 0.42.3

### Patch Changes

- Updated dependencies [3b06846]
- Updated dependencies [c930bcf]
  - @giantswarm/backstage-plugin-kubernetes-react@0.6.0
  - @giantswarm/backstage-plugin-ui-react@0.6.0
  - @giantswarm/backstage-plugin-flux-react@0.5.4
  - @giantswarm/backstage-plugin-flux@0.5.2

## 0.42.2

### Patch Changes

- 212cfcb: Code clean-up and refactoring.
- 212cfcb: Switched from standard QueryClientProvider to PersistQueryClientProvider.
- Updated dependencies [212cfcb]
- Updated dependencies [212cfcb]
  - @giantswarm/backstage-plugin-kubernetes-react@0.5.1
  - @giantswarm/backstage-plugin-flux-react@0.5.3
  - @giantswarm/backstage-plugin-flux@0.5.1

## 0.42.1

### Patch Changes

- 3030f54: Fixed Flux resources table sorting.
- Updated dependencies [3030f54]
  - @giantswarm/backstage-plugin-flux-react@0.5.2
  - @giantswarm/backstage-plugin-ui-react@0.5.1

## 0.42.0

### Minor Changes

- f206288: Added Flux status card.

### Patch Changes

- Updated dependencies [f206288]
  - @giantswarm/backstage-plugin-kubernetes-react@0.5.0
  - @giantswarm/backstage-plugin-flux-react@0.5.0
  - @giantswarm/backstage-plugin-ui-react@0.5.0
  - @giantswarm/backstage-plugin-flux@0.5.0

## 0.41.0

### Minor Changes

- 9e6fe22: Add table view for Flux resources.

### Patch Changes

- Updated dependencies [9e6fe22]
  - @giantswarm/backstage-plugin-kubernetes-react@0.4.0
  - @giantswarm/backstage-plugin-flux-react@0.4.0
  - @giantswarm/backstage-plugin-ui-react@0.4.0
  - @giantswarm/backstage-plugin-flux@0.4.0

## 0.40.3

### Patch Changes

- 9ed2265: Fixed catalog entity deployments cluster selector.

## 0.40.2

### Patch Changes

- 791a215: Fixed Cluster selectors when only one cluster is configured.
- Updated dependencies [791a215]
  - @giantswarm/backstage-plugin-kubernetes-react@0.3.2
  - @giantswarm/backstage-plugin-flux@0.3.1

## 0.40.1

### Patch Changes

- fbc1589: Fixed Kubernetes client clusters retrieval method.
- Updated dependencies [fbc1589]
  - @giantswarm/backstage-plugin-kubernetes-react@0.3.1

## 0.40.0

### Minor Changes

- 043fa87: Use filters layout for Flux overview UI.

### Patch Changes

- Updated dependencies [043fa87]
  - @giantswarm/backstage-plugin-kubernetes-react@0.3.0
  - @giantswarm/backstage-plugin-flux-react@0.3.0
  - @giantswarm/backstage-plugin-flux@0.3.0

## 0.39.0

### Minor Changes

- 8685deb: Added Flux overview UI.

### Patch Changes

- cbdf4f6: Fixed AWS Account ID copy-paste issue in clusters table.
- Updated dependencies [8685deb]
  - @giantswarm/backstage-plugin-flux-react@0.2.0
  - @giantswarm/backstage-plugin-gs-common@0.19.0

## 0.38.1

### Patch Changes

- b2171b9: Fixed ReleasePicker scaffolder field to correctly format release version.

## 0.38.0

### Minor Changes

- 2294710: Updated Backstage to v1.40.1.

### Patch Changes

- b4f69e9: Cleaned up custom auth connector implementation.
- Updated dependencies [2294710]
  - @giantswarm/backstage-plugin-gs-common@0.18.0

## 0.37.0

### Minor Changes

- 46ae127: Added deployment details page.

### Patch Changes

- 7307756: Fixed alerts dashboard link.

## 0.36.0

### Minor Changes

- 7eb690b: Added possibility to configure how Kubernetes resources annotations are being displayed.

### Patch Changes

- Updated dependencies [7eb690b]
  - @giantswarm/backstage-plugin-gs-common@0.17.0

## 0.35.0

### Minor Changes

- bb84af1: Added possibility to configure how Kubernetes resources labels are being displayed.

## 0.34.0

### Minor Changes

- 8378d2a: Added configurable links to the cluster details page resources card.
- 8378d2a: Added configurable links to the homepage resources card.

## 0.33.0

### Minor Changes

- 5ac83b5: Hide provider filter when there is only one provider available.
- 32f30df: Hide installations selector when there is only one installation available.

## 0.32.1

### Patch Changes

- 59cd825: Moved installations data to context.

## 0.32.0

### Minor Changes

- e9b3d0f: Use one GS context for the application.
- e9b3d0f: Refactor errors handling.

## 0.31.3

### Patch Changes

- 76498b6: Improved installations status check.

## 0.31.2

### Patch Changes

- 5ce287f: Set timeout for scaffolder API requests.
- 5ce287f: Changed how disabled installations check is implemented.

## 0.31.1

### Patch Changes

- 1b04b30: Changed InstallationsPicker to use Autocomplete component.
- b29a058: Added validation for InstallationPicker scaffolder field.

## 0.31.0

### Minor Changes

- d37eb78: Added logic to check availability status of connected installations.

## 0.30.4

### Patch Changes

- 2c495c3: Refactored custom scaffolder API client.

## 0.30.3

### Patch Changes

- 031c015: Handle list tasks errors in custom scaffolder client.

## 0.30.2

### Patch Changes

- 50811a5: Handle list tasks errors in custom scaffolder client.

## 0.30.1

### Patch Changes

- 673eb67: Improved ReleasePicker scaffolder field to allow to filter releases by provider.
- Updated dependencies [673eb67]
  - @giantswarm/backstage-plugin-gs-common@0.16.1

## 0.30.0

### Minor Changes

- 4c21763: Added a custom scaffolder client to interact with headless backend instances.
- 4c21763: Added a custom discovery API to interact with headless backend instances.

## 0.29.0

### Minor Changes

- df8b489: Added Cloud Director support.

### Patch Changes

- Updated dependencies [df8b489]
  - @giantswarm/backstage-plugin-gs-common@0.16.0

## 0.28.0

### Minor Changes

- c3eb724: Delegated unimplemented custom Kubernetes client methods to the standard Kubernetes backend client.

## 0.27.0

### Minor Changes

- 09bae90: Updated Backstage packages to v1.38.1.
- d121c2e: Updated dependencies.

### Patch Changes

- Updated dependencies [09bae90]
- Updated dependencies [d121c2e]
  - @giantswarm/backstage-plugin-gs-common@0.15.0

## 0.26.0

### Minor Changes

- 0126c0d: Changed column selection to be persisted in the deployments and clusters tables.

## 0.25.0

### Minor Changes

- 763e8fb: Display aggregated statuses for deployments.

## 0.24.2

### Patch Changes

- 96b704d: Refactored the cluster details page.

## 0.24.1

### Patch Changes

- 0109bc4: Fixed a bug where the cluster details page may be displayed as blank.

## 0.24.0

### Minor Changes

- 8ff7d5d: Changed gitopsRepositories configuration to support GitHub repositories by default.

## 0.23.1

### Patch Changes

- 5208ef7: Fixed a bug when Installation picker used to incorrectly save selected installations into local storage.

## 0.23.0

### Minor Changes

- 93f0340: Added GitOps indicator to the Deployment details pane.

### Patch Changes

- 8f11eb3: Changed mapping between deployments and catalog entities to use all entities of kind "Component".
- Updated dependencies [93f0340]
  - @giantswarm/backstage-plugin-gs-common@0.14.0

## 0.22.1

### Patch Changes

- 3c16f4d: Fixed how error messages are displayed for deployments.

## 0.22.0

### Minor Changes

- 492699f: Added catalog entity link to the Deployment details pane.
- 492699f: Added App filter to the Deployments page.
- 492699f: Added link to a catalog entity to the Deployments table.

## 0.21.0

### Minor Changes

- 2e4b66f: Display HelmRelease deployment conditions with keyword "Not" if status is "False"
- e8062d0: Show resource name as title of the deployment details pane

### Patch Changes

- 1731002: Changed K8s API fetching to use all installations when none is selected.
- c43b45a: Improved how error messages are displayed in HelmRelease details panel.

## 0.20.0

### Minor Changes

- 8e45f1b: Added developer portal roadmap link to homepage
- 6c9ae8d: Installations picker now shows region and pipeline info
- 0423b34: Add configurable Slack support channel link to home page

### Patch Changes

- d95c4ea: Allowed to template current user name in TemplateStringInput scaffolder field.
- d95c4ea: Improved loading and error states for OrganizationPicker and ReleasePicker scaffolder fields.

## 0.19.0

### Minor Changes

- 1aad32a: Handle cluster creation state.
- 1aad32a: Added custom scaffolder action to apply manifest to a cluster.
- 1aad32a: Added InstallationPicker, OrganizationPicker, ReleasePicker scaffolder fields.

### Patch Changes

- Updated dependencies [1aad32a]
- Updated dependencies [1aad32a]
- Updated dependencies [1aad32a]
  - @giantswarm/backstage-plugin-gs-common@0.13.0

## 0.18.2

### Patch Changes

- 54e79ce: Allowed to set selected installations with the URL parameters.

## 0.18.1

### Patch Changes

- d37d5fb: Added Label filter to the Deployments page.
- d37d5fb: Added Label filter to the Clusters page.
- 37f9d76: Remove codename field from installations details
- 1d75e6c: Added Release filter to the Clusters page.
- 1d75e6c: Added App version filter to the Clusters page.
- 1d75e6c: Added Region filter to the Clusters page.
- 1d75e6c: Added Status filter to the Clusters page.
- 1d75e6c: Added Provider filter to the Clusters page.
- 1d75e6c: Added Kubernetes version filter to the Clusters page.
- 1d75e6c: Added Status filter to the Deployments page.

## 0.18.0

### Minor Changes

- f42edd2: Updated Backstage to v1.37.0.

### Patch Changes

- Updated dependencies [f42edd2]
  - @giantswarm/backstage-plugin-gs-common@0.12.0

## 0.17.3

### Patch Changes

- bfc0a5f: Pinned dependency versions to fix error "useEntityList must be used within EntityListProvider"

## 0.17.2

### Patch Changes

- 859d53e: Added Namespace filter to the Deployments page.
- 859d53e: Added Version filter to the Deployments page.
- 859d53e: Added Cluster type filter to the Deployments page.

## 0.17.1

### Patch Changes

- 441dd20: Added Clusters filter to the Deployments page.
- 441dd20: Added Organizations filter to the Clusters page.

## 0.17.0

### Minor Changes

- 2e9eb19: Added filtering logic to deployments and clusters pages.

### Patch Changes

- 2e9eb19: Added Deployment Type filter to deployments page.
- 2e9eb19: Added Type filter to clusters page.

## 0.16.0

### Minor Changes

- 733fcf7: Used layout with facet filters on clusters and deployments pages.

## 0.15.1

### Patch Changes

- 3196e83: Made sorting by version column behave semver-aware.

## 0.15.0

### Minor Changes

- d431e37: On installations details, show custom CA info and non-standard access docs
- 6ed2cbb: Made GitOps indicator link configurable via app configuration.

### Patch Changes

- Updated dependencies [6ed2cbb]
  - @giantswarm/backstage-plugin-gs-common@0.11.0

## 0.14.0

### Minor Changes

- 9e6f3c1: Backstage was updated to v1.36.1.

### Patch Changes

- f99862c: Refactored how GS Kubernetes API is used.
- c5d9972: Enable default auth policy.
- e06b6cd: Update dependencies.
- f99862c: Refactored data fetching hooks to share common logic.
- Updated dependencies [f99862c]
- Updated dependencies [9e6f3c1]
- Updated dependencies [c5d9972]
- Updated dependencies [e06b6cd]
- Updated dependencies [f99862c]
  - @giantswarm/backstage-plugin-gs-common@0.10.0

## 0.13.0

### Minor Changes

- d5e7820: Added "Managed through GitOps" indicator to cluster details.

### Patch Changes

- Updated dependencies [d5e7820]
  - @giantswarm/backstage-plugin-gs-common@0.9.0

## 0.12.1

### Patch Changes

- 1ba6a38: Changed deployments table page size to 50. Allowed to change to 100.
- 1ba6a38: Sorted deployments table by name on initial render.
- e08db30: Changed Grafana link on cluster details page.
- 0b15773: Fixed how cluster type is determined for deployments.
- Updated dependencies [0b15773]
  - @giantswarm/backstage-plugin-gs-common@0.8.1

## 0.12.0

### Minor Changes

- 60cf504: Split SOURCE column in deployments table into SOURCE and CHART NAME.
- 60cf504: Split NAMESPACE/NAME column in deployments table into two separate columns.
- 60cf504: Fixed missing values in CLUSTER column in deployments list.
- 60cf504: Added deployments page.
- 60cf504: Added links to cluster details from deployments table and deployment details pane.
- 60cf504: Added CLUSTER TYPE column to deployments list.

### Patch Changes

- c9d0eb6: Change grouping of AWS account ID into groups of four digits
- Updated dependencies [60cf504]
- Updated dependencies [60cf504]
- Updated dependencies [60cf504]
- Updated dependencies [60cf504]
  - @giantswarm/backstage-plugin-gs-common@0.8.0

## 0.11.0

### Minor Changes

- 46fdee2: Added column KUBERNETES VERSION to clusters list.

### Patch Changes

- b5f0dcb: Changed AWS ACCOUNT ID column in clusters list to display value with color hashing and link to AWS account.
- 055dcb4: Changed CLUSTER APP column in clusters list to display provider specific cluster app version.
- Updated dependencies [b5f0dcb]
- Updated dependencies [055dcb4]
  - @giantswarm/backstage-plugin-gs-common@0.7.3

## 0.10.2

### Patch Changes

- e671231: Fetch only supported infrastructure cluster identity resources.
- Updated dependencies [e671231]
  - @giantswarm/backstage-plugin-gs-common@0.7.2

## 0.10.1

### Patch Changes

- 9243e49: Fetch infrastructure cluster resources only for supported providers.
- Updated dependencies [9243e49]
  - @giantswarm/backstage-plugin-gs-common@0.7.1

## 0.10.0

### Minor Changes

- 219004e: Add RELEASE column to clusters list
- 20eab6a: Added column AWS ACCOUNT ID to clusters list
- 20eab6a: Added column LOCATION to clusters list

### Patch Changes

- Updated dependencies [20eab6a]
- Updated dependencies [20eab6a]
  - @giantswarm/backstage-plugin-gs-common@0.7.0

## 0.9.0

### Minor Changes

- 0bfc102: Change TYPE column in clusters list view to show management/workload cluster icon
- 9c0d7ac: Added column CLUSTER APP to clusters list

## 0.8.0

### Minor Changes

- d9b40c8: Add configurable home page.

### Patch Changes

- 3306938: On the cluster details page, move the information about the installation from a dedicated widget into the About widget.

## 0.7.0

### Minor Changes

- ca553ba: Update Backstage packages to v1.34.2
- 85e6de9: Add links to Grafana and Web UI to cluster details page.

### Patch Changes

- 5b4002d: Remove 'vintage' from 'Cloud Director vintage' provider label
- Updated dependencies [ca553ba]
  - @giantswarm/backstage-plugin-gs-common@0.6.0

## 0.6.0

### Minor Changes

- 3d05628: Use Dex authentication provider for user sign-in.

## 0.5.0

### Minor Changes

- 3cd9851: Update dependencies.
- cebd404: Update Backstage to v1.33.5.

### Patch Changes

- Updated dependencies [3cd9851]
- Updated dependencies [cebd404]
  - @giantswarm/backstage-plugin-gs-common@0.5.0

## 0.4.0

### Minor Changes

- f508faf: Update Backstage packages to v1.32.5.
- 06092e9: Add custom Kubernetes and KubernetesAuthProviders APIs to communicate with Kubernetes clusters from client side.
- 06092e9: Add custom OAuth2 implementation for client side OIDC auth providers.

### Patch Changes

- Updated dependencies [f508faf]
  - @giantswarm/backstage-plugin-gs-common@0.4.0

## 0.3.3

### Patch Changes

- e1446d5: Fix Grafana dashboard link for deployment by using "default" for namespace variable.

## 0.3.2

### Patch Changes

- 607bb9a: Fix Grafana dashboard link for deployment by removing "default-" prefix from application name and adding a namespace variable.

## 0.3.1

### Patch Changes

- 06c9efc: Fix how GS users are distinguished from customer users.

## 0.3.0

### Minor Changes

- 291a42f: Refactor K8s resources management.
- 291a42f: Add cluster details page.

### Patch Changes

- e35602f: Add `--auth` flag to first time Teleport (tsh) login command
- Updated dependencies [291a42f]
- Updated dependencies [291a42f]
  - @giantswarm/backstage-plugin-gs-common@0.3.0

## 0.2.0

### Minor Changes

- b2b5cce: Update Backstage packages to v1.31.3
- 9aaa464: GS plugins were renamed in preparation to publish them.

### Patch Changes

- Updated dependencies [b2b5cce]
- Updated dependencies [9aaa464]
  - @giantswarm/backstage-plugin-gs-common@0.2.0
