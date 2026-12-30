# @giantswarm/backstage-plugin-gs-common

## 0.24.0

### Minor Changes

- 7b2a341: On a public agent the person may not change, the read-only alert (and the edit page) names the organization that shares it, whose admins change it, instead of the platform team. Usage's Organization select still offers the namespace of a removed organization, so its spend stays reachable, but lists it after the current ones with "Removed: this namespace no longer exists" under it: the cluster no longer has the namespace, as kube-state-metrics reports it, and nothing else names it as current. `KubeNamespaceCreated` joins the metrics registry. In fixture mode, `meadow` has the usage of a removed organization's namespace.
- 1d76543: Usage · Cost shows an organization's spend as a private and a public line: narrowed to an organization, every figure covers its own agents and the agents it shares with everyone in its public namespace, and the Private and public table splits the spend into the two lines, with the Public badge on the public one. In a calendar month each line has its own by-person table. Across every organization, an organization's row counts its public namespace too, and the Organization select offers the organization once. The public namespace is charged to its organization only where `list_organizations` names it as the organization's `publicNamespace`; any other namespace shows as before. In fixture mode the teammates run the public agents, so the public line has spend.
- f100bad: AI Chat displays muster URL elicitations with the requesting server, destination, full HTTPS URL and warnings for internationalized hosts. People can open the page, continue, decline, cancel or stop waiting for a pending retry; leaving the prompt aborts its request. Tool results preserve structured content and native media. gs-node adds `callToolResult`, gs-common adds `toolInputRequiredOf`, and ui-react exports URL descriptions and warning text plus an external-link press handler.
- 28ffdfe: Customize › Network policies › Blocked outgoing connections lists the destinations the egress gateway refused to agents in the last 24 hours, 7 or 30 days, with attempts, agents, sessions, last seen and whether an egress setting can allow each; a destination's page lists the agents with what allows it and the sessions. Network policies points to it when something was refused in the last 30 days. gs-react adds `useMimirRangeQueryFn`; gs-common registers the refusal counter and its fixture series, which gs's fixture Mimir serves. agent-platform-backend adds `GET /kagent/session-agents`: each session's id and agent, everyone's included, where kagent grants the person `SessionAllCreators`, so the destination page names the agent of someone else's session.
- 4536f3d: The HTTPRoutes table on a cluster's Gateways tab shows the backends of each route, with the namespace when it differs from the route's and the weights of an uneven traffic split, and the search finds routes by backend name. The data comes from the `gatewayapi_httproute_rule_backend_info` metric of the Gateway API bundle, which exports the first three backends of each rule. On clusters with an older bundle the column says the backends are not available. gs-common adds the `GatewayApiHttprouteRuleBackendInfo` metric. The HTTPRoutes table keeps its headers and condition labels whole and cuts long hostnames and backends with an ellipsis, the full name on hover; narrower, the parent moves into the route's description, and at phone width or beside the side rail on a tablet the routes stack, each with its failing condition first.
- 2cd9d62: Where muster serves connector-manager 0.3.0 or later, a connector's page and the connector wizard's Test & Tools step now take the person's right to change the connector from connector-manager (`get_connector`'s `permissions.updateConnector`). Without that right, Edit, Change tool settings and the step's controls are off and name the right that is missing (update on MCP servers in the connector's namespace); where connector-manager does not know the right, they stay on and a refused save says the same. The tool settings are then saved through connector-manager's `set_connector_approval`, and an organization's connector gets Change tool settings at its own address (`…/-/<namespace>/<connector>/edit/test`); its Edit stays off. Without connector-manager nothing changes: the save stays muster's `core_mcpserver_set_approval`. muster's `connectorAdmin` is no longer read, and `connectorAdminOf` is removed from `@giantswarm/backstage-plugin-muster-react`. connector-manager's refusals answer as 4xx through the backend.
- c775cfb: Fixture mode's data, outside production builds only. `@giantswarm/backstage-plugin-gs-common/fixtures` builds a seeded data set of installations, organizations, agents, connectors, sessions, workflows and executions, with a count, a least name length and the states for each list; the base data set has every state, and only made-up names. muster and agent-platform map its records onto the types their clients read. Fixture mode serves three made-up installations, `FIXTURE_INSTALLATIONS` in gs-common, instead of one. kubernetes-react exports `AGENT_BLOCKED_REASON`.
- 4536f3d: Fixture mode serves the Gateway API and Envoy Gateway series of the fixture clusters, outside production builds only, so a cluster's Gateways tab shows its Gateway, listeners, routes, backends and policies without an observability stack. Every ready workload cluster has the bundle's Gateway and routes in each state the tab shows (an uneven split, a backend the route may not reference, a route without status, a route a ListenerSet rejects, a rule with three backends, a redirect); every third ready one runs older bundles, without the route conditions, policy status and backends; the management cluster and clusters being created or deleted have none. `many` gives the first ready workload cluster 150 routes; on a cluster with a name of 60 characters or more, `long-names` gives the routes, their namespaces and backends, and the policies on those routes names of up to 63 characters. `@giantswarm/backstage-plugin-gs-common/fixtures` exports `gatewayApiSeries` and `gatewayApiSeriesOf`.
- afbcd7c: Fixture mode has a `mixed-fleet` scenario (`?fixtures=mixed-fleet`): the base data set, but `fennel` serves no muster API group and `tarragon`'s list of API groups fails with a 503, so the installation inventory says `fennel` runs no muster and cannot read `tarragon`. The Organizations page shows there how it counts the installations it could not check. `FIXTURE_SCENARIOS` in `@giantswarm/backstage-plugin-gs-common` lists it.
- 694e2ae: Fixture mode for the muster and agent-platform plugins, outside production builds only. `muster.fixtures` serves one signed-in installation from memory, its tool calls answered by the fixture MCP servers that plugins attach to `api:muster/muster` (`fixtureMcpServersDataRef`); a tool no fixture handles fails with an error. `agentPlatform.fixtures` serves kagent and model-manager from memory. With `gs.fixtures` the app serves a Kubernetes API without a cluster for the installations, and their cluster access reads as healthy; `gs.authProvider` is optional in the config schema, as the code already treated it. `yarn fixtures start` runs the portal in fixture mode on free ports of its own. `gs-common` exports `FIXTURE_INSTALLATION` and `FIXTURE_MCP_SERVERS`, which every fixture reads.
- baa68c7: The sidebar's cluster access status comes from one backend call per page, `GET /api/gs/installations/access`, instead of a cluster token exchange and a `/version` request from the browser for every broker-covered installation. The call answers at once: an installation the backend has not checked yet is `connecting`, and the sidebar asks again every 2 seconds until none is. The browser still probes the installations the backend cannot read as the person, and probes all of them if the call fails or when `gs.clusterAccess.readOnServer` is false. `SharedCallCache` gains `peek`, which answers from the cache without waiting and starts the load in the background.
- 7d735e1: The number and day formatters (`formatCount`, `formatSeconds`, `formatMilliseconds`, `formatBytes`, `groupedNumberFormat`, `formatDayTick`, `formatDayTooltip`, `formatDayWithYear`) move from `agent-platform-common` to `ui-react`, the Usage screen's time window (`parseUsageWindow`, `usageWindowNoun`, `lastDaysLabel` and the rest of `usageWindow`) to `gs-react`, and `utcDayKey` to `gs-common`. `agent-platform-common` no longer exports them: import them from their new packages.
- 8f89413: `MUSTER_AUTH_HEADER` and `looksNotConnected` move to `gs-common`, so the frontend and the backend share one definition. `gs-node` no longer exports either, and `muster` no longer exports `looksNotConnected`: import them from `gs-common`. `looksNotConnected` takes an error or its message, as `gs-node`'s did.
- 91515f9: Use MCP tools for inline approval reads and decisions, with isolated person and workload credentials for each interaction. Upgrade Muster to expose `core_approval_get` and `core_approval_decide` before deploying this portal version. If inline approval is unavailable, use Open in Muster.

  Bound discovery, initialization, approval operations and session cleanup by one deadline. Validate structured approval answers and distinguish authentication, HTTP, protocol and timeout failures without retrying decisions.

  Validate every required approval display field and nested entry using a shared view contract. Report unconfirmed decisions without claiming that no decision occurred.

