# @giantswarm/backstage-plugin-flux

## 0.10.2

### Patch Changes

- 959b908: Fixture mode serves scenarios, outside production builds only: `?fixtures=empty`, `many`, `long-names`, `loading` or `error` on any page switches the data set of the Agent Platform's and the Kubernetes fixture APIs without a restart, and `?fixtures=base` goes back. In `error`, muster fails with its own signed-out, unauthorised and unreachable errors. The persisted query caches of another scenario are never restored.

  The Toolchains tab and the New toolchain page say "Toolchains could not be checked" when no environment's Muster could say whether it runs the toolchain-manager, with why (a refused sign-in, an ended session, no answer) and a Retry, instead of reading forever. muster's `useMusterServerAvailability` reports each installation's error (`errorOf`).

- fbf161e: Never write a read through muster to the browser's storage. `shouldPersistQuery` now drops every query whose key starts with `muster`, in every persisted query client, and the persister drops such entries on restore, so a browser that holds them from an earlier release is cleaned up. The connector credentials of agent-platform's Customize screen, which were persisted, are now keyed under `muster`.
- 55a7ba6: The lists the portal keeps in the browser between visits belong to the signed-in user. Plugin cache keys include the user entity reference, and sign-out removes every plugin's persisted cache and stops pending writes. `usePluginQueryPersister` binds persistence to the current identity; browser storage failures disable persistence without preventing sign-out.

  **Breaking**: callers of `createPluginQueryPersister` must pass `getUserEntityRef: async () => (await identityApi.getBackstageIdentity()).userEntityRef` and use a plugin-specific key ending in `-react-query-cache`. `usePluginQueryPersister` supplies the identity callback for React providers. Unscoped cache keys are removed instead of restored.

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
  - @giantswarm/backstage-plugin-flux-react@0.15.2

## 0.10.1

### Patch Changes

- Updated dependencies [5ded107]
- Updated dependencies [8fd67a7]
- Updated dependencies [8ab4a8f]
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
- Updated dependencies [ed68f95]
- Updated dependencies [3745db0]
  - @giantswarm/backstage-plugin-kubernetes-react@1.1.0
  - @giantswarm/backstage-plugin-ui-react@0.10.0
  - @giantswarm/backstage-plugin-flux-react@0.15.1

## 0.10.0

### Minor Changes

- b2c5996: Roll up failing descendant status in the Flux resources tree and add a "Failing only" status filter. Parent nodes now show a warning indicator when any resource beneath them has `Ready=False` (visible while collapsed), and the new Status filter prunes the tree to only the paths that lead to failing resources — the UI equivalent of `flux get kustomizations --status-selector ready=false`.

### Patch Changes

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

- Updated dependencies [1fba94a]
- Updated dependencies [2978657]
- Updated dependencies [6c096fb]
- Updated dependencies [5859267]
- Updated dependencies [d7b570d]
- Updated dependencies [e62dd24]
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
- Updated dependencies [9c69597]
- Updated dependencies [5b5d408]
- Updated dependencies [57df63e]
- Updated dependencies [d6bec76]
- Updated dependencies [c4f3eca]
- Updated dependencies [fedd5d8]
- Updated dependencies [d129ee1]
- Updated dependencies [9312feb]
- Updated dependencies [9c0ba49]
- Updated dependencies [281d787]
- Updated dependencies [ef01d42]
- Updated dependencies [9602074]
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
- Updated dependencies [94a61cb]
- Updated dependencies [7b63a47]
- Updated dependencies [c604256]
- Updated dependencies [6b3ac77]
- Updated dependencies [4aa60ba]
- Updated dependencies [b8afa37]
- Updated dependencies [8e3b668]
- Updated dependencies [12aaa8b]
- Updated dependencies [610d01d]
- Updated dependencies [ca6ffd8]
- Updated dependencies [398c4b1]
- Updated dependencies [22b2ad6]
- Updated dependencies [fd7799f]
- Updated dependencies [582faca]
- Updated dependencies [ce9e155]
- Updated dependencies [e8c6d73]
- Updated dependencies [2b79a0c]
- Updated dependencies [c81464c]
- Updated dependencies [b9aff1b]
- Updated dependencies [fd05081]
- Updated dependencies [b4a3dee]
- Updated dependencies [ebd7572]
- Updated dependencies [eb7ed35]
- Updated dependencies [aecc202]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [f205e33]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [ba553f1]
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
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [ca3ad93]
- Updated dependencies [af67bbf]
- Updated dependencies [b032f65]
- Updated dependencies [0388b0e]
  - @giantswarm/backstage-plugin-kubernetes-react@1.0.0
  - @giantswarm/backstage-plugin-ui-react@0.9.0
  - @giantswarm/backstage-plugin-flux-react@0.15.0

