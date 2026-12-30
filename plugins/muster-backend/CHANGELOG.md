# @giantswarm/backstage-plugin-muster-backend

## 0.4.0

### Minor Changes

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

- 8a2faea: Usage › Connectors loads faster. The muster backend reuses a complete usage answer for five minutes per installation, window, connectors and signed-in user, across page reloads, shares one read between identical requests, and serves each tool's p95 latency from the new `GET /usage/tool-latency`, so the figures no longer wait for the slowest query. The muster plugin's `MusterApi` gains `getMcpToolLatency`, the tool tables fill in their p95 column when it arrives, and the usage reads and the shell's tag lists are reused for five minutes, and the serving layer's node list for a minute, instead of being read on every mount. The usage read finds the prometheus server once per person, and reads the week before the window apart. The settings storage shares one read between components that subscribe to a key together, and reuses a "not set" answer for a minute while the key's change announcements are being received.
- 21927b0: Decide muster's tool approvals in the chat: the approval page link shows the request inline with _Approve_ and _Decline_, posted through `POST /api/muster/approvals/decision` with the person's token and the digest shown. Needs muster's `approval.trustedClients` to name the portal's OAuth client.
- c820339: `gs.installations.<name>.agentPlatform` configures per-installation routing through `muster.enabled`, `kagent.enabled`, and the shared `agentgateway.origin`. The existing kagent allowlist and explicit endpoint overrides retain precedence. A tunnel changes the backend connection address while the browser keeps the public muster address.

  Manager availability waits for the configured muster inventory before listing servers.

- 21927b0: The muster backend forwards only the signed-in person's own token (403 otherwise) and sends the portal's workload token only to `muster.workloadInstallation`; other installations get no inline approval or handoff.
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

- 21927b0: Open muster's approval page and sign-in start from the chat without signing in again, using a one-time handoff ticket from the muster backend (`POST /handoff`); without a ticket the old behaviour stays.
- a05070d: Tool calls from the portal declare MCP URL mode elicitation (protocol 2026-07-28). When muster answers that the person must open a page first, a sign-in to the tool's server or a server's own page such as credential-api's key page, the portal shows it in the consent dialog and sends the call again with the person's answer (accept, decline or cancel). The same page asked by the same server is not asked about again for two minutes. `MusterMcpClient` calls that pass `urlElicitation` run on `@modelcontextprotocol/client` and throw `MusterInputRequiredError` (428) for muster's `input_required` answer. `gs-common` adds the wire types (`MusterInputAnswer`, `MusterUrlElicitation`, `inputRequiredBodyOf`) and now holds `musterServerOfTool`, which `gs-node` re-exports. `MusterApi.callTool` takes an optional `signal`, which also cancels a retry muster holds until a sign-in completes, and a tool's Run shows Cancel while a run is pending.

### Patch Changes

- 21927b0: Tool approval per agent: _How it asks_ pills (`Allow · Ask · Block`) on the new-agent Tools step and the agent edit, saved through agent-manager's `create_agent`, `update_agent_access` and `set_agent_approval`; approval shown on the agent's Tools tab, Overview and the connector's _Allowed for_.
- dfc4bdf: The cluster-token route coalesces exchanges per person, installation and subject token. Failed broker responses are cached for `gs.clusterTokenBroker.failedExchangeTtl` (default 30 seconds, `0s` disables it); transport failures and the new `broker_timeout` reason are not cached. Broker requests have a 10-second deadline, form-encoded client credentials, redirect rejection and validated token responses. `invalid_grant`, `invalid_token`, muster's `invalid_request` (RFC 8693 §2.2.2) and Dex's `access_denied` count as a rejected subject token (`subject_invalid`); Dex's `invalid_request` (a malformed request) and a bare 401 map to `exchange_failed`, and a 429 to `broker_unavailable`. Cached cluster tokens are keyed by the subject token's hash too, so a token minted for one session is never handed to another. The frontend knows `broker_client_invalid`. A rejected subject token, muster reachability refusals and failed refreshes log at `info`; broker faults (client authentication refused, 503, an exchange the broker rejects, an invalid token response, a timeout, an unreachable broker) stay at `warn`. No log carries broker response bodies or identity values. `gs-node` exports the in-memory `SharedCallCache` used by token exchanges and muster usage reads.
- 9d0f295: The usage cache no longer shares answers between people signed in as the guest user, and looks the prometheus server up again after a read through it failed. The settings storage no longer reuses a "not set" answer: subscriptions that start together share one read, and every later subscription reads what is stored now.
- 21927b0: The inline approval card shows everything muster's view covers, keeps Approve and Decline inert until seen for a second (Approve until all collapsed values are opened), and the muster backend sends the portal's workload token (`muster.workloadTokenFile`) as muster requires.
- 91515f9: Use MCP tools for inline approval reads and decisions, with isolated person and workload credentials for each interaction. Upgrade Muster to expose `core_approval_get` and `core_approval_decide` before deploying this portal version. If inline approval is unavailable, use Open in Muster.

  Bound discovery, initialization, approval operations and session cleanup by one deadline. Validate structured approval answers and distinguish authentication, HTTP, protocol and timeout failures without retrying decisions.

  Validate every required approval display field and nested entry using a shared view contract. Report unconfirmed decisions without claiming that no decision occurred.