- b0fc821: `gs.installations.<name>.mimir` points an installation's metrics at another Mimir (`url`, `tenant`) and limits every query of the installation to its `matchers`, for a platform on a workload cluster whose series land in its management cluster's Mimir. `MimirService` adds the matchers to every vector and matrix selector of the PromQL and refuses a query it cannot limit: one about another cluster shows as no data, one that doesn't parse as an error. An invalid `mimir` block is logged once at startup and makes only that installation's metrics unavailable. Installations without `mimir` are queried as before. gs-common exports the rewriter, `enforceMatchers`.
- b623ab3: muster's own entry among the connectors shows the logo muster announces, and
  the portal calls the product "Muster".

  - gs-common: `connectorIconOf`, the check a connector's icon passes before it
    goes into an `<img src>`, moves here from the muster plugin (which still
    exports it), and `serverInfoIconOf` picks an icon it accepts from an MCP
    `initialize` result's `serverInfo.icons`: the first without a `theme`, else
    the first of all.
  - gs-node: `MusterMcpClient.serverIcon` reads that icon off the caller's
    cached muster session; it opens no connection of its own where one is open.
  - muster-backend: `GET /server-info` answers `{ icon }`, muster's logo from its
    `initialize` result (muster v5.59.0 or later), as the person. A muster that
    announces none answers `{}`; one that cannot be asked answers
    `{ unavailable: true }`, both with HTTP 200. A token that is missing,
    expired or refused by muster answers 401.
  - muster: `MusterApi.getServerInfo`, the hook `useMusterIcon`, and
    `useConnectorIcon`, the one rule for a connector's logo (muster's own, a
    server's `.status.icon`, a family's representative's). muster's row in the
    Connectors list and its page's header show the logo as an image, and the
    letter tile where there is none; an answer muster could not give is asked
    again within half a minute. The entry's name reads "Muster"
    (`MUSTER_DISPLAY_NAME`), and the plugin's copy calls the product "Muster";
    URLs, links, query keys and server names keep `muster`.

