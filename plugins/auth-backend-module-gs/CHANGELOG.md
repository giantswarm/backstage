# @giantswarm/backstage-plugin-auth-backend-module-gs

## 0.18.0

### Minor Changes

- dfc4bdf: The cluster-token route coalesces exchanges per person, installation and subject token. Failed broker responses are cached for `gs.clusterTokenBroker.failedExchangeTtl` (default 30 seconds, `0s` disables it); transport failures and the new `broker_timeout` reason are not cached. Broker requests have a 10-second deadline, form-encoded client credentials, redirect rejection and validated token responses. `invalid_grant`, `invalid_token`, muster's `invalid_request` (RFC 8693 §2.2.2) and Dex's `access_denied` count as a rejected subject token (`subject_invalid`); Dex's `invalid_request` (a malformed request) and a bare 401 map to `exchange_failed`, and a 429 to `broker_unavailable`. Cached cluster tokens are keyed by the subject token's hash too, so a token minted for one session is never handed to another. The frontend knows `broker_client_invalid`. A rejected subject token, muster reachability refusals and failed refreshes log at `info`; broker faults (client authentication refused, 503, an exchange the broker rejects, an invalid token response, a timeout, an unreachable broker) stay at `warn`. No log carries broker response bodies or identity values. `gs-node` exports the in-memory `SharedCallCache` used by token exchanges and muster usage reads.
- dfa9f3a: Set `gs.github.muster.app` instead of `gs.github.muster.server` to sign in to GitHub and sign out through a muster provider App.
- 65d940b: A sign-in through a Giant Swarm Dex connector that matches no catalog user, or whose token carries neither a username nor a verified email, is refused instead of signing in as the shared `user:default/guest`. A failed catalog lookup refuses the sign-in too.

### Patch Changes

- ddb2796: Resolve staff signing in through the giantswarm-gazelle-oidc connector to their catalog users.
- 21927b0: The muster backend forwards only the signed-in person's own token (403 otherwise) and sends the portal's workload token only to `muster.workloadInstallation`; other installations get no inline approval or handoff.
- cc7cfb8: A session refresh is answered from the previous one while its tokens still have at least 10 minutes left, instead of asking Dex again. Behind Dex every refresh re-reads the person from the upstream connector (about 1.3 s of GitHub API calls), and the portal refreshes on every page load. The answer is kept in memory under the hash of the refresh token it returned, reports the time its tokens have left, and is forgotten on logout; concurrent refreshes with the same token share one Dex call.
- 371d5cd: The sign-in resolver no longer treats `giantswarm-simple-oidc` as a connector that federates to gazelle's Dex. No installation registers it any more; a sign-in through a connector of that name is resolved like any other one.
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

## 0.17.1

### Patch Changes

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

- Updated dependencies [36f0927]
- Updated dependencies [10604ae]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5bde8bf]
- Updated dependencies [4c53a2b]
  - @giantswarm/backstage-plugin-gs-common@0.23.0
  - @giantswarm/backstage-plugin-gs-node@0.5.0

## 0.17.0

### Minor Changes

- e351d7d: A person who signs in through a Dex connector other than the Giant Swarm ones, or through an issuer without `federated_claims`, resolves to `user:oidc/<name>` from a hash of the `sub` of the token instead of `user:default/<email local part>`. A token without a `sub` is refused. `giantswarm-simple-oidc` and `giantswarm-graveler-oidc` sign-ins are looked up in the catalog like a sign-in through the connector the person used on the Dex of gazelle or graveler: by email after `giantswarm-ad`, by GitHub login after `giantswarm-github`. After any other connector there, they resolve to `user:oidc/<name>`. A `giantswarm-github` sign-in without a username is looked up by email. A Giant Swarm connector sign-in that matches no catalog user signs in as `user:default/guest`.

### Patch Changes

- c628d76: A Giant Swarm connector sign-in is looked up in the catalog by email only when the token asserts `email_verified: true`; an unverified email signs in as `user:default/guest`, like a token without one.

## 0.16.0

### Minor Changes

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