- b76a24c: The Installations page (`page:gs/installations`) takes the columns of other plugins through its `columns` input, and platform-capabilities attaches its capability columns there instead of being imported by gs. `gs-react` adds `InstallationColumnsBlueprint`, `installationColumnsDataRef` and the types `InstallationColumns`, `InstallationRow` and `UseInstallationColumns`. BREAKING (`@giantswarm/backstage-plugin-platform-capabilities`): `useInstallationCapabilityColumns` and `InstallationCapabilityColumns` are no longer exported; the plugin's `installation-columns:platform-capabilities/capabilities` extension provides the columns. gs no longer declares a dependency on the flux plugin, and muster-backend declares its dependency on gs-common.
- dcab50b: `callTool` takes `urlElicitation: false` for a call whose page the caller opens itself: the call declares no URL elicitation to muster, is sent once and puts no page to the person. muster-backend's `/call` and `/call/progress` take the same `urlElicitation: false` in their body and refuse it together with an `input` answer.
- 21927b0: `muster.installations[].publicUrl` names where an installation's muster serves its pages when not on the host of its `url`; the session page returns from approval and sign-in by it.
- eccf6ce: Opening an MCP session to a muster now has one deadline for the whole sequence, `MUSTER_SESSION_OPEN_TIMEOUT_MS` (5 s): protocol discovery, the fallback to `initialize` and every connection they open. Before, only each connection was bounded, and a cold call to an endpoint that never answered took about 16 s. A 404 while opening the session now reads "no MCP endpoint answers at this address" instead of "the MCP session was lost", and the call is not retried. `MusterUnreachableError` carries `reason` and `endpointUnreachable`, and `ReachabilityCache` gains `markUnreachable(url, reason)`.

  When an installation's address has no reachable MCP endpoint (the connection fails, or it answers 404), muster-backend refuses the next calls to it at once, for the reachability cache's negative TTL, instead of waiting for the same failure on every call. A session that only missed the deadline is not refused: that call fails and the reachability probe checks the address again.

- b10a9b6: Read the connector usage from muster's recorded usage series (`muster:downstream_tool_calls:increase5m` and the duration buckets, giantswarm/muster#2086) where they exist, and from the raw series before they start or where muster does not record them. On the raw series every muster pod adds its own series, which made a 30-day Connectors tab take about 20 s.
- 3bcb127: Allow continuing the agent wizard while toolset checking is pending, bound filter requests to five seconds, and return toolset validation refusals as HTTP 422.
- 287e3f5: Allow larger toolsets using the installed chart's selector cap and Muster's validation. Block Continue only when Muster refuses the toolset; when Muster does not answer, show the failure with a retry and let the person continue. Send selections as JSON so Unicode names fit the transport.
- 47dfe35: Read connector usage with grouped call counts while preserving daily buckets, cacheable histogram range queries and query failure fallbacks. Read complete MCP query results so larger histogram responses are not truncated.
- ae00960: An installation whose muster the portal cannot reach no longer makes people wait. `ReachabilityCache` reports an endpoint unreachable only after two failed probes in a row (`UNREACHABLE_AFTER_FAILED_PROBES`), so muster's and kagent's `/installations` no longer report a distant installation unreachable for one late answer. muster-backend answers a call to an installation the probe reports unreachable at once with a 503, "not reachable from this portal", without a connection attempt or a warning; the probe allows a muster as long to answer as a call has to connect. gs-node exports `MUSTER_CONNECT_TIMEOUT_MS`, and `MusterUnreachableError` names its `installation`. Connections to muster time out after 5 s instead of undici's 10 s, and the Agent Platform stops asking for the server list of such an installation, reading a list that answered 503 again only after a minute, then less and less often.
- 830d677: Resolve named Muster routes from the installation registry for backend plugins and skill sources. Keep legacy names for named bindings and retain per-user authentication when an override inherits the registry endpoint.
- f37a3f1: Starting a Session in a workspace without the grant of the workspace-manager's provider App now shows the sign-in card for the App instead of nothing: muster answers that call with its `auth_required` error naming the Apps, which muster-backend now passes on in its 401 (`error.apps`). The toolchain pages read the same answer as `grant_required` and show their sign-in. A start in a workspace that fails any other way now says "Session not started" with the reason. In the sign-in card, "Start without workspace" now sits directly beside the sign-in button, with the hint under both.
- Updated dependencies [313a4fa]
- Updated dependencies [c0113f8]
- Updated dependencies [7b2a341]
- Updated dependencies [6ead71e]
- Updated dependencies [1d76543]
- Updated dependencies [78e874d]
- Updated dependencies [f100bad]
- Updated dependencies [28ffdfe]
- Updated dependencies [4536f3d]
- Updated dependencies [dfc4bdf]
- Updated dependencies [2cd9d62]
- Updated dependencies [d0f4197]
- Updated dependencies [5ef5343]
- Updated dependencies [913c030]
- Updated dependencies [60acffa]
- Updated dependencies [c775cfb]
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
- Updated dependencies [6d4ec97]
- Updated dependencies [1cb96a7]
- Updated dependencies [baa68c7]
- Updated dependencies [7d735e1]
- Updated dependencies [c820339]
- Updated dependencies [8f89413]
- Updated dependencies [811e699]
- Updated dependencies [a7ecd9d]
- Updated dependencies [91515f9]
- Updated dependencies [b0fc821]
- Updated dependencies [1e6e97f]
- Updated dependencies [21927b0]
- Updated dependencies [dfa9f3a]
- Updated dependencies [b623ab3]
- Updated dependencies [21927b0]
- Updated dependencies [eccf6ce]
- Updated dependencies [1525b60]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [06dfa3d]
- Updated dependencies [a05070d]
- Updated dependencies [0da4230]
- Updated dependencies [4988051]
- Updated dependencies [2dd00c9]
- Updated dependencies [23b1bed]
- Updated dependencies [20e6659]
- Updated dependencies [02e9f28]
- Updated dependencies [416b463]
- Updated dependencies [8949a13]
- Updated dependencies [d29861d]
- Updated dependencies [3627dfd]
- Updated dependencies [3bcb127]
- Updated dependencies [371d5cd]
- Updated dependencies [719239c]
- Updated dependencies [313a4fa]
- Updated dependencies [129b0af]
- Updated dependencies [b0f7be8]
- Updated dependencies [7bd3a8c]
- Updated dependencies [db30c57]
- Updated dependencies [8a0680a]
- Updated dependencies [7d5a160]
- Updated dependencies [ae00960]
- Updated dependencies [830d677]
- Updated dependencies [f37a3f1]
  - @giantswarm/backstage-plugin-gs-common@0.24.0
  - @giantswarm/backstage-plugin-gs-node@1.0.0