- 06dfa3d: More muster tool errors get their own status instead of a 500.

  - gs-node: muster's `Tool not found: x`, its answer for a meta-tool's target
    (`describe_tool`), is `tool_not_found` (502) like `tool not found: x`.
    model-manager's `forbidden:` is a refusal (403, out of Sentry), and its
    `no_backend:` the new kind `no_backend` (503). A tool error of no known
    kind stays 500.
  - gs-common: `forbidden` is one of model-manager's refusal codes.
    `MODEL_MANAGER_FAILURE_CODES` and `mcpToolFailureOf` name the failures of a
    whole server, model-manager's `no_backend` for now, next to the refusals.
  - agent-platform: model-manager's `forbidden` reads as a `ForbiddenError` and
    `no_backend` as a `ServiceUnavailableError`, neither retried.
  - backend-common: `no_backend` events are grouped per server in Sentry. A
    server-wide kind whose tool names no server (a meta-tool's missing target)
    is grouped by its message instead of all in one issue.

- a05070d: Tool calls from the portal declare MCP URL mode elicitation (protocol 2026-07-28). When muster answers that the person must open a page first, a sign-in to the tool's server or a server's own page such as credential-api's key page, the portal shows it in the consent dialog and sends the call again with the person's answer (accept, decline or cancel). The same page asked by the same server is not asked about again for two minutes. `MusterMcpClient` calls that pass `urlElicitation` run on `@modelcontextprotocol/client` and throw `MusterInputRequiredError` (428) for muster's `input_required` answer. `gs-common` adds the wire types (`MusterInputAnswer`, `MusterUrlElicitation`, `inputRequiredBodyOf`) and now holds `musterServerOfTool`, which `gs-node` re-exports. `MusterApi.callTool` takes an optional `signal`, which also cancels a retry muster holds until a sign-in completes, and a tool's Run shows Cancel while a run is pending.
- 0da4230: Customize has a Network policies list (`/customize/netpolicies`): every network policy (kagent EgressPolicy) of the platform and of your organizations on the installations in scope, with its owner, its origins and the header the egress gateway adds, Replace credential where you may replace the organization's credentials, and an Owner filter kept in the address as `?owner=<namespace>`. An installation whose agent-manager does not support network policies says so. An organization page no longer has an Egress tab; its old address lands on Members. muster exports the Owner filter's address hooks (`useLinkedOwners`, `useOwnerFilterAddress`, `useOwnersOfInstallation`) for other lists. Fixture mode seeds network policies in the organizations, a failing read, and an installation without the capability.
- 20e6659: Organizations are `Organization` objects with the Agent Platform enabled, identified by their name alone: an organization's page is `/organizations/<installation>/<name>`, with no parent namespace. The Organizations page lists each organization one time and offers Create organization, which asks for the name, a display name and the admins (groups and people); the new organization shows at once and says it is not ready until the operator reports it. On an installation whose agent-manager opens pull requests for organizations, the dialog asks how to create it: with a pull request in the installation's repository (selected first), after which it shows the pull request and the organization is created once it is merged, or directly. The choice stays: an organization created with a pull request is changed with pull requests from then on. A person who manages an organization changes its admins on its Members tab; the member form offers the editor and user roles only, and an admin is not removed as a member. Deleting an organization asks for its name. Needs agent-manager with the organization tools on `Organization`. The portal calls agent-manager's tools with the organization's name (`organization`), never its namespace, as agent-manager on `Organization` requires; a write of an installation's model sends no namespace either, so it too needs that agent-manager. A person who reads models namespace by namespace gets the models of an organization they just created or were just added to, with its default preselected, in the New agent form: the portal reads the namespaces of the person's organizations as agent-manager lists them, and the form reads that list again when it opens.
- 8949a13: Where `gs.features.platformSection.enabled` is set, a Platform cluster's page has a Node pools tab (`/platform/clusters/<installation>/<namespace>/<name>/node-pools`) with the number of pools on it: a row per AWS machine pool, Karpenter pool or Azure machine pool, with nodes ready, machines, zones, scaling and age. Selecting a pool (`?name=<pool>`, as on the classic page) shows its nodes with their CPU and memory requests and pods, for a machine pool, and its technical details, read as the classic cluster page reads them. The facts column is on Overview only. The Karpenter details' running summary draws CPU in blue and memory in violet on a visible track, an excluded requirement's dashed chip has a stronger border, and a taint wraps only after a `/`, `=` or `:`; these show on the classic page too. On the classic cluster page, the Karpenter node template gives the root volume in GiB, and the nodes table its CPU and memory as the rest of the portal does ("9.1 GiB", not "9.1 Gi"). kubernetes-react's `MachineDeployment` has `getAutoscalerRange()`. Fixture mode serves Karpenter and Azure node pools, every pool's nodes and their Mimir series, and narrows Kubernetes lists by their label selector.
- d29861d: Where `gs.features.platformSection.enabled` is set, each row of the Platform section's clusters list opens the cluster's page at `/platform/clusters/<installation>/<namespace>/<name>`: its state, facts and tool links, and an Overview tab with its release and Kubernetes version, friendly labels and annotations, GitOps source, login command and technical details. The gs plugin exports `PlatformClusterRoute`, `PlatformLinksProvider` and the `PlatformLinks` type; the classic cluster page's readers take an address (`useCluster`, `ClusterProvider`), unchanged in what they read. The fixture clusters have an App each and, for the GitOps-managed ones, a Flux Kustomization and GitRepository. Coming back from a cluster's page, the list is as it was left, without reading the clusters again. The Flux resources table keeps its Source Cluster, Target Cluster and Status Details headers on one line. kubernetes-react's `ControlPlane` has `getReplicas()`.
- 3627dfd: The Agent Platform shell has a Platform section at `/platform`, off unless `gs.features.platformSection.enabled` is set: a rail item and a page whose Clusters tab lists every cluster the person can read, with search, Environment, Organization, Status and Release filters, a column picker and sortable headers. The gs plugin exports `PlatformClustersPanel`, `PlatformClustersProvider` and `usePlatformClustersCount`, and its fixtures serve Cluster API clusters (`gsKubernetesObjectsOf`); ui-react exports `ColumnPicker` and `UnreachableInstallationsAlert`, which moved there from agent-platform unchanged but for an `actions` slot; kubernetes-react's `useClustersInfo` returns `error` and `retry`; the fixture data set has clusters.
- 129b0af: In the Agent Platform shell's Software section, each app of the Apps list opens a page of its own: `/software/apps/<inst>/<kind>/<ns>/<name>` for an App or a HelmRelease, `/software/apps/<inst>/<kind>/<cluster>/<ns>/<name>` for a workload only Mimir reports. Its Overview shows the app's status and conditions, replicas and container diagnostics, version and source with auto-upgrade, CPU and memory against requests, friendly labels, GitOps delivery and technical details, with the environment, cluster, namespace, kind and component beside them; the header has Inspect with AI (Troubleshoot with AI where it fails), which opens the agent side panel, and View manifest. The gs plugin exports `SoftwareAppRoute`, `SoftwareLinksProvider` and the app address types, and the Platform cluster page's GitOps panel is shared as `PlatformGitOpsPanel`. The fixture apps add pod series, a HelmRelease applied by Flux, and one whose OCIRepository is gone (`fixtureAppPath` gives an app's page). ui-react adds `UsageMeter` (used against requested and the limit, a `meter`) and `CopyableErrorAlert` (error text to paste: a part of a page that could not be read, or a failure a resource reports, with Copy error); the app page uses both, and the Platform cluster page's GitOps panel shows its source error the same way. gs-react exports `mimirPollingOptions`.
- 8a0680a: The Agent Platform shell has a Software section at `/software`, off unless `gs.features.softwareSection.enabled` is set: a rail item below Platform and a page whose Apps tab lists the workloads the classic Deployments list shows, from the same sources, with search, the classic list's filters as dropdowns, a column picker and sortable headers, 50 apps a page. ui-react's `ShellPage` takes `width="full"` for a data-heavy list (no maximum, the gutters kept), which the Apps list uses, and ui-react exports `Pager` (first, previous, next and last page, the range and the page shown), `usePageParam`, which keeps the page in `?page=`, and the helpers `pageOf`, `clampPage`, `pageCountOf` and `LIST_PAGE_SIZE`. The gs plugin exports `SoftwareAppsPanel`, `SoftwareAppsProvider` and `useSoftwareAppsCount`; its `DeploymentsDataProvider` takes the installations to read as a prop and reports the installations whose Apps or HelmReleases it could not read (`unlistedInstallations`) and those whose OCIRepositories it could not read (`incompleteInstallations`), and the classic Deployments page is unchanged. The fixture data set has apps from each source (`buildApps`), which gs's fixtures serve as App, HelmRelease, HelmRepository and OCIRepository objects and Mimir workload series.
- 7d5a160: The Software section has a Catalog tab at `/software/catalog`, after Apps and behind the same `gs.features.softwareSection.enabled`: the software catalog the classic `/catalog` shows, filtered, searched, sorted and paged by the catalog backend, 50 entities a page. It opens on Components. It has search, the classic page's filters as dropdowns (Kind, Type, Owner, Lifecycle, Tags, Namespace), a column picker and sortable headers. Its view is kept in the address. The gs plugin exports `SoftwareCatalogPanel`. ui-react exports `ListToolbar`, the search, filter bar and column picker of a full-width list, which the Apps list now uses too, and `LIST_SEARCH_MAX_WIDTH`. A filter option's `count` is optional. `TagList` takes `oneLine`, which shows as many tags as fit the width and then "+N", for a table cell that keeps its row height, and its "+N" names the hidden tags in its tooltip. With `gs.fixtures`, the catalog's `CatalogApi` serves the fixture data set's software catalog (`buildCatalogEntities` in gs-common, `catalogFixtureApi` in gs's fixtures).

### Patch Changes

- 313a4fa: The skill catalog says when private skill repositories are left out of it, and Connect signs the person in to their Git host so that they are listed. The agent form names, per Git host, the credential an agent clones its private skills with.
- c0113f8: The New agent and Edit agent Tools step names a muster server of an organization namespace (`agents-<name>-<random>`) as muster does, `<namespace>/<name>`: an organization's agent is offered its own organization's servers, marked "The organization's own connector", and never another organization's, and a chosen one is saved as `server:<namespace>/<name>`. A server of an organization that the person leaves by choosing another organization or installation is taken out of the selection. The muster plugin exports `connectorAuthName`, muster's name for a server, and fixture mode serves one connector in each ready organization's namespace.
- 6ead71e: A session turn that kagent marks completed although the model returned no output now shows "This turn ended without an answer" in its place, with the model's stop reason when the runtime recorded one, instead of the person's message with nothing under it. Fixture mode seeds a session in that state, "Turn without an answer".
- 78e874d: On the session page, a turn's tool activity stays folded under its summary line while the agent works, too: the line turns and counts the steps as they land ("Used 2 tools · 5 steps"), and opening it shows the steps so far, which keep coming. The "Show tool activity" switch is gone from the session's meta line: tool activity always shows, folded, and a choice stored from the switch is ignored. `AgentPlatform.toolActivityChanged` is no longer a portal event. In fixture mode, the "Turn running" session's turn lands its tool calls one by one.
- d0f4197: Entering a model key or a credential opens credential-api's page in a new window, and the portal waits until the key is saved there. `AgentPlatform.organizationCredentialSaved` (analytics-react) reports a saved key, with its mode. A person's Cancel or decline on such a page ends the call in `MusterInputNotAcceptedError` (muster-react) instead of the server's answer.
- 5ef5343: Customize › Credentials lists the Secret and key references of models and kagent EgressPolicies in the platform and member organizations. It links to consumers, reports available resolution status, and gives authorized members access to the existing credential replacement flow.
- 913c030: Egress on a coding Harness (Claude Code, Codex, a custom image) is no longer presented as the agent's own to edit. The agent page's Configuration card shows it as Network access, set by the platform for its runtime, instead of Extra egress; the edit review no longer lists the platform's origins as Extra egress; Blocked outgoing connections no longer says to allow a destination in the agent's network access, and points to each destination's page, whose remedy for an agent on a coding Harness now also links Start a session with that agent. Fixture mode runs one agent on a Claude Code Harness, with refused connections beside an agent on the platform Harness.
- b3c8677: Fixture mode serves the agent gateway's metrics, outside production builds only: with `gs.fixtures`, a fixture `MimirApi` evaluates the pages' PromQL over gateway series derived from the base data set (the agents with sessions, their default model, the person and two teammates), so Usage · Overview, Cost and Your sessions show spend, tokens, calls and gateway health without an observability stack. A query it cannot evaluate answers no series, with a console warning. The person's model cost on Your sessions runs the backend's queries through it, and the backend and fixture mode decide from the answers with the same code, now in `@giantswarm/backstage-plugin-agent-platform-common` (`modelCostQueries`, `modelCostOf`, `callerEmail`). `MimirClient` refuses to query without a token itself, instead of the Mimir hooks, and `@giantswarm/backstage-plugin-gs/fixtures` exports `MimirFixtureApi` for tests.
- 371fda2: Fixture mode serves kagent, outside production builds only: the session lists, Usage · Your sessions, a session's page and the New session dialog show sessions without a cluster, with conversations recast from the recorded kagent answers, newest turns in every state (completed with an attachment, running, waiting on an approval or on answers, failed, canceled, runtime lost), and a session started from the dialog opens and replays its first turn from a recorded stream. Answers, cancels, renames and deletes are kept in memory until the page reloads. The data set of `@giantswarm/backstage-plugin-gs-common/fixtures` gives each session the state of its newest turn and each installation a session per turn state; `@giantswarm/backstage-plugin-agent-platform-common/testFixtures` exports the recorded approval, canceled and stream answers. The session states and usage summaries' selection and rollup move from agent-platform-backend to `@giantswarm/backstage-plugin-agent-platform-common`, so the backend and fixture mode compute them with the same code; what the backend answers is unchanged.
- d97c11d: Fixture mode serves workspace-manager, toolchain-manager and skill-manager, outside production builds only: their tools answer from the base data set, so the Workspaces, Toolchains and Skills tabs, their detail and edit pages, and the New session dialog's workspace and toolchain pickers show data without a cluster. The data set of `@giantswarm/backstage-plugin-gs-common/fixtures` gains builders for provider owners and repositories, workspaces, toolchain sources and toolchains, and skill repositories. Writes are kept in memory until the page reloads; a sync runs for a few seconds, and a new toolchain's pull request moves through its checks.
- 859651d: Fixture mode serves model hosting, outside production builds only: model-manager's and cluster-manager's tools and the fixture `ModelManagerApi` answer from the base data set, so Model hosting's Running models, GPU pools and Model cache, and its Serve, Import, Pull, Add backend and Add GPU node pool flows show data without a cluster. The data set of `@giantswarm/backstage-plugin-gs-common/fixtures` gains model-manager backends, GPU clusters with pools and cache claims, and hosted models. Writes are kept in memory until the page reloads; a serve moves through its phases, a pull and a new pool finish after a few seconds. A fixture MCP server can declare the input schemas `describeTool` answers.

  Model hosting no longer logs React's "changed size between renders" warning once the environments that can download models are known.

- 3b65ce4: Fixture mode serves muster's data, outside production builds only: the connectors in every state, their tools, resources and prompts, the person's sign-in status, toolsets and presets, the workflows and their runs with steps and statistics, and MCP usage and latency, all from the base data set; the unreachable installation's reads fail as they do for real. `@giantswarm/backstage-plugin-muster/fixtures` exports the `MCPServer` and `Workflow` objects the fixture Kubernetes API lists, and the fixture data set has toolset presets.
- 959b908: Fixture mode serves scenarios, outside production builds only: `?fixtures=empty`, `many`, `long-names`, `loading` or `error` on any page switches the data set of the Agent Platform's and the Kubernetes fixture APIs without a restart, and `?fixtures=base` goes back. In `error`, muster fails with its own signed-out, unauthorised and unreachable errors. The persisted query caches of another scenario are never restored.

  The Toolchains tab and the New toolchain page say "Toolchains could not be checked" when no environment's Muster could say whether it runs the toolchain-manager, with why (a refused sign-in, an ended session, no answer) and a Retry, instead of reading forever. muster's `useMusterServerAvailability` reports each installation's error (`errorOf`).

- 21927b0: Fixture mode seeds a session waiting on muster's approval link, decided inline in the chat, and one waiting on a connector sign-in link. The fixture approval has a long, multi-line value.
- d49c447: In fixture mode, the organization on `meadow` that the guest is an admin of has a model whose key is missing (`claude-haiku`) in its namespace and in its public namespace, so its Models tab and Public models each show an Incomplete model, which Replace key turns Configured once the key is saved. On `fennel`, a second agent (`writesWithdrawn` in the data set) reads unconfirmed from 10 seconds after agent-manager's fixture first reads it, so Update all skills to latest…, opened 15 seconds after its page loads, says "You can no longer change this agent". The fixtures subpath of `@giantswarm/backstage-plugin-gs-common` exports `INCOMPLETE_ORGANIZATION_MODEL`.
- 3a928db: In fixture mode, every seeded agent, connector, workspace, toolchain and toolchain source carries a `shows` note worded as its page shows its state ("Deploying: the agent's release did not become ready", "Sign in needed", "Not synchronized yet"), and `docs/fixtures-index.md` lists their paths in the base data set. The data set marks the agent whose Flux labels agent-manager cannot confirm and the one with a seeded approval exception (`FixtureAgent.seeded`), and the fixtures subpath of `@giantswarm/backstage-plugin-gs-common` exports `ORGANIZATION_PULL_REQUEST_INSTALLATION`, `OLDER_AGENT_MANAGER_INSTALLATION`, `UNCONFIRMED_AGENT_INSTALLATION`, `WITHOUT_TOOL_APPROVAL` and `AgentSeed`, from which agent-platform's fixtures take their installations.
- 358d58d: In fixture mode, every seeded model and every model hosting backend, served model, GPU cluster, GPU pool and cache claim carries a `shows` note, and `docs/fixtures-index.md` lists them under Model, Model hosting: Running models, GPU pools and Model cache, each with its path in the base data set. The models are now records of the data set (`models`), which agent-manager's fixture serves as before. The fixtures subpath of `@giantswarm/backstage-plugin-gs-common` exports `FixtureModelConfig`, `ModelState`, `MODEL_STATES` and the seeded models' names.
- c59425b: In fixture mode, every seeded organization and installation carries a `shows` note, which its record type requires: an organization's says what its page shows in its state (and, while ready, for the person's role there; on the unreachable installation, that it did not answer), an installation's whether the portal reaches it. `docs/fixtures-index.md` lists them under Organization and Installations, and its test fails when their notes don't each say something distinct. An installation now carries its `governance` mode, which muster's fixture reports; notes describe an item as seeded. The fixtures subpath of `@giantswarm/backstage-plugin-gs-common` exports `GovernanceMode` and `organizationShows`.
- f28862b: In fixture mode, every seeded session is named after the state it shows ("Approval pending", "Turn running", "Runtime lost") and carries a `shows` note, which its record type requires, and each installation has a session with a user message long enough to collapse behind Show more, and the agent's answer to it. `yarn fixtures index` writes `docs/fixtures-index.md` from the notes: per page, each state with its path in the base data set; a test fails when the committed index is out of date, or when the sessions' notes don't each say something distinct. The fixtures subpath of `@giantswarm/backstage-plugin-gs-common` exports `FixtureShows`, `SESSION_MESSAGES` and `SessionMessage`.
- bba7299: In fixture mode, every seeded muster workflow and every seeded cluster of the Platform section carries a `shows` note, which their record types require: a workflow's says whether it has a validation warning and how the Workflows list shows its source, category and tags; a cluster's says what its page shows first (the management cluster of the environment, creating, deleting, GPU, Azure, through GitOps or by hand), then Kubernetes past its end of life, a Karpenter pool, a node not ready and a Gateways tab of older bundles where it has them. `docs/fixtures-index.md` lists them under Workflow and Cluster, with each path in the base data set. The fixtures subpath exports `FIXTURE_INDEX_PAGES` (with `FixtureIndexPage` and `FixtureIndexRow`) and `fixtureClusterNamespaceOf`, so tests of the plugins can check each path against what their fixture APIs serve.
- 6d4ec97: Fixture mode seeds a session "On a ChatGPT subscription" per installation, whose agent runs on the person's own ChatGPT login (a `chatgpt` ModelConfig in its namespace), with muster reporting the login connected. The gateway metrics leave that agent's calls unpriced.
- 1cb96a7: Fixture mode seeds a session whose newest turn reports one usage total over several model calls, as the claude Harness does ("Turn total over several calls").
- a7ecd9d: Keep the Workflows list and the Your sessions "By agent" table within their cards. The Workflows list shows all seven columns on a wide screen; in a narrower card it shows four, with each workflow's category, source and tags under its name, and stacks the rows below that. It takes no room for Category or Tags when no workflow listed has one. The By agent table keeps every figure on the row at every width: in a narrower card the turns and the reported cost show under the agent, and below that each agent is a stacked row with its sessions, turns, tokens, cost and reported cost.

  `useFittingColumns` passes `columnsFor` the layout, `'full'`, `'narrow'` or `'compact'` (was a boolean), and while compact returns the compact columns with its minimum widths, each overridable with the new `compactMinWidths` option. The fixture data set gives workflows a category, tags and GitOps provenance, and some agents a runtime that reports a cost.

