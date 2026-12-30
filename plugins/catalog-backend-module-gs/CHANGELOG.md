# @giantswarm/backstage-plugin-catalog-backend-module-gs

## 0.7.2

### Patch Changes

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

## 0.7.1

### Patch Changes

- Updated dependencies [36f0927]
- Updated dependencies [10604ae]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5bde8bf]
- Updated dependencies [4c53a2b]
  - @giantswarm/backstage-plugin-gs-common@0.23.0
  - @giantswarm/backstage-plugin-gs-node@0.5.0

## 0.7.0

### Minor Changes

- 21ae39b: New `AppReadinessProcessor`: records whether a component's newest GitHub release
  actually reached the chart registry, as the `giantswarm.io/readiness` label
  (`releasable` / `blocked` / `unknown`) plus `giantswarm.io/readiness-flags` and
  `giantswarm.io/readiness-checked`. Off by default
  (`catalog.processors.appReadiness.enabled`).

  This is the release precondition for the HelmRelease migration: a chart that was
  never published has nothing for a HelmRelease to point at, however healthy the
  repo looks, and nothing in the devportal said so.

  - `unknown` is a first-class verdict, never a quiet `blocked`. An unresolvable
    chart, a private registry we hold no credentials for, a monorepo release
    prefix, a release tag that is not comparable semver, a release tag carrying a
    semver prerelease, a partially unreadable set of charts, or a registry lookup
    that could not be answered all yield `unknown`. A wrong `blocked` badge on
    someone else's app is worse than no badge.
  - Both blockers are confirmed by an exact-tag point lookup before they are
    published, because the tag listing is a 500-tag window that a chart with heavy
    CI churn can overflow. The lookup is three-state: only a 404 is an absence,
    and anything else reports `unknown`. `NEVER-PUBLISHED` — the stronger claim —
    is only made when the whole listing was seen; a truncated one reports
    `RELEASE-NOT-PUBLISHED`, which is true of both states.
  - Flags merge with whatever `backstage-catalog-importer` already published under
    `giantswarm.io/readiness-flags`, so the release verdict and the chart-metadata
    verdict share one list. The `giantswarm.io/readiness` label is this
    processor's alone; the importer publishes its own
    `giantswarm.io/readiness-standards`.
  - Chart tags, GitHub releases and tag confirmations are cached behind one TTL
    cache with in-flight dedup, so a repo is asked at most once per TTL rather
    than once per processing cycle. A rejected fill is not cached, so a transient
    failure retries on the next pass. `giantswarm.io/readiness-checked` carries
    the time the underlying lookup ran, not the time of the pass, so the processed
    entity is byte-stable between refreshes and the catalog engine can skip the
    write — see `cacheTtlSeconds` in `config.d.ts` for what lowering the TTL costs
    in catalog writes.
  - `getRetryDelayMs` in the shared GitHub release util now caps a retry sleep at
    60s. It returned `x-ratelimit-reset - now` uncapped, and those sleeps are
    awaited inside `preProcessEntity`, so a rate-limited 429 could park a catalog
    processing worker for an hour per attempt. `LatestReleaseProcessor` benefits
    from the same fix.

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

### Patch Changes

- 2c105cc: Stop transient catalog failures from filling Sentry.

  The root logger forwards every `warn` to Sentry, and Sentry fingerprints on the
  log message — so a chart name, entity ref or URL in the _message_ turns one
  fault into one issue per value. Two places here did that, and between them
  accounted for roughly 65 open issues across the customer backends and
  devportal-backend for what is really two transient upstream faults.

  `LatestOciReleaseProcessor` logged every failed tag fetch at `warn` with the
  chart ref and the full registry URL in the message, so a registry that was
  briefly unreachable produced one issue per chart. A failure the next processing
  round retries is now `info`; anything else keeps a message naming only the
  error class, with the chart and error as structured metadata.

  Catalog processing errors are now logged by this module instead of
  `@backstage/plugin-catalog-backend-module-logs`. A processing error is an
  already-handled outcome — it is stored on the entity, shown in the catalog UI,
  and retried on the next round — so transient causes (5xx, 429, socket-level
  faults, timeouts) drop to `info` — below the Sentry transport's `warn`
  threshold, but still at the default log level, so an upstream outage staling
  half the catalog stays greppable. Everything else stays at `warn` with the
  same message and metadata as upstream, so a 401 or a file that is really gone
  still surfaces, and no longer hides among the timeouts.