## 0.3.1

### Patch Changes

- 06967c4: The connector wizard takes a pre-registered OAuth client's ID and secret in "Each person signs in with their own account" mode; muster stores them in a Secret bound to the connector. An edit shows the client as stored, with Replace, and asks for it again when the issuer or an endpoint changes; choosing "Existing Secret" names a Secret instead. Both choices say they are about a Kubernetes Secret of type Opaque. The existing Secret's name, namespace and data keys are checked as Kubernetes names when the person leaves the field and again on save, with the error under the field; left all empty, Existing Secret is no client, as New Secret is. The key fields show their defaults, `client-id` and `client-secret`, as placeholders. Switching between the two keeps what was typed on either side, except a typed client secret. On a muster whose create and update take no `clientCredentials`, New Secret offers no client fields and says to name an existing Secret instead. In the Advanced settings the issuer comes first, then the endpoints and scopes, and scopes are no longer greyed out before an issuer is set. The values go only into muster's create or update call: not into validation, the form's saved state, analytics or errors.

  muster-backend answers a refusal of muster's connector writes (`core_mcpserver_create`, `_update`, `_validate`) on `/call` with 422 instead of 500, so it no longer reaches Sentry: a permission muster names, an invalid definition, a name taken, muster's own rules or an admission policy's denial. muster's own failures keep their 500.

- 10604ae: Report a Muster installation that cannot be reached to Sentry once, as one
  issue per kind of failure instead of one per installation. `MusterMcpClient`
  logs `Muster MCP request failed: <reason>` with the installation in the log
  metadata and throws the new `MusterUnreachableError` (a
  `ServiceUnavailableError`). Every backend router that calls muster answers it
  503 through `musterUnreachableErrorHandler()`, with the body the error
  middleware sends, so the middleware no longer reports the same failure again;
  the plans, roadmap, platform-capabilities and repositories routers no longer
  read its text as one of GitHub's 403, 404 or 429 answers, and the GitHub token
  router logs it at `info`. A lost session that the client re-initializes and
  retries is logged at `info` instead of `warn`, and a warning says so when one
  installation, across all of the backend's muster clients, loses ten sessions
  within ten minutes. The error text the person sees is unchanged, except that
  `list_tools` still being truncated after 20 pages no longer names the
  installation.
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
- Updated dependencies [10604ae]
- Updated dependencies [5bde8bf]
- Updated dependencies [4c53a2b]
  - @giantswarm/backstage-plugin-gs-node@0.5.0

## 0.3.0

### Minor Changes

- 55e9be1: The workspace provider sign-in is one `ProviderConnectPrompt`, used inline by
  the workspace editor and by the composer's workspace start: it starts the
  grant of each provider instance's own App in muster (`core_auth_login
app=<instance>`), or the server the workspace-manager is pinned to, in a new
  tab, reads `list_providers` again when the person comes back, and tells its
  host once the instance reads connected, with the host's draft or prompt kept.
  Several provider instances, of any kind, connect independently; the composer
  starts the session once every one it asked for is connected. muster's
  `/auth/login` and `/auth/logout` take `{ app }` in place of `{ server }`, and
  `useServerSignIn` signs in to a provider App with `{ app: true }`.
- 85e7d8c: The muster and agent-platform backends report, per installation, whether its
  muster or kagent endpoint is reachable from this portal, learned from an
  unauthenticated probe (no credentials, no user data; any HTTP answer proves
  the route, DNS/connection/TLS failure or a 3 s timeout means unreachable),
  cached five minutes. `GET /api/muster/installations` and
  `GET /api/agent-platform/kagent/installations` gain `reachable: true | false |