- 1e6e97f: `already_exists` is one of model-manager's refusals.
- 4988051: On an organization's page, Add member and Remove are now offered only to a person the cluster lets write the organization's RoleBindings, each by the verbs its tool writes (create and update to add, update and delete to remove); a person who may do neither reads "Only the organization’s admins add and remove members." instead, and the table has no empty Remove column; when the check fails, neither the actions nor the note show. `useSelfSubjectAccessReview` now also returns `isError`, to tell a failed review from a no. Delete organization and Erase now are offered only when the cluster also allows `delete` on that Organization, as `delete_organization` checks. Fixture mode answers these access reviews by the person's role, and its new `no-org-create` scenario shows the Organizations page to someone who may not create an organization.
- 2dd00c9: The organization page no longer has an Agents tab: an organization's agents are on Customize › Agents, with the Owner filter, and the tab's old address opens the organization's Members. Moving an agent between an organization and public is now in the agent page's actions menu, as Make public… on an organization's agent and Limit to <organization>… on a public one, offered to the organization's admins only; the dialog says who can use the agent afterwards, and the page then opens at the agent's new address. The New agent form's Owner field offers Organization and Public to an organization's admins, Public listing the organizations whose public namespace they may create agents in; one without a public model yet is shown, not picked, with a link to add one. The agent page's Owner, and the owner of a public connector on its Tools tab and in the New agent form's Tools step, name the organization by its display name.
- 23b1bed: An organization whose Flux labels agent-manager cannot confirm (`gitOpsUnconfirmed`, agent-manager 4.3 and later) is changed as one applied from git: Delete organization opens a pull request, and its admins and content are changed by pull request. The Admins section and the delete dialog say why, with agent-manager's reason under "What agent-manager reports".

  gs-common's fixture data set marks the organization that agent-manager's fixture seeds Flux labels it cannot confirm on (`FixtureOrganization.seeded`, `OrganizationSeed`).