## 0.9.2

### Patch Changes

- 2ed9ab4: Flux tree view now fills the available viewport height with its own internal scrolling, instead of collapsing to the height of the filter column. The tree also sits flush against the right and bottom page edges, and the gap above it is reduced.
- Updated dependencies [2ed9ab4]
  - @giantswarm/backstage-plugin-flux-react@0.14.2

## 0.9.1

### Patch Changes

- Updated dependencies [865790a]
  - @giantswarm/backstage-plugin-kubernetes-react@0.16.0
  - @giantswarm/backstage-plugin-flux-react@0.14.1

## 0.9.0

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

## 0.8.3

### Patch Changes

- Updated dependencies [b928d80]
- Updated dependencies [b928d80]
- Updated dependencies [8a1fbdc]
  - @giantswarm/backstage-plugin-ui-react@0.8.4
  - @giantswarm/backstage-plugin-kubernetes-react@0.15.0
  - @giantswarm/backstage-plugin-flux-react@0.13.2

## 0.8.2

### Patch Changes

- Updated dependencies [0860ea0]
- Updated dependencies [c06f5bf]
- Updated dependencies [b5802af]
- Updated dependencies [c06f5bf]
- Updated dependencies [c06f5bf]
  - @giantswarm/backstage-plugin-flux-react@0.13.0
  - @giantswarm/backstage-plugin-kubernetes-react@0.14.1
  - @giantswarm/backstage-plugin-ui-react@0.8.2

## 0.8.1

### Patch Changes

- Updated dependencies [9997d4a]
  - @giantswarm/backstage-plugin-kubernetes-react@0.14.0
  - @giantswarm/backstage-plugin-flux-react@0.12.1

## 0.8.0

### Minor Changes

- 915083b: Replace GSFeatureEnabled with NFS config-based extension toggling. Page and nav-item blueprints are now disabled by default and enabled via `app.extensions` in app-config.yaml. Delete FeatureEnabled and MainMenu components from gs plugin.
- ebd466f: Update Backstage dependencies from 1.47.3 to 1.48.2.

### Patch Changes

- Updated dependencies [668ab64]
- Updated dependencies [ebd466f]
  - @giantswarm/backstage-plugin-flux-react@0.12.0
  - @giantswarm/backstage-plugin-kubernetes-react@0.13.0
  - @giantswarm/backstage-plugin-ui-react@0.8.0

## 0.7.2

### Patch Changes

- Updated dependencies [dde73a8]
  - @giantswarm/backstage-plugin-kubernetes-react@0.12.0
  - @giantswarm/backstage-plugin-flux-react@0.11.1

## 0.7.1

### Patch Changes

- Updated dependencies [24c279b]
- Updated dependencies [d3fd8a5]
  - @giantswarm/backstage-plugin-ui-react@0.7.3
  - @giantswarm/backstage-plugin-flux-react@0.11.0

## 0.7.0

### Minor Changes

- f09f501: Migrate flux plugin to New Frontend System

## 0.6.9

### Patch Changes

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
  - @giantswarm/backstage-plugin-kubernetes-react@0.11.1

## 0.6.8

### Patch Changes

- Updated dependencies [23e9f63]
- Updated dependencies [8e3e4a4]
- Updated dependencies [8e3e4a4]
  - @giantswarm/backstage-plugin-kubernetes-react@0.11.0
  - @giantswarm/backstage-plugin-flux-react@0.9.0

## 0.6.7

### Patch Changes

- Updated dependencies [b4b5fc2]
- Updated dependencies [3e3dd4c]
- Updated dependencies [3e3dd4c]
  - @giantswarm/backstage-plugin-kubernetes-react@0.10.0
  - @giantswarm/backstage-plugin-flux-react@0.8.0

## 0.6.6

### Patch Changes

- Updated dependencies [edee516]
- Updated dependencies [edee516]
- Updated dependencies [edee516]
- Updated dependencies [edee516]
  - @giantswarm/backstage-plugin-kubernetes-react@0.9.0
  - @giantswarm/backstage-plugin-flux-react@0.7.1