'unknown'` and `reason`. The Sessions tab no longer queries an installation
  reported unreachable -- so its 10 s timeout and the 500 per page view stop --
  and lists it as "not reachable from this portal"; the MCP Servers tab does
  not run its session probe against an unreachable muster and says so instead
  of offering a connect that cannot help.
- 6fe84bd: A connector tool's page (`…/connectors/<installation>/<connector>/tools/<tool>`)
  is split into tabs, in the workflow page's order:

  - **Overview** (the bare address): what the tool is for, the connector that
    offers it, the name muster exposes it as, what its connector declares in the
    MCP annotations, and its input schema, folded.
  - **Run it** (`…/run`): the argument form, Run with its note and the result.
    The run and what is typed live with the page, so a look at Overview keeps
    both; while a run is in flight, leaving the page asks first.
  - **Usage** (`…/usage`): every caller's calls to this one tool over the last
    30 days: tool calls, error ratio, p95 latency, calls per day by outcome and,
    for a family, each instance's figures, with a link to the connector's Usage
    tab. muster's own tools have none.

  The "Usage in the last 30 days" section leaves the page's body for the Usage
  tab. Any other address under the tool's redirects to Overview, keeping its
  query, and the connector's Usage tab links each tool to the tool's Usage tab.

  The muster backend's `/usage` takes `?tool=` (once) to narrow every figure to
  one tool, alone or beside `?server=`. Any name muster may expose is taken,
  escaped into the selector; an empty, overlong or control-character name gets a 400.

- 2b79a0c: `/usage` takes `window=month` in place of `hours`: the UTC calendar month so far by the backend's clock, in daily steps. A daily window now ends after today also at exactly midnight. Every rollup counts only the samples inside the window: the evaluation at the window's start, which covers the step before it, is no longer added to the totals, the per-tool and the per-server calls.
- 69eaff0: `GET /tools/filter` passes a repeated `toolset=` query parameter through to muster's `filter_tools` as the `toolset` selector list, and `include_presets` as a boolean. muster owns the grammar: an unknown preset or a malformed selector comes back as muster's own error message.
- 55db519: Tool calls that report progress: `MusterApi.callToolWithProgress` hands each `notifications/progress` to `onProgress` as it arrives and rejects with `MusterAnswerCutError` when the answer ends before its result. muster-backend serves it on `POST /call/progress` as newline-delimited JSON (`progress` lines, then one `result` or `error` line); a caller that goes away cancels the call. gs-node's `MusterMcpClient.callToolWithProgress` runs the call on the official MCP SDK (`@modelcontextprotocol/sdk` 1.32.1), restarting its wait on every notification, up to 65 minutes.
- d200952: Surface how muster identifies itself to a server's authorization server
  during downstream sign-in (muster#1083).

  - `muster-backend`: `parseAuthLoginResult` passes through
    `structuredContent.clientIdMethod` (`cimd` | `dcr` | `cimd-fallback`) from
    `core_auth_login` challenges; older musters that don't report it are
    unaffected.
  - `muster`: the per-server Sign in affordance warns up front when the
    authorization server advertises neither CIMD support nor dynamic client
    registration (`cimd-fallback` — the sign-in may be rejected as an
    unregistered client, the Miro-style failure), and quietly notes when muster
    registered itself via RFC 7591 Dynamic Client Registration (`dcr`).

- 7518832: A connector's page gains a **Usage** tab (`…/usage`): every caller's tool
  calls to the connector over the last 30 days, from muster's dispatch metrics.
  It shows tool calls, error ratio (amber above 5%), p95 latency and how many of
  the connector's tools were called, calls per day by outcome, every tool it
  offers with its calls, errors and p95 (tools never called included), and for a
  family each instance's figures. It links to Usage → Connectors. muster's own
  page has none, since muster's own tools are not counted under a connector.

  A tool's page shows the tool's calls, errors and p95 latency over the same 30
  days, and the Details tab's "Calls this month" becomes "Calls, last 30 days":
  all three read one request, so their numbers agree.

  The muster backend's `/usage` takes `?server=` (repeatable) to narrow every
  figure to those MCPServers, and then lists every tool they were called with
  instead of the busiest 15. Narrowed to several (a family's instances), each
  connector row carries its `p95_seconds`. Where the records start
  (`data_start`) stays the installation's. `window=month`, which only the
  Details fact used, is gone, and a request that still sends `window` is refused
  with a 400 instead of being answered for 24 hours.

  The muster plugin's external route `usageConnectors` is bound by the app to
  agent-platform's Usage → Connectors.

- 5851bba: The MCP Servers picker lists the installations whose inventory has muster.
  The muster backend derives one installation per `gs.installations` entry with
  a `baseDomain`, at `https://muster.<baseDomain>/mcp`, so an installation that
  adopts muster appears without any portal configuration; `muster.installations`
  entries now override that derived list (`url`, `headers`, `prometheusServer`,
  `authProvider` per name) or add installations the fleet configuration does not
  know. `GET /api/muster/installations` reports each installation's `source`
  (`derived` or `configured`) next to its reachability; derived installations
  always require the person's token, which the frontend mints the same way as
  for configured ones (main-login token for the home installation, the
  installation's brokered token otherwise). The picker intersects the backend's
  installations with the inventory's `muster.giantswarm.io` group, home first,
  keeps a deep-linked installation while its probe is pending, marks
  installations that are not reachable from this portal, and the live-MCP
  screens (tool explorer, MCP usage, runtime state) say so instead of offering a
  connect that cannot help. A portal without `gs.installations` keeps the legacy
  single-installation setup.
- 6205cca: Add a first-class muster management section. The muster plugin now exposes a tabbed page (Dashboard, MCP servers, Workflows, Tool explorer) over a two-client model: a read-only, multi-installation Kubernetes/CRD client (reusing the clusters-page `useResources` mechanism for `MCPServer` and `Workflow` CRs across every installation that runs a muster aggregator) and the muster MCP proxy for live execution.

  - **Dashboard**: per-installation identity/health cards plus a fleet health matrix (`management-cluster` × `family`) built from MCPServer CRD status.
  - **MCP servers**: CRD-driven list grouped by management cluster/family with an auth/token-chain detail view (`spec.auth`), runtime merge from `core_mcpserver_list`, and per-server tool listings.
  - **Workflows**: CRD-driven list with step counts and validity, a step-card detail view with cross-workflow references, execution statistics, and a run + execution-history view via the MCP proxy.
  - **Tool explorer**: unified browse/search over core, aggregated (`x_<server>_*`), and workflow tools via `filter_tools`, a JSON-schema-driven execution form (`describe_tool` + `call_tool`), and a result viewer.

  The backend `MusterMcpClient` is generalised from the four hardcoded workflow tools to all muster meta-tools (`list_tools`, `filter_tools`, `describe_tool`, `list_core_tools`, `call_tool`) and made multi-installation (config-driven map keyed by installation, selected per request via `?installation=`). A config-driven read-only-by-default safety allowlist gates mutating `call_tool` invocations. The unused ReactFlow workflow-graph stack and its dependencies (`@xyflow/react`, `classnames`) are removed.

- 5f09b20: Add an "MCP usage" tab to the muster section (`/agent-platform/muster/usage`),
  showing tool-call volume, outcomes, latency, and top tools/servers for the
  selected installation.

  - The muster-backend gains a `GET /usage` route that derives the statistics
    from muster's downstream dispatch metrics
    (`muster_downstream_tool_calls_total` /
    `muster_downstream_tool_call_duration_seconds`, shipped with muster ≥ the
    release carrying giantswarm/muster#1116). The PromQL queries run through
    the prometheus MCP server federated behind the same muster installation —
    no separate Prometheus access path or proxy config is needed.
  - The prometheus server is discovered by the `<installation>-mcp-prometheus`
    naming convention (falling back to the only prometheus-ish server); the new
    optional `muster.installations[].prometheusServer` config overrides it.
  - Installations without a queryable prometheus server render a friendly
    empty state instead of an error, as do installations whose muster does not
    export the downstream metrics yet.

- 70eeb29: Replace the muster mutation guard with a provenance-only safety model. The verb-heuristic `allowMutations` gate (frontend `classifyTool` + backend `/call` 403) is removed: the trust boundary is the downstream MCP server's deployment (e.g. mcp-kubernetes is deployed read-only), not the portal, so the tool explorer now executes whatever tools muster exposes.

  - Removed the `mutationGuard` module, the backend mutating-verb list and `/call` gate, and the `muster.installations[].allowMutations` config option (existing keys are ignored, no breakage).
  - The only UI restriction is now GitOps provenance: GitOps-managed resources are read-only and produce a PR/manifest; manually-added (ad-hoc) resources allow live CRUD. The ad-hoc badge is relabelled "Manually added".
  - Generalised `lib/gitops.ts` (`readProvenance`, `isGitOpsManaged`, `toManifestYaml`, `toMcpServerDefinition`) to work for any muster `KubeObject` (MCPServer and Workflow), so the workflow CRUD path can reuse it.

- 92f025f: Show the resources and prompts an MCP server contributes, alongside its tools.

  The server detail panel previously listed only tools, so the `pro` server's
  `roadmap://schema` and `customer://schema` — whose descriptions tell an agent
  which field names and filter values are valid before it makes a call — were
  invisible in the portal.

  Resources cannot be scoped the way tools are. A tool name carries an
  `x_<server>_` prefix that `filter_tools` matches on, but a resource URI
  carrying a scheme is exposed by the aggregator unprefixed, so the URI says
  nothing about which server produced it and two servers can expose the same one.
  The new panels scope by source server instead, via muster's `filter_resources`
  and `filter_prompts` (muster#1096, muster v5.6.0).

  The Resources and Prompts sections render only when the server actually
  contributes some, read from the new `resourcesCount` / `promptsCount` on
  `core_mcpserver_list` — most servers expose neither, and a permanently empty
  section reads as broken rather than as informative. When a section is shown but
  comes back empty, it says the server may be down or require authentication
  rather than asserting that none exist: a session that has not signed in to an
  OAuth-gated server sees an empty catalogue for it.

- 28aada8: Unify workflow execution with the tool explorer. Running a workflow is just executing its `workflow_<name>` aggregated tool, so the bespoke run dialog is removed in favour of a single execution surface.

  - The workflow detail "Run" button and the workflow list "Run workflow…" action now navigate to the tool explorer with the `workflow_<name>` tool preselected (`?installation=<inst>&tool=workflow_<name>`) and its argument form ready.
  - The tool explorer honours `?tool=` (preselects the tool) and `?server=` (seeds the browse search) deep links.
  - Removed the `RunWorkflowDialog` component, the `?run=1` auto-open, the `runWorkflow` client method, and the backend `POST /workflows/:name/run` route.

- 3130bf4: Usage: when the selected time range reaches back further than an
  installation's records, Overview, Cost and Connectors say since when calls were
  recorded and how many of the range's days that covers. The Cost tab shows the
  change against the previous range only when the records reach back before it.
  The muster-backend `/usage` route returns `data_start`, and the common package
  exports `usageDataStart` and the Usage screen's day formatters
  (`formatDayTick`, `formatDayTooltip`, `formatDayWithYear`). The session usage
  reader's `maxAgeMs` now defaults to `windowDays` plus one day, so raising
  `windowDays` no longer drops sessions by age alone; `maxSessions` still caps how
  many are read, so raise it with a wider window.
- b032f65: A workflow's page is one column of three tabs, each its own address. Overview
  says what the workflow is for under a "What it's for" heading, when it was
  created, what it needs and how it runs. Usage holds its run statistics. Details
  lists where it comes from, its tool name, the connectors it uses and the
  workflows that call it, then a Technical details fold-out listing the CR's
  namespace, labels and referenced tools a row each. The ⋮ menu's "View manifest" shows the
  Workflow CR as YAML with a copy button, for every workflow, beside "Edit in
  Git…" for one Flux reconciles. The facts column and the "Advanced" disclosure
  are gone, and so is muster-backend's unused `GET /workflows/:name` route.

  `ui-react` gains `PageSection`, the heading-and-content section of a detail
  page tab that the agent, skill and workflow pages now share, and a `compact`
  option on `SectionHeader`.

  Inside the agent-platform shell, `FactList` now sets its labels and values in
  the shell's body size (14px) by default; classic pages and stacked lists keep
  12px, and a new `size` prop overrides the default. `Mono` and the new
  `useFactTextVariant` hook follow the size of the list a value sits in, so the
  connector page's Details tab no longer lifts its text size itself.

### Patch Changes

- 71317f9: Migrate the AI chat backend from the `ai@6` generation of the Vercel AI SDK to
  `ai@7` and the matching `v4` providers.

  - Bump `ai` → `^7`, `@ai-sdk/anthropic`/`@ai-sdk/openai`/`@ai-sdk/azure` → `^4`,
    `@ai-sdk/google-vertex` → `^5`, `@ai-sdk/openai-compatible` → `^3`, and
    `@ai-sdk/mcp` → `^2` (in `ai-chat-backend`, `gs-node`, and `muster-backend`).
  - Drop the `@ai-sdk/mcp` SSE transport patch: the fix (treating an `undefined`
    SSE `event` field the same as `event: "message"`) is upstreamed in
    `@ai-sdk/mcp@2`.
  - `ai@7` rejects `role: "system"` messages inside `messages`/`prompt` by
    default; the Anthropic prompt-caching path deliberately puts a system message
    in the array, so it now opts back in via `allowSystemInMessages: true`.
  - `ai@7`'s `ToolExecutionOptions` gained a required `context` field; the muster
    meta-tool executor passes `context: undefined`.

  The frontend (`ai-chat`) stays on `ai@6` because `@assistant-ui/react-ai-sdk`
  has no `ai@7` release yet. The UI-message-stream wire protocol is unchanged
  between v6 and v7, so the `ai@7` backend streams to the `ai@6` frontend
  unchanged. Root `package.json` pins only the backend to 7.x via a scoped
  `resolutions` override (`.../ai-chat-backend/ai`); there is no unscoped `ai`
  resolution (an unscoped pin would override the scoped one in Yarn 4). The
  frontend stays on 6.x via its own `ai@^6` range, kept there by the Renovate
  `ai`/`@ai-sdk/*` major-hold.

- 50c2f49: `MusterMcpClient.callTool` answers a wrapped tool's object `structuredContent` wherever the tool answers one, and its text (parsed as JSON where it is JSON) otherwise. MCP makes `structuredContent` the machine-readable result and the text its rendering: a tool that answers `NewToolResultStructured(data, "3 workspaces")`, a JSON scalar as its text, or no text block at all now reaches `/call` as its data instead of the prose, `3` or an empty body. Tools that answer the same JSON as text and `structuredContent` (muster's own) are unchanged. The Tool explorer, which reads `/call`, shows such a tool's data instead of its prose: for `core_auth_login` the `{authUrl, clientIdMethod}` instead of the sign-in instructions; the server sign-in itself reads both through `callToolWithStructured`. The MCP usage route refuses a prometheus answer that is structured data instead of the text it parses, naming the tool, instead of reading it as zero calls.
- 0b2fa7f: Keep the MCP registration wizard's verify panel polling while the tab is hidden. The server connects during exactly the window where the user wanders off to another window or tab, and react-query skips interval refetches for unfocused tabs by default — the panel silently froze on "Waiting for the server to appear…" until it was refocused. The backend's `/servers` route now also asks muster for failed servers (`showAll`) with their raw errors (`verbose`); muster hides `Failed` servers from `core_mcpserver_list` by default, which made a failing server vanish from the runtime view instead of showing up with its error in the verify panel and the server detail.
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
- f4a6ed1: On a muster installation configured without an `authProvider`, `/call` and `/call/progress` run only muster's own core tools and refuse every other tool (an aggregated server's `x_*` tools such as agent-manager's, workflows, meta-tools, per-user auth) with a 403, instead of running it under muster's shared identity.
- 3b465ec: `GET /tools/filter` reads repeated `toolset=` parameters from the raw query
  string, so a toolset keeps every selector in order however many there are. The
  backend's query parser turned more than 20 repeats into an object, which was
  refused with "toolset must be a string or a list of strings", so the Tools tab
  of an agent with many selectors could not show its tools. `GET /executions`
  refuses a `workflow_name` given more than once instead of ignoring it.
- c8743f8: Recognize muster's new `dcr-failed` client identification method (muster#1086)
  and warn truthfully on the per-server Sign-in: the authorization server
  rejected muster's automatic client registration, rather than the
  `cimd-fallback` claim that it advertises neither CIMD nor registration.
  Older musters never send the value; portals on this version simply keep
  showing the fallback warning for them.
- 7ff288f: Complete the MCP server registration wizard with its Review & register and
  Verify steps, and make it reachable: "Register server" is now the primary
  action in the MCP Servers page header (agent-flow convention), ahead of the
  raw-JSON ad-hoc dialog.

  - Review & register: summary strip, the full generated server definition, and
    a collapsed manual fallback (MCPServer manifest + `muster create mcpserver`
    command). Registration runs muster's existing `core_mcpserver_validate`
    (dry-run) then `core_mcpserver_create` over the per-user MCP session — the
    same live write path the raw-JSON dialog and the CLI use; no second write
    path.
  - Verify: a live status panel, not a gate — the CR already exists, so nothing
    blocks and there is no timeout. `Auth Required` is treated as a normal state
    with the downstream sign-in offered inline; failures surface muster's status
    message and the CRD's retry/backoff info; after discovery the tool list
    links into the tool explorer. Leaving mid-verify is safe and the step says
    so.
  - "Edit details" loops back to step 1 with the form intact and saves as an
    update to the same CR (the technical name locks once registered) — never a
    delete-and-recreate.
  - Registered-by attribution from muster's `registeredBy` field (stamped
    server-side, muster#1021) is shown on the verify step and the server detail
    view's live runtime block.
  - The muster-backend now takes `core_auth_login`'s sign-in URL from the MCP
    `structuredContent.authUrl` field (muster#1019) instead of scanning the
    prose for a URL line; the format-coupled prose parser is retired.

- c604256: MCP Servers tab: a muster on any installation other than the home one is now
  reached with **that installation's brokered token** — the token the cluster token
  broker mints for it, issued by the installation's own Dex — instead of the
  person's main-login token, which only the home installation's muster trusts.
  Switching the tab to another installation shows its tool count, Tool explorer
  and core families straight away; before, every non-home installation answered
  401 and showed a "Connect to muster" button that fetched the same rejected token
  again.

  - The home installation is the `gs.installations` entry whose
    `oidcTokenProvider` is `gs.authProvider` (the release itself on a standalone
    install). It keeps the main-login token path; so does an installation the
    kubernetes API does not know, and every installation on a portal without
    `gs.authProvider`. `isHomeInstallation()` is exported for callers that need
    the same answer.
  - `getInstallationOidcToken` moves to `@giantswarm/backstage-plugin-kubernetes-react`
    so the muster, kagent and model-manager clients mint identically; the
    agent-platform import path re-exports it unchanged.
  - `useMusterSession()` now says **why** there is no session: `failure.kind` is
    `session-expired` (the portal session is gone — the single main re-login fixes
    it), `mint-failed` (the broker or exchange failed; the cause is quoted) or
    `muster-rejected` (a token was sent and muster answered with an error; its
    message is quoted). A `pending` flag covers the first probe. The gates on the
    MCP Servers page, the dashboard and the register flow follow the class — "Sign
    in again" for an expired session, "Retry" otherwise, nothing while checking —
    and no longer claim a generic "not authenticated". A failed mint is not
    retried by react-query, so a declined re-login is one popup, not three.
  - `muster.installations[].authProvider` still marks an installation as
    requiring a token (`requiresAuth`), but for non-home installations it no
    longer decides which token is sent; the config docs say so.

- 6b18a17: MCP servers page: disable Start/Restart (with an explanation pointing at the
  sign-in flow) for an OAuth server waiting on a per-user sign-in, where muster
  refuses them by design; surface muster tool errors as their human-readable
  text instead of the serialized `{"isError":...}` JSON envelope.
- d68f887: MCP Servers section: the **Dashboard** view is removed and **Servers** is the
  section's first view. The Servers view now opens with the muster endpoint (with
  a copy button) and a totals line, also when the installation lists no servers:
  servers, how many are healthy and, with a muster session, tools (`…` while the
  count loads). Deactivated servers are counted apart rather than as unhealthy,
  and a hint explains the count: amber once more than 10% of the rest are not
  healthy. The old `/agent-platform/muster/dashboard` path redirects to the
  Servers view, keeping `?installation=`. The backend's `/installations` reply no
  longer carries the unused `source` field.
- 954a810: Make the muster Tool Explorer's "Sign in" button work for auth-required MCP
  servers.

  The button called muster's _own_ sign-in, i.e. it resolved the Backstage OAuth
  token for muster's `authProvider` — a token the user already held (it is what
  made `list_tools` succeed), so the click was a guaranteed no-op. The servers
  muster lists in `servers_requiring_auth` each need their own downstream OAuth
  flow instead.

  - `muster-backend`: add `GET /auth/status` (a native `resources/read` of muster's
    `auth://status`) and
    `POST /auth/login` (`core_auth_login`), which normalises muster's free-text
    answer to `{ status, authUrl?, message }`. Muster's refusals (SSO-managed
    server, rate limit, undiscoverable issuer) return HTTP 200 with
    `status: 'error'` rather than a 5xx.
  - `muster`: new shared `ServerSignIn` component and `useServerSignIn` hook. "Sign
    in" now asks muster for the server's sign-in URL and offers it as a link;
    completing the flow in the other tab makes muster connect the server for that
    session, which the hook picks up by polling `auth://status` and then reveals the
    previously hidden tools. SSO-managed servers get an explanation instead of a
    dead button, since only an administrator can fix those.
  - The same affordance is now available per server on the MCP Servers page, under
    "Authentication / token chain".