- 416b463: Where `gs.features.platformSection.enabled` is set and the installation has Mimir, a Platform cluster's page has a Gateways tab (`/platform/clusters/<installation>/<namespace>/<name>/gateways`), after Node pools: a table of the cluster's Gateway API Gateways with one status each, one selected (`?gateway=<namespace>/<name>`, the first by default) with its listeners, HTTP routes and Envoy Gateway policies below, the routes and policies no Gateway takes in a section of their own, and a finder that finds a Gateway by a hostname, route, backend or policy on it. Without Mimir there is no such tab, and its address opens Overview. Fixture mode serves three Gateways per ready workload cluster, one of them not programmed, and a route on two Gateways.
- 719239c: A message kagent did not take because the session's runtime was still being resumed is no longer shown as "This session is still working on the previous turn" with Stop the turn. The backend answers it as a 503 with `Retry-After`; the session page sends the message again for up to 45 seconds, saying "The agent's workspace is being restored. Sending again…", and then hands it back with Send again. An answer to a question or an approval goes the same way; once its retries are spent the question card says the answer was not sent, with Send again. New fixture scenarios `send-not-accepted` and `send-never-accepted` show both outcomes.
- 313a4fa: The skill catalog says when private skill repositories are left out of it, and Connect signs the person in to their Git host so that they are listed. For private skills from a host other than github.com the agent form names the credential the agent fetches them with, the installation's for that host or its own, and says when it needs one or the installation's no longer works.
- b0f7be8: A Software app's page has a Routes tab where its environment has Mimir: the hostnames of the HTTPRoutes in the namespace it runs in, each a link that opens in a new tab, with its certificate's state and expiry. A certificate that expired or expires within two weeks is also a warning above the table.
- 7bd3a8c: A catalog entity tagged `helmchart` has a Deployments tab on its page in the Software section: where its charts run, as rows of the Apps list, each opening its app's page. Fixture mode gains the `kubernetes-error` and `kubernetes-partial` scenarios, and the fixture catalog has entities with charts.
- db30c57: Add a catalog entity's page to the Software section, `/software/catalog/<kind>/<namespace>/<name>`, for every kind: a header with Inspect with AI (Troubleshoot with AI where the catalog reports errors), Use template on a template, and a ⋮ menu; an Overview with a panel per relation and a facts column; and the Dependencies, Definition and Graph tabs. The Catalog list's rows open it, and its Owner cells open the owner's page. The fixture catalog now has relations, links and annotations, and counts ownership per owner.
- f37a3f1: Starting a Session in a workspace without the grant of the workspace-manager's provider App now shows the sign-in card for the App instead of nothing: muster answers that call with its `auth_required` error naming the Apps, which muster-backend now passes on in its 401 (`error.apps`). The toolchain pages read the same answer as `grant_required` and show their sign-in. A start in a workspace that fails any other way now says "Session not started" with the reason. In the sign-in card, "Start without workspace" now sits directly beside the sign-in button, with the hint under both.

