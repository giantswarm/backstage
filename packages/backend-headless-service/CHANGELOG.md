# backend-headless-service

## 0.7.5

### Patch Changes

- df69454: With `NODE_USE_ENV_PROXY=1`, the backend refuses to start on a Node version that would let native `fetch` bypass the proxy, and the error names the version it needs (24.17 or later; Node 22 and Node 25 do not qualify). On those versions, Node's own proxy support did not stay in charge of `fetch` as the earlier entry said: loading undici 8 replaced Node's proxy dispatcher with a direct one, so catalog URL reads, the scaffolder and most plugins silently went around the proxy. `configureFetchProxy` runs the check through the new `assertEnvProxySupported`.
- Updated dependencies [77d1c12]
- Updated dependencies [dfc4bdf]
- Updated dependencies [df69454]
- Updated dependencies [ddb2796]
- Updated dependencies [21927b0]
- Updated dependencies [dfa9f3a]
- Updated dependencies [06dfa3d]
- Updated dependencies [65d940b]
- Updated dependencies [cc7cfb8]
- Updated dependencies [371d5cd]
- Updated dependencies [3d72b80]
  - @internal/backend-common@0.6.2
  - @giantswarm/backstage-plugin-auth-backend-module-gs@0.18.0
  - @giantswarm/backstage-plugin-scaffolder-backend-module-gs@0.13.2

## 0.7.4

### Patch Changes

- Updated dependencies [e351d7d]
- Updated dependencies [c628d76]
  - @giantswarm/backstage-plugin-auth-backend-module-gs@0.17.0

## 0.7.3

### Patch Changes

- 89e1d7d: The backend routes Node's native `fetch` through the `GLOBAL_AGENT_HTTP_PROXY` / `GLOBAL_AGENT_HTTPS_PROXY` proxy, honouring `GLOBAL_AGENT_NO_PROXY`. `global-agent` only patches the `http`/`https` modules, so behind an egress proxy the catalog's URL reads (locations, templates) failed with `fetch failed`. `@internal/backend-common` exports `configureFetchProxy`, which installs undici's `EnvHttpProxyAgent` as the global dispatcher; with `NODE_USE_ENV_PROXY=1` Node's own proxy support stays in charge.
- db58c71: Replace the `@devangelista/backstage-scaffolder-kubernetes` and
  `@aws/aws-core-plugin-for-backstage-scaffolder-actions` scaffolder plugins with
  an in-repo `kube:apply` action in the GS scaffolder backend module.

  - `kube:apply` keeps the exact action ID and input schema
    (`manifest`, `namespaced`, `clusterName`, `token`), so existing templates —
    including the hidden `agent-deployment` template driven by the Agent Platform
    create flow — keep working unchanged. It resolves clusters from
    `kubernetes.clusterLocatorMethods` (type `config`) the same way as before:
    OIDC clusters use the per-task user token, `serviceAccount` clusters their
    static token, with a fallback to the default kubeconfig.
  - The other actions from those plugins (`kube:delete`, `kube:job:wait`,
    `aws:cloudcontrol:create`, `aws:codecommit:publish`, `aws:eventbridge:event`,
    `aws:s3:cp`) have no usage in any template and are dropped.
  - The devangelista plugin pinned old `@backstage/*` and
    `@kubernetes/client-node` ranges, nesting ~185MB of duplicate dependencies
    (including the deprecated `@backstage/backend-common`, which is now gone
    entirely); the AWS plugin nested another ~80MB of duplicate `@aws-sdk`
    clients. Together with a `yarn dedupe`, `node_modules` shrinks by roughly
    850MB, most of which was shipped in the backend image.

- efa48a7: The backend reads GitHub files and trees from branches and tags whose name contains a slash, such as a scaffolder template at `https://github.com/<org>/<repo>/blob/feat/x/templates/t/template.yaml`. The default GitHub URL reader took `feat` for the branch and `x/templates/...` for the path, so the read failed with not found. `@internal/backend-common` exports `githubUrlReaderFactory`. It reads every URL as before and only when that finds nothing looks up the longest branch, else tag, that the path starts with, and reads its commit; files found by a search keep the ref in their URL.
- Updated dependencies [9c3a9c4]
- Updated dependencies [89e1d7d]
- Updated dependencies [0a10f54]
- Updated dependencies [9fd228e]
- Updated dependencies [db58c71]
- Updated dependencies [a1292a5]
- Updated dependencies [8967f50]
- Updated dependencies [efa48a7]
- Updated dependencies [e9a6141]
- Updated dependencies [e5bd97a]
- Updated dependencies [4785d59]
- Updated dependencies [c3ec30a]
- Updated dependencies [cba71a8]
  - @giantswarm/backstage-plugin-auth-backend-module-gs@0.16.0
  - @internal/backend-common@0.6.0
  - @giantswarm/backstage-plugin-scaffolder-backend-module-gs@0.13.0

## 0.7.2

### Patch Changes

- Updated dependencies [865790a]
  - @giantswarm/backstage-plugin-auth-backend-module-gs@0.15.0

## 0.7.1

### Patch Changes

- Updated dependencies [5b7e7ba]
  - @giantswarm/backstage-plugin-auth-backend-module-gs@0.14.0

## 0.7.0

### Minor Changes

- 89aa3f2: Use custom X-Backstage-Token header for Backstage identity tokens to avoid conflicts with ingress-level Basic auth on the Authorization header.

### Patch Changes

- Updated dependencies [89aa3f2]
  - @internal/backend-common@0.5.0

## 0.6.1

### Patch Changes

- Updated dependencies [b928d80]
  - @giantswarm/backstage-plugin-scaffolder-backend-module-gs@0.12.0

## 0.6.0

### Minor Changes

- ebd466f: Update Backstage dependencies from 1.47.3 to 1.48.2.

### Patch Changes

- Updated dependencies [ebd466f]
  - @internal/backend-common@0.4.0
  - @giantswarm/backstage-plugin-auth-backend-module-gs@0.13.0
  - @giantswarm/backstage-plugin-scaffolder-backend-module-gs@0.11.0

## 0.5.1

### Patch Changes

- Updated dependencies [a68a2b2]
  - @giantswarm/backstage-plugin-auth-backend-module-gs@0.12.0

## 0.5.0

### Minor Changes

- a478023: Added Kubernetes plugin to the backend-headless-service package.

## 0.4.0

### Minor Changes

- 3b06846: Update Backstage to v1.43.

## 0.3.1

### Patch Changes

- d7a5609: Fixed helm chart for extraEnvVars

## 0.3.0

### Minor Changes

- 2294710: Updated Backstage to v1.40.1.

### Patch Changes

- Updated dependencies [2294710]
  - @giantswarm/backstage-plugin-auth-backend-module-gs@0.11.0
  - @internal/backend-common@0.3.0
  - @giantswarm/backstage-plugin-scaffolder-backend-module-gs@0.10.0

## 0.2.0

### Minor Changes

- 4c21763: Added a headless backend package to serve auth and scaffolder plugins separately from the main backend instance.

### Patch Changes

- Updated dependencies [4c21763]
  - @internal/backend-common@0.2.0