- 54ea033: MCP servers page: move the per-server OAuth "Sign in" out of the
  "Authentication / token chain" detail into the bottom action row, rendered
  prominent (primary) next to the secondary lifecycle/CRUD buttons, and add a
  "Sign out" action (muster's `core_auth_logout`, via a new POST /auth/logout
  proxy route) shown while a per-user OAuth server is connected. Signing out
  revokes the session's auth for the server, re-gates its tools, and brings the
  sign-in affordance back. Standard (federated) servers get the same per-instance
  affordances in an action row of their own.
- 02f726e: Send RFC3339 timestamps to the prometheus range-query tool in the MCP usage
  route — deployed mcp-prometheus versions reject Unix seconds despite the
  tool schema documenting them, which broke the usage view with an
  "invalid start time" error.
- 5d8b87b: Derive every MCP-usage aggregate from step-split range queries instead of
  instant queries with a range-long lookback, computing histogram quantiles
  client-side. Mimir splits range queries into short subqueries but sends
  `increase(x[24h])` instants to the long-range store path, which 500s when a
  store-gateway degrades (observed live: `[1h]` fine, `[12h]`+ failing while
  the equivalent range queries kept working). Secondary rollups (per-tool,
  per-server, latency) now also degrade to empty instead of taking the whole
  view down.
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