## 0.23.0

### Minor Changes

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

- 5ded107: A Tags field the installation does not offer (an older muster or agent-manager) no longer yields a problem, so an edit of a connector with more than 50 stored tags on such a muster no longer bounces from Sign-in back to Connect. Tags under five characters are no longer offered as near-duplicates of each other (`docs`, `dogs`). `TagVocabularyProvider` and `SharedTagsProvider` move to their own component directories; muster's `useConnectorGroupPaths` is now `useConnectorListPaths`, and `useTakesDisplayName`/`useTakesTags` are one `useToolTakesArgument`.

  The 50-tag limit is checked as muster checks it (`exceedsTagLimit` in gs-common): a list past 50 is refused only when it holds a tag not already stored, so an unchanged or shortened list of tags written elsewhere goes through, and a create takes at most 50. gs-backend's skill pull request checks it against the SKILL.md's stored `metadata.tags` (a 422) instead of capping every request at 50.

- 5ded107: The tag rule lives in `gs-common` (`TAGS_ANNOTATION`, `MAX_TAG_LENGTH`, `MAX_TAGS`, `TAG_PATTERN`, `isValidTag`, `parseTags`), which `ui-react` re-exports and gs-backend checks skill tags against. A skill edit that changes the tags of a SKILL.md whose `metadata.tags` is not a comma-separated list of tags (a YAML list, or a part like `on call`) is refused with a 422 instead of dropping what the form could not show.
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