- 9c3a9c4: Retry OIDC issuer metadata discovery for the main login provider, fail backend
  startup if it stays unreachable, and stop caching a failed discovery for the
  lifetime of the process.

  Previously a transient Dex outage during backend startup made the module skip
  registering the main login provider entirely: the portal came up healthy but
  every login returned `404 Unknown auth provider` until the pod was manually
  restarted.

  - Metadata discovery is now checked at startup through openid-client's
    `Issuer.discover` — the same code path and validation the oidc authenticator
    uses, bounded by its built-in HTTP timeout — and retried with exponential
    backoff (5 attempts over ~15s). If the issuer is still unreachable the
    module throws so the backend exits and the orchestrator restarts it until
    Dex is reachable again — the portal self-heals instead of silently serving
    without login. A malformed `metadataUrl` fails immediately without retries.
  - The registered provider now uses `gsOidcAuthenticator`, a wrapper around the
    upstream oidc authenticator that memoizes issuer discovery only on success.
    If Dex becomes unreachable after startup, each login attempt triggers a
    fresh discovery instead of the upstream behaviour of caching the first
    rejection until the process restarts.
  - Note on scope: configuration errors for the main login provider (missing
    environment block or `metadataUrl`) now also fail startup instead of
    starting the portal without login — broken required-login config should be
    loud.

- 0a10f54: Refuse to refresh an OIDC session with fewer scopes than the refresh asks for.

  A token refresh never widens a grant: Dex re-issues the tokens with the scopes
  the sign-in consented to. When `gs.auth.extraScopes` gained a scope on a running
  instance (for example the `audience:server:client_id:dex-k8s-authenticator`
  audience the Giant Swarm apiservers require), the frontend refreshed with the
  wider set, the backend answered with a token that still lacked the new scopes
  and reported the requested set as granted, and every Kubernetes proxy read
  failed with `401` until the person signed out by hand.

  The Giant Swarm OIDC authenticator now fails such a refresh (the OAuth adapter
  already knows, from the persisted granted-scope cookie, that the request exceeds
  the grant). The frontend's session manager drops the session and starts a fresh
  sign-in that asks for the widened set, so a widened `gs.auth.extraScopes` makes
  existing sessions re-authenticate on their next page load. The config schema and
  `docs/configuration.md` say so.

- 9fd228e: Cluster access: a token broker that answers 503 (`temporarily_unavailable`, `service_unavailable` or an empty body) is reported as `broker_unavailable` -- "Token broker is briefly unavailable" in the cluster-access status -- and logged as `Cluster token exchange failed: token broker temporarily unavailable`, apart from the broker's genuine rejections (`exchange_failed`). A broker outage hits every installation at once and clears by itself; it was reported as a rejected exchange for each of them.
- e9a6141: Sign in a user by the email of the token when it carries no `federated_claims`. The claim is Dex-specific, and reading it unconditionally made every login against another issuer fail with a `TypeError` in the sign-in resolver.
- e5bd97a: The Installations page shows every installation's versions again. The backend reads only the installations it can read as the signed-in person (the main installation, the ones the cluster token broker covers, the ones the Kubernetes plugin authenticates to itself) within one 15-second deadline per installation, and leaves the others (their own OIDC sign-in, a `backendUrl` override) to the browser, as before. An expired session shows "Not signed in", a failed read a short status with the details on hover, and the answer is no longer persisted to the browser's storage, where the next person to sign in on the same browser saw it. The subject token header and the endpoint's types live in `gs-common`.
- Updated dependencies [9312feb]
- Updated dependencies [71317f9]
- Updated dependencies [21ae39b]
- Updated dependencies [9d0caee]
- Updated dependencies [85e7d8c]
- Updated dependencies [2fa183d]
- Updated dependencies [b63373b]
- Updated dependencies [8967f50]
- Updated dependencies [9a71810]
- Updated dependencies [32f943c]
- Updated dependencies [e2958de]
- Updated dependencies [50c2f49]
- Updated dependencies [e5bd97a]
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
- Updated dependencies [cba71a8]
- Updated dependencies [103014c]
- Updated dependencies [167c24c]
- Updated dependencies [0af6fea]
  - @giantswarm/backstage-plugin-gs-common@0.22.0
  - @giantswarm/backstage-plugin-gs-node@0.4.0

## 0.15.0

### Minor Changes

- 865790a: Make broker-backed cluster auth broker-only and surface per-cluster access health in the sidebar.

  Broker-covered kubernetes providers no longer fall back to the cookie `/refresh` or open per-cluster login popups: `createSession`/`refreshSession` mint silently through the muster token broker and, on failure, throw a typed `ClusterTokenError` carrying the installation and a coarse `reason`. The auth backend's cluster-token route now returns that `reason` (`broker_unreachable`, `exchange_failed`, `subject_invalid`) alongside the error. When the main Dex session is gone the connector triggers the single main SSO login automatically (the only popup a broker-backed cluster ever causes).

  A new in-memory `ClusterAccessStatusApi` records per-installation access outcomes (healthy / degraded / session-expired), fed by both the broker token flow and the clusters list, and rendered by a `ClusterAccessStatusSidebarItem` connection-status element with a "Sign in again" action when the main session has expired.

  The clusters list now loads fleet-wide fail-fast: API discovery and list queries are enabled per cluster as each one settles, the k8s proxy bounds each request with a configurable timeout (`gs.kubernetes.proxyTimeoutMs`, default 10s), and the table renders as soon as the first installation resolves instead of freezing on a single unreachable management cluster.