- 0814404: The SBOM dependency processor now only adds a `dependsOn` entry for components that actually exist in the catalog. Giant Swarm Go packages without a catalog component (e.g. archived libraries like `versionbundle`) are skipped, so they no longer appear as dangling relations ("Entities not found are: ...") on the entity page. If the catalog can't be queried, all dependencies are kept to avoid dropping real dependencies on a transient error.
- 103014c: The Version History card and tab list only stable releases by default. A "Show all" switch brings back release candidates and dev builds. Stable means a semantic version without a pre-release part (`isStableVersion` in `gs-common`).

  The backend parses and compares versions with `@giantswarm/semver-ts` instead of npm `semver`, so tags are read the way Flux reads them (Masterminds/semver): `sortVersions` in `gs-node` now also drops tags that are no version, and accepts incomplete ones such as `1.2`. GitHub release tags in the app readiness check are still parsed strictly, so a date-named release is not mistaken for a version.

  `ContainerRegistryService.getTags` without a `limit` now follows the registry's pagination (`Link: rel="next"`), so the version history lists every tag instead of the 100 most recent ones ACR returns on its first page. With a `limit` it stops once it holds that many tags, which for the catalog processors' limit of 500 is a single request. The OCI path now honours `limit` and asks for pages of 1000 tags, as the ACR path asks for 999.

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

## 0.6.1

### Patch Changes

- Updated dependencies [c117a5e]
  - @giantswarm/backstage-plugin-gs-node@0.3.0

## 0.6.0

### Minor Changes

- 610ead0: Add `LatestOciReleaseProcessor` that annotates `Component` entities carrying `giantswarm.io/helmcharts` with `giantswarm.io/latest-release-tag` and `giantswarm.io/latest-release-date` from the referenced OCI registry. For multi-chart entities the highest-semver stable tag wins; prerelease tags are skipped. Toggle via `catalog.processors.latestOciRelease.enabled`.

  Introduce a new `@giantswarm/backstage-plugin-gs-node` node-library package and move the container-registry client code (`ContainerRegistryService`, `AcrRegistryClient`, `OciRegistryClient`, `RegistryAuthClient`, `RegistryError`, registry utils, and `containerRegistryServiceRef`) into it so it can be shared between `gs-backend` and the catalog module. Move `parseChartRef` from `plugins/gs` to `gs-common` so it can be used backend-side.

### Patch Changes

- Updated dependencies [610ead0]
  - @giantswarm/backstage-plugin-gs-node@0.2.0
  - @giantswarm/backstage-plugin-gs-common@0.21.1

## 0.5.1

### Patch Changes

- 5195cc0: Fall back to PAT or unauthenticated requests when the configured GitHub App has no access to a repo. Previously `LatestReleaseProcessor` and `SbomDependencyProcessor` failed with "No GitHub credentials" / "App does not have access to repository" for any repo not in the App's installation. They now try the credentials provider first, fall back to the integration's `token:` (PAT) when it throws or returns no token, and finally fall back to unauthenticated requests so public repos still work without any integration configured.

## 0.5.0

### Minor Changes

- 4db80ca: Add `LatestReleaseProcessor` that annotates Component entities carrying a `github.com/project-slug` annotation with `giantswarm.io/latest-release-tag` and `giantswarm.io/latest-release-date` by querying GitHub Releases. Defaults to `/releases/latest`, or matches by tag prefix when `giantswarm.io/release-tag-prefix` is set (for monorepos with prefixed per-subproject tags). Results are cached in-memory per `(owner/repo, prefix)` with a configurable TTL. Gated behind `catalog.processors.latestRelease.enabled`.
- 2a4a2bf: Add `KlausProvider`, a catalog entity provider that discovers Klaus personalities, toolchains, and plugins from GitHub and emits one Component entity per item. Configured under `catalog.providers.klaus.<instanceId>`; each instance specifies optional `personalities`, `toolchains`, and `plugins` sources (each with `sourceRepository` GitHub URL and `ociRepository` OCI URL), plus required `owner` and optional `system`, `namespace`, `namePostfix`, `titlePostfix`, and `tags`. Multiple instances (e.g. `public` and `internal`) are supported; the provider resolves personality → toolchain/plugin `dependsOn` references across instances using each matched instance's namespace.

### Patch Changes

- 2a4a2bf: Drop unused `giantswarm.io/klaus-personality-toolchain` and `giantswarm.io/klaus-personality-plugins` annotations from Klaus personality entities.

## 0.4.0

### Minor Changes

- ac09102: Add PagerDuty integration: "Who is on call" entity card, catalog processor that auto-annotates entities with PagerDuty IDs, and MCP action to resolve PagerDuty IDs from catalog entities.

## 0.3.0

### Minor Changes

- 49642b6: Add custom processor for dependency relationships between components

## 0.2.1

### Patch Changes

- 7bcefbc: Fix scaffolder template fetch failing for entities registered via `giantswarm` location type by emitting `url` as the entity location type instead of `giantswarm`.

## 0.2.0

### Minor Changes

- 8d3e632: Add GiantSwarmLocationProcessor to handle "giantswarm" catalog location type, assigning the giantswarm namespace to entities from GS-sourced locations.

## 0.1.0

### Minor Changes

- Initial release. Add DefaultNamespaceProcessor that assigns a configurable namespace to catalog entities based on their source location URL.