- 4c53a2b: Name the tool, its MCP server and the installation on a muster tool error, and give each known kind of failure its status: the refusals of agent-manager, model-manager and workspace-manager and muster's refusals of a connector write answer 4xx and no longer reach Sentry, a muster rollout's interruption is logged at info and answered with a 503 the muster, plans and roadmap pages retry, and a timeout (504), a server muster holds no connection to (503) and a missing tool (502) stay reported. Sentry groups muster tool errors by kind and tool, or by server for the kinds that belong to a whole server. The muster pages no longer retry a refusal. platform-capabilities and repositories no longer show muster's own failures as the manager's refusal. `gs-node` adds `MUSTER_TOOL_ERROR_STATUS`, `musterToolErrorKindOf`, `musterServerOfTool` and `markReported`; `gs-common` adds the refusal registry (`mcpToolRefusalOf`, `parseToolErrorCode`). bot-prs keeps offering the marge sign-in for a missing tool or a lost connection.

## 0.22.0

### Minor Changes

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

- 21ae39b: Export `ReleaseReadinessFlags` and `releaseReadinessFlagNames` — the release
  blockers `AppReadinessProcessor` writes into `giantswarm.io/readiness-flags`.

  That annotation has two authors: `backstage-catalog-importer` merges its enforced
  chart-metadata gaps into the same list. Consumers have to tell the two apart to
  attribute each flag to the verdict it came from, and they do so by recognising
  these names, so they belong in one shared place rather than being duplicated on
  each side of the package boundary.

- 2fa183d: New `BuildStatusProcessor`: records whether a component's default branch
  builds, as the `giantswarm.io/build-status` label (`passing` / `failing` /
  `unknown`), the confirmed failing checks in `giantswarm.io/build-failing-checks`
  (a JSON array, since check names contain commas),
  the branch in `giantswarm.io/default-branch`, and `BUILD-RED` merged into
  `giantswarm.io/readiness-flags` when failing. Off by default
  (`catalog.processors.buildStatus.enabled`).

  GitHub hangs commit statuses off a SHA, so a red from a branch cut off main, a
  merge-queue branch or a tag shows up on main. Each failing status is therefore
  resolved through the CircleCI build behind it and counted only when that build
  really ran on the default branch and really reached a verdict; tag builds and
  other branches' builds are set aside. `passing` needs positive evidence: a
  context still running, cancelled or pending on the default branch, a red that
  cannot be resolved, or a rollup whose every context was set aside is `unknown`,
  never `failing` and never `passing`; a skipped or neutral check is not evidence
  either, and where CircleCI reports to the commit only a green CircleCI build of
  the default branch is (a green pre-commit or scorecard workflow says nothing
  about whether the build runs). When a lookup fails (GitHub 5xx, CircleCI rate limit) the last known
  verdict is kept for up to a day with its original `build-status-checked`, rather than every
  affected component flipping to `unknown` for a pass. A repository GitHub cannot find writes
  nothing, and a missing GitHub token is warned about once per owner rather than
  written as `unknown`. The release verdict in `giantswarm.io/readiness` is not
  touched.

  `gs-common` exports `BuildReadinessFlags` / `buildReadinessFlagNames` next to the
  release flags, so the frontend can attribute the flag to the build rather than
  to the release or to chart metadata. `TtlCache` moves to
  `catalog-backend-module-gs/src/util` and is shared by both processors.