## 0.14.0

### Minor Changes

- 5b7e7ba: Mint per-management-cluster tokens silently through the muster token broker instead of per-cluster OAuth popups. The auth backend module gains an authenticated `POST /api/auth/cluster-token/:installation` route that exchanges the user's main Dex ID token (forwarded in the `gs-subject-token` header) for a short-lived cluster token via RFC 8693 token exchange against the broker configured in `gs.clusterTokenBroker`, cached per (user, installation) with expiry-aware re-exchange. The frontend kubernetes auth connectors try this silent path in `refreshSession` before the cookie-based refresh, so broker-covered clusters never open a login popup; the legacy popup remains as fallback when the broker is unreachable or a cluster is not migrated. Installations marked with `gs.installations.<name>.clusterTokenAudience` are considered fully covered and their entries disappear from the provider settings page, collapsing it to the single main login.

## 0.13.2

### Patch Changes

- fae2d2d: Add RFC 8707 resource indicator support to the MCP OAuth2 authenticator. When a `resource` option is configured on an `mcp-*` auth provider, it is sent in both the authorization request and every token request (including refresh grants), so the authorization server issues access tokens audience-bound to the target MCP server. This is required by the MCP authorization specification and by JWT-validating gateways in front of MCP servers (e.g. agentgateway), which reject tokens without the expected `aud` claim.

  Example configuration:

  ```yaml
  auth:
    providers:
      mcp-muster:
        production:
          clientId: ...
          authorizationUrl: ...
          tokenUrl: ...
          resource: https://muster.example.com/mcp
  ```

## 0.13.1

### Patch Changes

- 7fbbfff: Enable OAuth2 scope persistence to fix repeated token refresh on every request after token expiry.

## 0.13.0

### Minor Changes

- ebd466f: Update Backstage dependencies from 1.47.3 to 1.48.2.

## 0.12.0

### Minor Changes

- a68a2b2: Add OAuth2 PKCE authentication support for MCP servers
  - Add custom OAuth2 authenticator with PKCE (Proof Key for Code Exchange) support for secure public client authentication
  - Add CIMD (Client ID Metadata Document) router to serve OAuth client metadata for MCP server authorization flows
  - Register MCP auth providers (prefixed with `mcp-`) in the backend auth module
  - Add `MCPAuthProviders` API in ai-chat plugin to fetch credentials for configured MCP auth providers
  - Update AI Chat page to automatically inject MCP auth tokens into request headers
  - Refactor `GSAuthProviders` to separate Kubernetes and MCP auth providers with dedicated methods

## 0.11.0

### Minor Changes

- 2294710: Updated Backstage to v1.40.1.

## 0.10.2

### Patch Changes

- b0650cd: Removed custom OIDC provider implementation.

## 0.10.1

### Patch Changes

- df8b489: Changed gs-auth-module to use node-fetch package.

## 0.10.0

### Minor Changes

- 09bae90: Updated Backstage packages to v1.38.1.
- d121c2e: Updated dependencies.

## 0.9.0

### Minor Changes

- 03e8bfc: Changed Dex sign-in resolver to use username from email as user reference when it's available.

## 0.8.0

### Minor Changes

- f42edd2: Updated Backstage to v1.37.0.

## 0.7.0

### Minor Changes

- 9e6f3c1: Backstage was updated to v1.36.1.

### Patch Changes

- c5d9972: Enable default auth policy.
- e06b6cd: Update dependencies.

## 0.6.0

### Minor Changes

- ca553ba: Update Backstage packages to v1.34.2

## 0.5.1

### Patch Changes

- 5939854: Fix GS auth provider sign-in resolver to correctly handle Azure AD IdP.

## 0.5.0

### Minor Changes

- 3d05628: Use Dex authentication provider for user sign-in.

## 0.4.0

### Minor Changes

- 3cd9851: Update dependencies.
- cebd404: Update Backstage to v1.33.5.

## 0.3.0

### Minor Changes

- 06092e9: Change GS auth backend module to support client side OIDC provider.
- f508faf: Update Backstage packages to v1.32.5.

### Patch Changes

- 06092e9: Move custom GitHub auth provider from GS backend module to backend package.

## 0.2.0

### Minor Changes

- b2b5cce: Update Backstage packages to v1.31.3
- 9aaa464: GS plugins were renamed in preparation to publish them.