## 0.6.5

### Patch Changes

- Updated dependencies [009baf6]
  - @giantswarm/backstage-plugin-flux-react@0.7.0

## 0.6.4

### Patch Changes

- f3f3a50: Consistent errors handling for chart tags requests.

## 0.6.3

### Patch Changes

- Updated dependencies [7f837a5]
  - @giantswarm/backstage-plugin-ui-react@0.7.0
  - @giantswarm/backstage-plugin-flux-react@0.6.2
  - @giantswarm/backstage-plugin-kubernetes-react@0.8.1

## 0.6.2

### Patch Changes

- Updated dependencies [d6b1c2d]
  - @giantswarm/backstage-plugin-kubernetes-react@0.8.0
  - @giantswarm/backstage-plugin-flux-react@0.6.1

## 0.6.1

### Patch Changes

- Updated dependencies [644308d]
  - @giantswarm/backstage-plugin-kubernetes-react@0.7.0
  - @giantswarm/backstage-plugin-flux-react@0.6.0

## 0.6.0

### Minor Changes

- 1f347ff: Changed Flux UI default view to resources overview.

### Patch Changes

- Updated dependencies [1f347ff]
- Updated dependencies [1f347ff]
- Updated dependencies [1f347ff]
- Updated dependencies [1f347ff]
  - @giantswarm/backstage-plugin-flux-react@0.5.5
  - @giantswarm/backstage-plugin-ui-react@0.6.1

## 0.5.2

### Patch Changes

- Updated dependencies [3b06846]
- Updated dependencies [c930bcf]
  - @giantswarm/backstage-plugin-kubernetes-react@0.6.0
  - @giantswarm/backstage-plugin-ui-react@0.6.0
  - @giantswarm/backstage-plugin-flux-react@0.5.4

## 0.5.1

### Patch Changes

- 212cfcb: Code clean-up and refactoring.
- 212cfcb: Switched from standard QueryClientProvider to PersistQueryClientProvider.
- Updated dependencies [212cfcb]
- Updated dependencies [212cfcb]
  - @giantswarm/backstage-plugin-kubernetes-react@0.5.1
  - @giantswarm/backstage-plugin-flux-react@0.5.3

## 0.5.0

### Minor Changes

- f206288: Added Flux status card.

### Patch Changes

- Updated dependencies [f206288]
  - @giantswarm/backstage-plugin-kubernetes-react@0.5.0
  - @giantswarm/backstage-plugin-flux-react@0.5.0
  - @giantswarm/backstage-plugin-ui-react@0.5.0

## 0.4.0

### Minor Changes

- 9e6fe22: Add table view for Flux resources.

### Patch Changes

- Updated dependencies [9e6fe22]
  - @giantswarm/backstage-plugin-kubernetes-react@0.4.0
  - @giantswarm/backstage-plugin-flux-react@0.4.0
  - @giantswarm/backstage-plugin-ui-react@0.4.0

## 0.3.1

### Patch Changes

- 791a215: Fixed Cluster selectors when only one cluster is configured.
- Updated dependencies [791a215]
  - @giantswarm/backstage-plugin-kubernetes-react@0.3.2

## 0.3.0

### Minor Changes

- 043fa87: Use filters layout for Flux overview UI.

### Patch Changes

- Updated dependencies [043fa87]
  - @giantswarm/backstage-plugin-kubernetes-react@0.3.0
  - @giantswarm/backstage-plugin-flux-react@0.3.0
  - @giantswarm/backstage-plugin-ui-react@0.3.0

## 0.2.3

### Patch Changes

- 8dc3086: Fixed Flux resource status transition.

## 0.2.2

### Patch Changes

- a8d459f: Made Flux overview tree items expanded by default.
- a8d459f: Fixed Flux resource highlighted state.
- a8d459f: Truncated Flux resource names in the overview tree.
- bade551: Handle Flux resource status when dependency is not ready.

## 0.2.1

### Patch Changes

- 835c08f: Fixed dark theme colors.

## 0.2.0

### Minor Changes

- 8685deb: Added Flux overview UI.

### Patch Changes

- Updated dependencies [8685deb]
  - @giantswarm/backstage-plugin-kubernetes-react@0.2.0
  - @giantswarm/backstage-plugin-ui-react@0.2.0