- e5bd97a: The Installations page shows every installation's versions again. The backend reads only the installations it can read as the signed-in person (the main installation, the ones the cluster token broker covers, the ones the Kubernetes plugin authenticates to itself) within one 15-second deadline per installation, and leaves the others (their own OIDC sign-in, a `backendUrl` override) to the browser, as before. An expired session shows "Not signed in", a failed read a short status with the details on hover, and the answer is no longer persisted to the browser's storage, where the next person to sign in on the same browser saw it. The subject token header and the endpoint's types live in `gs-common`.
- 846f143: A person who has not signed in to cluster-manager sees "Sign in to
  cluster-manager to see GPU node pools" with its Sign in on the GPU capacity
  and model cache views (and on Add GPU node pool's cluster list) instead of an
  authentication error, and the view fills in once the sign-in lands. Every
  `401` from muster-backend now says why in `error.reason`
  (`server_sign_in_required` with the server, `token_missing`, `token_expired`,
  `token_rejected`) and is logged with it. The muster client refreshes the
  forwarded token ahead of its expiry, sends a call once more after a refresh
  for a refused token, and no query retries a muster `401` with backoff. New
  exports: `ConnectorSignInAlert`, `splitConnectorSignIns`,
  `musterSignInRequiredOf`, `musterUnauthorizedInfoOf`, `isMusterAuthFailure`,
  `shouldRetryMusterQuery`, `MusterUnauthorizedError` and the
  `MusterUnauthorizedReason` type (muster); `MusterUnauthorizedError` and
  `toMusterUnauthorizedError` (gs-node); `MUSTER_UNAUTHORIZED_REASONS`,
  `MUSTER_TOKEN_REASONS`, `isMusterUnauthorizedReason`,
  `MUSTER_TOKEN_EXPIRED_TEXT` and `MusterUnauthorizedReason` (gs-common, the
  contract both sides share).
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

- 103014c: The Version History card and tab list only stable releases by default. A "Show all" switch brings back release candidates and dev builds. Stable means a semantic version without a pre-release part (`isStableVersion` in `gs-common`).

  The backend parses and compares versions with `@giantswarm/semver-ts` instead of npm `semver`, so tags are read the way Flux reads them (Masterminds/semver): `sortVersions` in `gs-node` now also drops tags that are no version, and accepts incomplete ones such as `1.2`. GitHub release tags in the app readiness check are still parsed strictly, so a date-named release is not mistaken for a version.

  `ContainerRegistryService.getTags` without a `limit` now follows the registry's pagination (`Link: rel="next"`), so the version history lists every tag instead of the 100 most recent ones ACR returns on its first page. With a `limit` it stops once it holds that many tags, which for the catalog processors' limit of 500 is a single request. The OCI path now honours `limit` and asks for pages of 1000 tags, as the ACR path asks for 999.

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

## 0.21.1

### Patch Changes

- 610ead0: Add `LatestOciReleaseProcessor` that annotates `Component` entities carrying `giantswarm.io/helmcharts` with `giantswarm.io/latest-release-tag` and `giantswarm.io/latest-release-date` from the referenced OCI registry. For multi-chart entities the highest-semver stable tag wins; prerelease tags are skipped. Toggle via `catalog.processors.latestOciRelease.enabled`.

  Introduce a new `@giantswarm/backstage-plugin-gs-node` node-library package and move the container-registry client code (`ContainerRegistryService`, `AcrRegistryClient`, `OciRegistryClient`, `RegistryAuthClient`, `RegistryError`, registry utils, and `containerRegistryServiceRef`) into it so it can be shared between `gs-backend` and the catalog module. Move `parseChartRef` from `plugins/gs` to `gs-common` so it can be used backend-side.

## 0.21.0

### Minor Changes

- ebd466f: Update Backstage dependencies from 1.47.3 to 1.48.2.

## 0.20.1

### Patch Changes

- b1b1b7a: Move GitOpsCard and related utilities from gs plugin to flux-react.

## 0.20.0

### Minor Changes

- d6b1c2d: Removed Kubernetes object types and types generator script.

## 0.19.1

### Patch Changes

- f740242: Added support for API version v2 of HelmRelease

## 0.19.0

### Minor Changes

- 8685deb: Added Flux overview UI.

## 0.18.0

### Minor Changes

- 2294710: Updated Backstage to v1.40.1.

## 0.17.0

### Minor Changes

- 7eb690b: Added possibility to configure how Kubernetes resources annotations are being displayed.

## 0.16.2

### Patch Changes

- cca7808: Fixed source reference namespace for Kustomization objects.

## 0.16.1

### Patch Changes

- 673eb67: Improved ReleasePicker scaffolder field to allow to filter releases by provider.

## 0.16.0

### Minor Changes

- df8b489: Added Cloud Director support.

## 0.15.0

### Minor Changes

- 09bae90: Updated Backstage packages to v1.38.1.
- d121c2e: Updated dependencies.

## 0.14.0

### Minor Changes

- 93f0340: Added GitOps indicator to the Deployment details pane.

## 0.13.0

### Minor Changes

- 1aad32a: Handle cluster creation state.
- 1aad32a: Added custom scaffolder action to apply manifest to a cluster.
- 1aad32a: Added InstallationPicker, OrganizationPicker, ReleasePicker scaffolder fields.

## 0.12.0

### Minor Changes

- f42edd2: Updated Backstage to v1.37.0.

## 0.11.0

### Minor Changes

- 6ed2cbb: Made GitOps indicator link configurable via app configuration.

## 0.10.0

### Minor Changes

- 9e6f3c1: Backstage was updated to v1.36.1.

### Patch Changes

- f99862c: Refactored how GS Kubernetes API is used.
- c5d9972: Enable default auth policy.
- e06b6cd: Update dependencies.
- f99862c: Refactored data fetching hooks to share common logic.

## 0.9.0

### Minor Changes

- d5e7820: Added "Managed through GitOps" indicator to cluster details.

## 0.8.1

### Patch Changes

- 0b15773: Fixed how cluster type is determined for deployments.

## 0.8.0

### Minor Changes

- 60cf504: Split SOURCE column in deployments table into SOURCE and CHART NAME.
- 60cf504: Fixed missing values in CLUSTER column in deployments list.
- 60cf504: Added links to cluster details from deployments table and deployment details pane.
- 60cf504: Added CLUSTER TYPE column to deployments list.

## 0.7.3

### Patch Changes

- b5f0dcb: Changed AWS ACCOUNT ID column in clusters list to display value with color hashing and link to AWS account.
- 055dcb4: Changed CLUSTER APP column in clusters list to display provider specific cluster app version.

## 0.7.2

### Patch Changes

- e671231: Fetch only supported infrastructure cluster identity resources.

## 0.7.1

### Patch Changes

- 9243e49: Fetch infrastructure cluster resources only for supported providers.

## 0.7.0

### Minor Changes

- 20eab6a: Added column AWS ACCOUNT ID to clusters list
- 20eab6a: Added column LOCATION to clusters list

## 0.6.0

### Minor Changes

- ca553ba: Update Backstage packages to v1.34.2

## 0.5.0

### Minor Changes

- 3cd9851: Update dependencies.
- cebd404: Update Backstage to v1.33.5.

## 0.4.0

### Minor Changes

- f508faf: Update Backstage packages to v1.32.5.

## 0.3.0

### Minor Changes

- 291a42f: Add script to autogenerate TypeScript types for K8s resources.
- 291a42f: Refactor K8s resources management.

## 0.2.0

### Minor Changes

- b2b5cce: Update Backstage packages to v1.31.3
- 9aaa464: GS plugins were renamed in preparation to publish them.