- cad8b48: Reachability probes (muster's `/installations`, agent-platform's `/kagent/installations`): a probe that ran out of its 3 s budget while the backend's event loop was busy for most of that window -- a pod initialising every plugin at once under a CPU quota -- no longer records the installation as "not reachable from this portal", an answer the backend then served for five minutes and the browser kept for an hour. Such a timeout says nothing about the endpoint (the same endpoint answers the same process in well under a second once it is idle): it is now reported _inconclusive_, nothing is cached, and the next read probes again -- which both frontends do every few seconds while an installation is `'unknown'`. The warm-up moved from plugin initialisation to the backend's startup hook, a negative answer is re-probed after 30 s instead of 5 min, and the gRPC probe closes its HTTP/2 session instead of leaving one idle for 15 minutes per probe.
- ba553f1: Read the muster, ai-chat, agent-platform and flux frontend config from the
  signed-in config (`GET /api/gs/config`) instead of the public `index.html`.

  `muster.serverName` and `muster.installations[].name/authProvider` (the
  fleet's codenames), `aiChat.welcome.*`, `aiChat.mcp[].name/authProvider`,
  `aiChat.contextWindow`, `agentPlatform.skills.repositories` and
  `flux.gitRepositoryPatterns` keep the default (backend) visibility and reach
  the browser after sign-in through `@giantswarm/backstage-plugin-gs-react`.
  The plans, platform-capabilities, repositories and roadmap backends drop the
  `@visibility frontend` markers no frontend read, so the public config no
  longer names their muster installation, repositories, board or teams. No
  `@visibility frontend` is left in these plugins.

- Updated dependencies [71317f9]
- Updated dependencies [9d0caee]
- Updated dependencies [85e7d8c]
- Updated dependencies [b63373b]
- Updated dependencies [8967f50]
- Updated dependencies [9a71810]
- Updated dependencies [32f943c]
- Updated dependencies [e2958de]
- Updated dependencies [50c2f49]
- Updated dependencies [25fc7da]
- Updated dependencies [846f143]
- Updated dependencies [55db519]
- Updated dependencies [5851bba]
- Updated dependencies [3198f83]
- Updated dependencies [d817adf]
- Updated dependencies [0bba1e6]
- Updated dependencies [cad8b48]
- Updated dependencies [d7b3983]
- Updated dependencies [c3ec30a]
- Updated dependencies [103014c]
- Updated dependencies [167c24c]
- Updated dependencies [0af6fea]
  - @giantswarm/backstage-plugin-gs-node@0.4.0

## 0.2.3

### Patch Changes

- 95d1e6e: Fixed the workflow endpoints failing with "tool not found" against real muster servers. The muster aggregator only exposes its meta-tools (`list_tools`, `call_tool`, ...) over MCP, so the proxy now invokes the core workflow tools through the `call_tool` meta-tool and unwraps its result envelope.

## 0.2.2

### Patch Changes

- f84adcc: Fix AI chat hanging forever when an MCP server is slow or its responses are dropped by the transport.
  - MCP servers are now connected in parallel and each connection/tool-load is bounded by a timeout (15s default, configurable per server via `aiChat.mcp[].timeoutMs`). A hanging server is reported as failed and the chat continues with the remaining servers' tools.
  - Patch `@ai-sdk/mcp` to treat SSE events without an explicit `event:` field as `message` events, per the SSE specification. MCP servers behind agentgateway emit bare `data:` frames, which the unpatched client silently dropped — leaving the request promise pending forever and hanging the whole chat request.

- Updated dependencies [f84adcc]
  - @giantswarm/backstage-plugin-gs-node@0.3.1

## 0.2.1

### Patch Changes

- db81de5: Fix the muster Workflows page failing with 401 ("requires a user token for
  auth provider ... but the request did not include one") when the muster MCP
  server uses per-user auth.

  The muster frontend resolves the server's `authProvider` by matching the
  `aiChat.mcp` entry by `name`, but `name` was not declared frontend-visible in
  the config schema, so the browser never saw it, never resolved the auth
  provider, and never sent the auth header. `aiChat.mcp[].name` is now
  `@visibility frontend`, and `muster.serverName` is declared frontend-visible
  in the muster frontend plugin's own config schema so overriding the entry
  name also works in the browser.

## 0.2.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [c117a5e]
  - @giantswarm/backstage-plugin-gs-node@0.3.0

## 0.1.0

### Minor Changes

- 41a2afb: Add muster workflow visualization: a new `muster` frontend plugin renders
  workflow definitions as flow diagrams (one node per step, dashed condition
  edges) with execution history and live per-step status overlay, backed by a
  new `muster-backend` plugin that proxies the muster MCP server's
  `core_workflow_*` tools over REST (reusing the `aiChat.mcp` entry named
  `muster`).
