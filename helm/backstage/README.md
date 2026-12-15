# backstage

Backstage app provided by Giant Swarm

**Homepage:** <https://github.com/giantswarm/backstage>

## Requirements

| Repository | Name | Version |
|------------|------|---------|
| oci://registry-1.docker.io/bitnamicharts | common | 2.41.0 |

## Architecture support

The `giantswarm/backstage` and `giantswarm/postgresql-cnpg` images are published
for `linux/amd64` and `linux/arm64` as manifest lists, so the chart runs on a
cluster with either architecture, or a mix of both.

Pin an image by the digest of the manifest list, never by the digest of one
architecture's manifest. A per-architecture digest defeats platform resolution:
the kubelet pulls that architecture on every node and the container exits with
`exec format error` on the others. Read the index digest with:

```
skopeo inspect --format '{{.Digest}}' docker://gsoci.azurecr.io/giantswarm/postgresql-cnpg:18.0
```

To steer placement, use `nodeSelector` for the Backstage pod and
`database.postgresql.affinity` for the PostgreSQL instance pods.

## Memory

The default memory limit is `1Gi` with a `512Mi` request. Node sizes the V8 heap
from the container's cgroup limit — about 55 % of it — and the rest of the
container's memory is the backend's native footprint (loaded modules, buffers,
the database driver), which is about 250-300 MiB regardless of the limit.
Measured on the 2.8.1 image under the portal's browser e2e suite
(`yarn test:e2e:agentlab`, cgroup `memory.peak` of the container):

| Limit   | V8 heap ceiling | Idle RSS (fresh pod) | Peak under the suite | Outcome                                |
| ------- | --------------- | -------------------- | -------------------- | -------------------------------------- |
| `600Mi` | 348 MiB         | ~450 MiB             | hits the limit       | main thread OOM-killed, pod restarts   |
| `1Gi`   | 560 MiB         | ~520 MiB             | 656 MiB              | 0 restarts, 368 MiB headroom           |
| `8Gi`   | 2240 MiB        | ~1000 MiB            | 1171 MiB             | V8 grows into the room; not a need     |

An unlimited container is not a measurement of what the backend needs: V8
grows the heap lazily into whatever the cgroup allows. Keep an override of
`resources.limits.memory` at `1Gi` or above; a lower limit shrinks the heap
but not the native footprint, and the sum is what the kernel enforces. Setting
`NODE_OPTIONS=--max-old-space-size` is not needed for the default, because the
heap already follows the limit; it would also replace the image's
`NODE_OPTIONS`, so it has to repeat `--require /app/instrumentation.js` to
keep tracing.

## Secret values

The values that end up in `<name>-secrets`, `<name>-dex-auth-credentials-secret`
and `<name>-oci-registry-credentials-secret` (`authSessionSecret`, the API
tokens and keys, the Sentry DSNs, `dexAuthCredentials`, `ociRegistryCredentials`,
…) go into the Secret's `data` as they are, so they must be base64-encoded
(`printf %s "$value" | base64 -w0`). A plaintext value fails the render and
names the value. `githubAppCredentials`, `google.credentialsJson` and
`pluginKeys` are the exception: they are plaintext (`stringData`).

## Values

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| name | string | `"backstage"` | Name used for all Kubernetes resources (Deployment, Service, Ingress, etc.) |
| replicas | int | `1` | Number of Backstage backend replicas |
| backstageDiscovery | object | `{"kubernetesId":"backstage"}` | Backstage service discovery settings |
| backstageDiscovery.kubernetesId | string | `"backstage"` | Value to set for the backstage.io/kubernetes-id label on all resources, used for entity discovery in Backstage |
| userID | int | `1000` | User ID for the pod security context (runAsUser) |
| groupID | int | `1000` | Group ID for the pod security context (runAsGroup) |
| fsGroupID | string | `nil` | Group ID for the pod security context (fsGroup). When set, Kubernetes chowns mounted volume roots to this GID on mount, so the non-root Backstage process can write to freshly provisioned PVCs (e.g. file-backed SQLite). Leave unset if no volumes need writing. |
| image | object | `{"name":"backstage","repository":"giantswarm/backstage"}` | Container image settings |
| image.name | string | `"backstage"` | Container name in the pod spec |
| image.repository | string | `"giantswarm/backstage"` | Image repository path (prepended with registry.domain to form the full image reference) |
| port | int | `7007` | Container port for the Backstage backend, also used for the Service and Ingress backend |
| probes | object | `{"liveness":{"failureThreshold":3,"initialDelaySeconds":10,"periodSeconds":15,"timeoutSeconds":5},"readiness":{"failureThreshold":3,"initialDelaySeconds":5,"periodSeconds":10,"timeoutSeconds":5},"startup":{"failureThreshold":60,"periodSeconds":10,"timeoutSeconds":5}}` | Startup, liveness and readiness probe timing for the Backstage container. The HTTP path/port are fixed (`/.backstage/health/v1/{liveness,readiness}` on `port`, startup on readiness); only the timing fields are tunable. `timeoutSeconds` defaults to 5 (k8s default is 1) because the Backstage backend can take >1s to answer the health endpoint under CPU pressure (CPU limit is 500m by default and event-loop stalls during plugin startup, GC, or DB reconnects produce `context deadline exceeded` warnings with the k8s default). |
| probes.liveness | object | `{"failureThreshold":3,"initialDelaySeconds":10,"periodSeconds":15,"timeoutSeconds":5}` | Liveness probe timing |
| probes.liveness.initialDelaySeconds | int | `10` | Seconds after the container starts before the first liveness probe is performed |
| probes.liveness.periodSeconds | int | `15` | How often (in seconds) to perform the liveness probe |
| probes.liveness.timeoutSeconds | int | `5` | Number of seconds after which the liveness probe times out |
| probes.liveness.failureThreshold | int | `3` | Consecutive failures required to mark the container Unhealthy |
| probes.readiness | object | `{"failureThreshold":3,"initialDelaySeconds":5,"periodSeconds":10,"timeoutSeconds":5}` | Readiness probe timing |
| probes.readiness.initialDelaySeconds | int | `5` | Seconds after the container starts before the first readiness probe is performed |
| probes.readiness.periodSeconds | int | `10` | How often (in seconds) to perform the readiness probe |
| probes.readiness.timeoutSeconds | int | `5` | Number of seconds after which the readiness probe times out |
| probes.readiness.failureThreshold | int | `3` | Consecutive failures required to mark the container NotReady |
| probes.startup | object | `{"failureThreshold":60,"periodSeconds":10,"timeoutSeconds":5}` | Startup probe timing, on the readiness endpoint: liveness and readiness wait until the backend has started. Sized for a backend that waits up to five minutes for its database (a CNPG primary coming up) plus its own start; one that has not started by then is restarted. |
| probes.startup.periodSeconds | int | `10` | How often (in seconds) to perform the startup probe |
| probes.startup.timeoutSeconds | int | `5` | Number of seconds after which the startup probe times out |
| probes.startup.failureThreshold | int | `60` | Consecutive failures before the container is restarted; with periodSeconds the time the backend has to start |
| registry | object | `{"domain":"gsoci.azurecr.io"}` | Container image registry settings |
| registry.domain | string | `"gsoci.azurecr.io"` | Container image registry domain prepended to image.repository |
| resources | object | `{"limits":{"cpu":"500m","memory":"1Gi"},"requests":{"cpu":"20m","memory":"512Mi"},"verticalPodAutoscaler":{"enabled":true}}` | Resource requests, limits, and autoscaler settings for the Backstage container |
| resources.verticalPodAutoscaler | object | `{"enabled":true}` | Vertical Pod Autoscaler settings |
| resources.verticalPodAutoscaler.enabled | bool | `true` | Render a `VerticalPodAutoscaler` for automatic resource adjustment. It also renders only when the cluster serves `autoscaling.k8s.io/v1/VerticalPodAutoscaler` (`helm template` needs `--api-versions autoscaling.k8s.io/v1/VerticalPodAutoscaler`), so an install on a cluster without the VPA CRD succeeds; set `false` to drop it everywhere |
| resources.requests | object | `{"cpu":"20m","memory":"512Mi"}` | CPU and memory resource requests |
| resources.requests.cpu | string | `"20m"` | CPU resource request for the Backstage container |
| resources.requests.memory | string | `"512Mi"` | Memory resource request for the Backstage container. Sized to the backend's steady state: it idles at about 500 MiB RSS under the default limit, because Node sizes its heap from the container's memory limit (see `resources.limits.memory`) and V8 uses that room |
| resources.limits | object | `{"cpu":"500m","memory":"1Gi"}` | CPU and memory resource limits |
| resources.limits.cpu | string | `"500m"` | CPU resource limit for the Backstage container |
| resources.limits.memory | string | `"1Gi"` | Memory resource limit for the Backstage container. Node sizes the V8 heap from this limit (about 55 %: a 560 MiB heap under 1Gi, 348 MiB under the former 600Mi) and the rest is the backend's native memory (about 250-300 MiB). Under the portal's browser e2e suite the container peaks at about 660 MiB with a 1Gi limit; at 600Mi the main thread was OOM-killed. Keep any override at 1Gi or above (see "Memory" in the README) |
| authSessionSecret | string | `""` | Secret used for signing authentication sessions (exposed as AUTH_SESSION_SECRET env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| circleci | object | `{"apiToken":""}` | CircleCI integration settings |
| circleci.apiToken | string | `""` | CircleCI API token for pipeline integration (exposed as CIRCLECI_API_TOKEN env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| common | object | `{}` | Bitnami common library chart settings (subchart dependency) |
| dexAuthCredentials | object | `{}` | Dex authentication provider credentials, keyed by provider name. Each entry generates AUTH_DEX_<NAME>_CLIENT_ID and AUTH_DEX_<NAME>_CLIENT_SECRET env vars. Both values of an entry are base64-encoded: the chart writes them into the Secret's `data` as is |
| githubAuthCredentials | object | `{"clientID":"","clientSecret":""}` | GitHub OAuth credentials for user authentication |
| githubAuthCredentials.clientID | string | `""` | GitHub OAuth App client ID (exposed as GITHUB_OAUTH_CLIENT_ID env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| githubAuthCredentials.clientSecret | string | `""` | GitHub OAuth App client secret (exposed as GITHUB_OAUTH_CLIENT_SECRET env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| githubAppCredentials | object | `{"appId":0,"clientId":"","clientSecret":"","privateKey":"","webhookSecret":"","webhookUrl":""}` | GitHub App credentials for repository access and webhooks |
| githubAppCredentials.appId | int | `0` | GitHub App ID |
| githubAppCredentials.webhookUrl | string | `""` | GitHub App webhook URL |
| githubAppCredentials.clientId | string | `""` | GitHub App OAuth client ID |
| githubAppCredentials.clientSecret | string | `""` | GitHub App OAuth client secret |
| githubAppCredentials.webhookSecret | string | `""` | GitHub App webhook secret |
| githubAppCredentials.privateKey | string | `""` | GitHub App private key (PEM format) |
| github | object | `{"publicReadToken":""}` | GitHub integration settings (PAT used as fallback by catalog processors when the GitHub App lacks access to a repository) |
| github.publicReadToken | string | `""` | GitHub personal access token with public read access (exposed as GITHUB_PUBLIC_READ_TOKEN env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| grafana | object | `{"apiToken":""}` | Grafana integration settings |
| grafana.apiToken | string | `""` | Grafana API token for dashboard integration (exposed as GRAFANA_TOKEN env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| sentry | object | `{"app":{"dsn":""},"backend":{"dsn":""},"reportURI":""}` | Sentry error tracking settings |
| sentry.app | object | `{"dsn":""}` | Sentry settings for the frontend application |
| sentry.app.dsn | string | `""` | Sentry DSN for the frontend app (exposed as SENTRY_DSN_APP env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| sentry.backend | object | `{"dsn":""}` | Sentry settings for the backend service |
| sentry.backend.dsn | string | `""` | Sentry DSN for the backend service (exposed as SENTRY_DSN_BACKEND env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| sentry.reportURI | string | `""` | Sentry CSP report URI (exposed as SENTRY_REPORT_URI env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| telemetrydeck | object | `{"salt":""}` | TelemetryDeck analytics settings |
| telemetrydeck.salt | string | `""` | TelemetryDeck salt for hashing user identifiers (exposed as TELEMETRYDECK_SALT env var). Public by design, not a credential; see the note in templates/secrets.yaml. Base64-encoded: the chart writes it into the Secret's `data` as is |
| aws | object | `{"accessKeyID":"","secretAccessKey":""}` | AWS credentials for S3 and other AWS service integrations |
| aws.accessKeyID | string | `""` | AWS access key ID (exposed as AWS_ACCESS_KEY_ID env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| aws.secretAccessKey | string | `""` | AWS secret access key (exposed as AWS_SECRET_ACCESS_KEY env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| externalAccess | object | `{"mcpToken":""}` | External access settings for programmatic API access |
| externalAccess.mcpToken | string | `""` | Bearer token for MCP (Model Context Protocol) external access (exposed as EXTERNAL_ACCESS_MCP_TOKEN env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| anthropic | object | `{"apiKey":""}` | Anthropic AI provider settings |
| anthropic.apiKey | string | `""` | Anthropic API key for AI chat features (exposed as ANTHROPIC_API_KEY env var). Not needed when aiChat.anthropic.provider is vertex, where the Google service account is the credential instead. Base64-encoded: the chart writes it into the Secret's `data` as is |
| openai | object | `{"apiKey":""}` | OpenAI provider settings |
| openai.apiKey | string | `""` | OpenAI API key for AI chat features (exposed as OPENAI_API_KEY env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| google | object | `{"credentialsJson":"","location":"","project":""}` | Google Vertex AI provider settings for AI chat (used by gemini-* models, and by claude-* models when aiChat.anthropic.provider is vertex) |
| google.project | string | `""` | GCP project ID for Vertex AI (exposed as GOOGLE_CLOUD_PROJECT env var) |
| google.location | string | `""` | Vertex AI region, e.g. europe-west1 (exposed as GOOGLE_CLOUD_LOCATION env var) |
| google.credentialsJson | string | `""` | Service-account JSON content for Vertex AI authentication. When set, mounted as a file at /app/google/credentials.json (SOPS-encrypted in gitops). google-auth-library uses it to mint and auto-refresh short-lived OAuth2 tokens |
| pagerduty | object | `{"apiToken":""}` | PagerDuty integration settings |
| pagerduty.apiToken | string | `""` | PagerDuty API token for incident management integration (exposed as PAGERDUTY_TOKEN env var). Base64-encoded: the chart writes it into the Secret's `data` as is |
| sharedConfig | object | `{}` | Shared configuration that generates a ConfigMap. Can be referenced in the main app configuration with $include keyword |
| observability | object | `{"metrics":{"enabled":false,"port":9464},"otel":{"endpoint":"","headers":"","protocol":"grpc","resourceAttributes":"","sampler":"parentbased_traceidratio","samplerArg":"0.1"}}` | OpenTelemetry trace export from the backend, as the standard OTEL_* variables. Nothing is exported while `endpoint` is empty. |
| observability.otel.endpoint | string | `""` | OTLP collector URL (OTEL_EXPORTER_OTLP_ENDPOINT), e.g. `http://otlp-gateway.kube-system.svc:4317` for gRPC. Empty: no export and none of the variables below is set. |
| observability.otel.protocol | string | `"grpc"` | OTLP protocol (OTEL_EXPORTER_OTLP_PROTOCOL). |
| observability.otel.headers | string | `""` | OTLP headers as `key=value` pairs separated by commas (OTEL_EXPORTER_OTLP_HEADERS), e.g. `X-Scope-OrgID=giantswarm` for the collector's tenant. |
| observability.otel.resourceAttributes | string | `""` | Resource attributes as `key=value` pairs separated by commas, appended to the pod's `k8s.pod.name`, `k8s.namespace.name` and `k8s.node.name` (OTEL_RESOURCE_ATTRIBUTES). |
| observability.otel.sampler | string | `"parentbased_traceidratio"` | Trace sampler (OTEL_TRACES_SAMPLER). The parent-based default follows the sampling decision of an incoming `traceparent` and samples root spans by `samplerArg`. |
| observability.otel.samplerArg | string | `"0.1"` | Sampler argument (OTEL_TRACES_SAMPLER_ARG): the ratio of root spans sampled for the `traceidratio` samplers. |
| observability.metrics | object | `{"enabled":false,"port":9464}` | Prometheus metrics export from the backend, on a `metrics` container port and Service port. Off by default: enabling it changes the pod's ports. The chart's network policies select the database pods only, so the scrape needs no policy of its own. |
| observability.metrics.enabled | bool | `false` | Start the OpenTelemetry SDK's Prometheus exporter (OTEL_METRICS_EXPORTER=prometheus) and serve `/metrics` on `port`. |
| observability.metrics.port | int | `9464` | Port the Prometheus exporter listens on (OTEL_EXPORTER_PROMETHEUS_PORT), also the `metrics` container port and Service port. |
| architecture | string | `""` | Target CPU architecture for this workload. Empty imposes no constraint. `arm64` pins the pod to arm64 nodes, adding both the `kubernetes.io/arch` node selector and the toleration for the `kubernetes.io/arch=arm64:NoSchedule` taint that Giant Swarm arm64 node pools carry. Both are required, so this single value sets both. Requires a multi-arch container image; an amd64-only image will crash-loop with `exec format error` on an arm64 node. Applies to the Backstage pod only; the CNPG instances are placed by `database.postgresql.affinity`. |
| nodeSelector | object | `{}` | Node selector labels to constrain pod scheduling to specific nodes. Merged with `architecture`. Pinning to arm64 here rather than through `architecture` also adds the arm64 taint toleration, so either route is safe. A value that contradicts `architecture` fails the render. |
| tolerations | list | `[]` | Tolerations for pod scheduling. Merged with the toleration that `architecture: arm64` adds. |
| strategy | object | `{}` | Deployment update strategy. When empty, the Kubernetes default (RollingUpdate) is used. Set to `{type: Recreate}` when backing the pod with a ReadWriteOnce PVC (e.g. file-backed SQLite) so upgrades don't deadlock on the volume. |
| networkPolicy | object | `{"enabled":true,"flavor":"cilium"}` | Network policy settings |
| networkPolicy.enabled | bool | `true` | Render the network policies the chart ships. Turn this off on a cluster whose policy flavor the chart does not render. |
| networkPolicy.flavor | string | `"cilium"` | Policy flavor to render. The `kubernetes` flavor is not an exact equivalent of the `cilium` one: it has no `world` or `kube-apiserver` entity, so the egress leg that carries object storage and Kubernetes API traffic is `0.0.0.0/0` on 443 and 6443. Widen that leg in the template if the cluster reaches an object store on another port. |
| database | object | `{"engine":"sqlite","postgresql":{"affinity":{},"clusterNameSuffix":"cnpg","image":"giantswarm/postgresql-cnpg:18.0@sha256:7c998e8352408ff5dbb74bcd945c3ef6578b7185c97aca9b89e4cc9fcbdf4716","imagePullSecrets":[],"instances":2,"maxConnections":400,"operatorNamespace":"cnpg-system","podMonitor":{"enabled":true},"pool":{"max":2,"plugins":{"catalog":10,"scaffolder":5,"search":5},"pluginsWithDatabase":25},"resources":{"limits":{"cpu":"1000m","ephemeral-storage":"2Gi","memory":"1Gi"},"requests":{"cpu":"200m","ephemeral-storage":"1Gi","memory":"512Mi"}},"storageSize":"5Gi","superuserReservedConnections":3}}` | Database configuration |
| database.engine | string | `"sqlite"` | Database engine to use. `postgresql` deploys a CNPG cluster and points the backend at it (`backend.database` with `client: pg`, schema division mode, TLS verified against the cluster's CA mounted at `/app/database-ca-certificate/ca.crt`); a `backend.database` block in `backstage.appConfig` or `backstage.extraAppConfig` still overrides it and carries its own `connection.ssl` (`ca: {$file: /app/database-ca-certificate/ca.crt}`, `rejectUnauthorized: true`), since CNPG also accepts plaintext clients |
| database.postgresql | object | `{"affinity":{},"clusterNameSuffix":"cnpg","image":"giantswarm/postgresql-cnpg:18.0@sha256:7c998e8352408ff5dbb74bcd945c3ef6578b7185c97aca9b89e4cc9fcbdf4716","imagePullSecrets":[],"instances":2,"maxConnections":400,"operatorNamespace":"cnpg-system","podMonitor":{"enabled":true},"pool":{"max":2,"plugins":{"catalog":10,"scaffolder":5,"search":5},"pluginsWithDatabase":25},"resources":{"limits":{"cpu":"1000m","ephemeral-storage":"2Gi","memory":"1Gi"},"requests":{"cpu":"200m","ephemeral-storage":"1Gi","memory":"512Mi"}},"storageSize":"5Gi","superuserReservedConnections":3}` | Settings for the PostgreSQL database (only used when engine is "postgresql") |
| database.postgresql.clusterNameSuffix | string | `"cnpg"` | Suffix appended to the chart name to form the CNPG cluster resource name |
| database.postgresql.instances | int | `2` | Number of PostgreSQL instances in the CNPG cluster |
| database.postgresql.storageSize | string | `"5Gi"` | Persistent volume size for the PostgreSQL CNPG cluster |
| database.postgresql.maxConnections | int | `400` | PostgreSQL `max_connections` of the CNPG cluster. The backend pods that hold connections at once during a rollout (two per replica, the terminating ones included, plus the surge) share it less `superuserReservedConnections`, each with every plugin's pool plus two: the render fails when they do not fit. Every connection costs the instance memory: raise `resources` with it. |
| database.postgresql.superuserReservedConnections | int | `3` | PostgreSQL `superuser_reserved_connections` of the CNPG cluster: the slots kept for the operator's superuser, which the backend's `app` role never gets. |
| database.postgresql.resources | object | `{"limits":{"cpu":"1000m","ephemeral-storage":"2Gi","memory":"1Gi"},"requests":{"cpu":"200m","ephemeral-storage":"1Gi","memory":"512Mi"}}` | Resources of each CNPG instance, sized for `maxConnections`. |
| database.postgresql.pool | object | `{"max":2,"plugins":{"catalog":10,"scaffolder":5,"search":5},"pluginsWithDatabase":25}` | The backend's database pools: every backend plugin holds its own, which releases idle connections (min 0). |
| database.postgresql.pool.max | int | `2` | Connections per plugin pool for the plugins without an entry in `plugins`: most open one only for their service-to-service keys. |
| database.postgresql.pool.plugins | object | `{"catalog":10,"scaffolder":5,"search":5}` | Connections per plugin pool by plugin id, for the busy plugins. |
| database.postgresql.pool.pluginsWithDatabase | int | `25` | Backend plugins in the image, each with a pool. The backend's tests check it against packages/backend/src/index.ts. |
| database.postgresql.operatorNamespace | string | `"cnpg-system"` | Namespace the CloudNativePG operator runs in. The network policy admits it on the instance status port, so the operator can extract instance status and start replica creation. |
| database.postgresql.image | string | `"giantswarm/postgresql-cnpg:18.0@sha256:7c998e8352408ff5dbb74bcd945c3ef6578b7185c97aca9b89e4cc9fcbdf4716"` | PostgreSQL container image for the CNPG cluster (registry.domain is prepended). The image is published for linux/amd64 and linux/arm64; the digest must name the index, not one architecture's manifest, or the kubelet pulls the wrong architecture and the container exits with `exec format error`. |
| database.postgresql.imagePullSecrets | list | `[]` | Pull secrets for the CNPG cluster images, as a list of `{name: <secret>}`. The bootstrap init container runs the operator image, so a private mirror needs an entry here. |
| database.postgresql.affinity | object | `{}` | Placement for the CNPG instance pods. This is CloudNativePG's own `AffinityConfiguration`, not a core Kubernetes `Affinity`: the keys are `enablePodAntiAffinity`, `topologyKey`, `podAntiAffinityType`, `nodeSelector`, `tolerations`, `nodeAffinity`, `additionalPodAffinity` and `additionalPodAntiAffinity`. |
| database.postgresql.podMonitor.enabled | bool | `true` | Render a Prometheus Operator `PodMonitor` for the CNPG cluster, with the `observability.giantswarm.io/tenant` label. It also renders only when the cluster serves `monitoring.coreos.com/v1/PodMonitor` (`helm template` needs `--api-versions monitoring.coreos.com/v1/PodMonitor`), so an install on a cluster without the Prometheus Operator CRDs succeeds; set `false` to drop it everywhere |
| branding | object | `{"assetsPath":"/app/branding-assets","enabled":false,"volume":{"configMap":{}}}` | Custom branding/UI asset settings (logos and favicons served by the branding backend plugin) |
| branding.enabled | bool | `false` | Enable serving custom branding assets (logos) from a mounted volume |
| branding.assetsPath | string | `"/app/branding-assets"` | Filesystem path inside the container where branding assets are mounted |
| branding.volume | object | `{"configMap":{}}` | Volume source for the branding assets. Currently only the `configMap` source is supported; the volume `name` is supplied by the chart. |
| branding.volume.configMap | object | `{}` | ConfigMap volume source. At minimum, set `.name` to the name of the ConfigMap holding the assets |
| backstage | object | `{"appConfig":{},"args":["--config","app-config.yaml","--config","app-config.production.yaml"],"command":["node","packages/backend"],"extraAppConfig":[],"extraEnvVars":[],"extraEnvVarsCM":[],"extraEnvVarsSecrets":[],"extraVolumeMounts":[],"extraVolumes":[],"initContainers":[],"musterWorkloadToken":{"enabled":false,"expirationSeconds":3600},"serverShutdownDelay":"10s"}` | Backstage application parameters |
| backstage.command | list | `["node","packages/backend"]` | Container command to start the Backstage backend |
| backstage.args | list | `["--config","app-config.yaml","--config","app-config.production.yaml"]` | Arguments passed to the Backstage container, the base layer of the backend's configuration: by default the image's bundled config files, as in the image's `CMD` (`command` replaces the `CMD`, so the chart restates them here). The chart's own `--config` flags (database, appConfig, extraAppConfig, branding) follow these, so they override the bundled values. An installation that sets `args` replaces this list and keeps the bundled files only if it names them |
| backstage.serverShutdownDelay | string | `"10s"` | How long the backend keeps serving after SIGTERM, with its readiness at 503, before it stops its server (`backend.lifecycle.serverShutdownDelay`). Covers the time the gateway takes to drop a terminating pod from its endpoints; without it every rollout answers requests still routed to the old pod with the gateway's "upstream connect error". Must stay below the pod's termination grace period (30 s) |
| backstage.extraAppConfig | list | `[]` | Extra app configuration files to inline into command arguments, each referencing a ConfigMap. Backstage reads them at start and the chart does not render the ConfigMaps, so a change to one rolls the pod only through the entry's optional `checksum`: whoever renders the ConfigMap sets it to a hash of the ConfigMap's data, and the pod template's `checksum/extra-app-config` annotation changes with it |
| backstage.appConfig | object | `{}` | Inline Backstage app configuration that generates a ConfigMap automatically. Do not use for sensitive data |
| backstage.extraEnvVars | list | `[]` | Extra environment variables for the Backstage container |
| backstage.extraEnvVarsCM | list | `[]` | Names of existing ConfigMaps to mount as envFrom sources in the Backstage container |
| backstage.extraEnvVarsSecrets | list | `[]` | Names of existing Secrets to mount as envFrom sources in the Backstage container |
| backstage.extraVolumeMounts | list | `[]` | Additional volume mounts for the Backstage container |
| backstage.extraVolumes | list | `[]` | Additional volumes for the Backstage pod |
| backstage.musterWorkloadToken | object | `{"enabled":false,"expirationSeconds":3600}` | The portal backend's own workload identity for muster's inline tool approval and sign-in handoff: a projected token of the portal's ServiceAccount (audience `muster`, renewed by the kubelet) at `/var/run/secrets/muster.giantswarm.io/serviceaccount/token`, named in `muster.workloadTokenFile`. muster takes it only from a ServiceAccount bound to its Role `muster-approval-decider` (bind `<release namespace>/<name>` there); off, no token is sent and the chat opens muster's approval pages instead |
| backstage.musterWorkloadToken.enabled | bool | `false` | Project the token and set `muster.workloadTokenFile` |
| backstage.musterWorkloadToken.expirationSeconds | int | `3600` | Requested lifetime of the token in seconds, at most a day; the backend re-reads the file on every request |
| backstage.initContainers | list | `[]` | Init containers to run before the Backstage container starts. Common use: `chown` a freshly provisioned PVC mount so the non-root Backstage user can write to it. |
| ingress | object | `{"annotations":{"cert-manager.io/cluster-issuer":"letsencrypt-giantswarm","kubernetes.io/tls-acme":"true","nginx.ingress.kubernetes.io/force-ssl-redirect":"true","nginx.ingress.kubernetes.io/proxy-body-size":"6m"},"className":"nginx","enabled":true,"hostnames":["default-hostname"]}` | Traditional Ingress configuration |
| ingress.enabled | bool | `true` | Enable the Kubernetes Ingress resource for external HTTP access |
| ingress.className | string | `"nginx"` | Ingress class name |
| ingress.annotations | object | `{"cert-manager.io/cluster-issuer":"letsencrypt-giantswarm","kubernetes.io/tls-acme":"true","nginx.ingress.kubernetes.io/force-ssl-redirect":"true","nginx.ingress.kubernetes.io/proxy-body-size":"6m"}` | Annotations applied to the Ingress resource |
| ingress.hostnames | list | `["default-hostname"]` | Hostnames for the Ingress rules and TLS configuration |
| route | object | `{"additionalRules":[],"annotations":{},"backendTrafficPolicy":{"annotations":{},"enabled":true,"labels":{},"spec":{}},"enabled":false,"filters":[],"hostnames":[],"kind":"HTTPRoute","labels":{},"matches":[{"path":{"type":"PathPrefix","value":"/"}}],"name":"","parentRefs":[],"securityPolicy":{"annotations":{},"authorization":{},"basicAuth":{},"cors":{},"enabled":false,"extAuth":{},"jwt":{},"labels":{},"oidc":{}}}` | Gateway API route configuration |
| route.enabled | bool | `false` | Enable the Gateway API HTTPRoute resource |
| route.kind | string | `"HTTPRoute"` | Route resource kind |
| route.name | string | `""` | Route name (defaults to .Values.name) |
| route.annotations | object | `{}` | Annotations applied to the route resource |
| route.labels | object | `{}` | Labels applied to the route resource |
| route.hostnames | list | `[]` | Hostnames for the route (supports Go templating) |
| route.parentRefs | list | `[]` | Parent Gateway references that this route attaches to |
| route.matches | list | `[{"path":{"type":"PathPrefix","value":"/"}}]` | Path matching rules for the route |
| route.filters | list | `[]` | Request/Response filters applied to the route |
| route.additionalRules | list | `[]` | Additional custom routing rules |
| route.securityPolicy | object | `{"annotations":{},"authorization":{},"basicAuth":{},"cors":{},"enabled":false,"extAuth":{},"jwt":{},"labels":{},"oidc":{}}` | Envoy Gateway SecurityPolicy configuration (gateway.envoyproxy.io/v1alpha1) |
| route.securityPolicy.enabled | bool | `false` | Enable the SecurityPolicy resource |
| route.securityPolicy.labels | object | `{}` | Labels applied to the SecurityPolicy resource |
| route.securityPolicy.annotations | object | `{}` | Annotations applied to the SecurityPolicy resource |
| route.securityPolicy.basicAuth | object | `{}` | Basic authentication configuration (reference to htpasswd secret) |
| route.securityPolicy.cors | object | `{}` | CORS (Cross-Origin Resource Sharing) policy configuration |
| route.securityPolicy.jwt | object | `{}` | JWT token validation configuration |
| route.securityPolicy.oidc | object | `{}` | OIDC authentication provider configuration |
| route.securityPolicy.extAuth | object | `{}` | External authorization service configuration |
| route.securityPolicy.authorization | object | `{}` | Authorization rules for request-level access control |
| route.backendTrafficPolicy | object | `{"annotations":{},"enabled":true,"labels":{},"spec":{}}` | Envoy Gateway BackendTrafficPolicy configuration (gateway.envoyproxy.io/v1alpha1). Rendered with the route by default: Envoy Gateway's default 15 s route timeout spans the whole response, streaming included, and the Agent Platform turn stream and the AI Chat stream need the request timeout off |
| route.backendTrafficPolicy.enabled | bool | `true` | Render the BackendTrafficPolicy resource alongside the route. Set to false only if another policy already targets the route; without one, streamed responses are cut after 15 s |
| route.backendTrafficPolicy.labels | object | `{}` | Labels applied to the BackendTrafficPolicy resource |
| route.backendTrafficPolicy.annotations | object | `{}` | Annotations applied to the BackendTrafficPolicy resource |
| route.backendTrafficPolicy.spec | object | `{}`, rendered as the streaming-safe timeouts above | BackendTrafficPolicy spec passthrough (timeout, retry, circuitBreaker, etc.); targetRefs is injected automatically. Empty, the chart renders `timeout.http` `{requestTimeout: 0s, maxStreamDuration: 0s, connectionIdleTimeout: 1h}`, `timeout.tcp.connectTimeout: 10s`, `tcpKeepalive` `{idleTime: 60s, interval: 30s, probes: 3}` and a `loadBalancer` of type `ConsistentHash` on the cookie `backstage-affinity` (24 h, `Path=/`, `SameSite=Lax`, `Secure`), which keeps each browser on one replica. A spec set here replaces that default wholesale, so carry the timeouts over if the portal streams, and the load balancer if it runs more than one replica |
| ociRegistryCredentials | object | `{}` | Private OCI registry credentials, keyed by registry name. Each entry generates OCI_REGISTRY_<NAME>_USERNAME and OCI_REGISTRY_<NAME>_PASSWORD env vars. Registry hosts are configured in backstage.appConfig. Both values of an entry are base64-encoded: the chart writes them into the Secret's `data` as is |
| pluginKeys | list | `[]` | Plugin signing key pairs, each mounted as files under /app/plugin-keys/<keyId>/ |
| serviceMonitor | object | `{"enabled":false,"interval":"","labels":{}}` | ServiceMonitor for the backend's Prometheus metrics endpoint. Has no effect unless observability.metrics.enabled is also true. |
| serviceMonitor.enabled | bool | `false` | Render the ServiceMonitor. |
| serviceMonitor.interval | string | `""` | Scrape interval, e.g. `60s`. Empty uses the Prometheus Operator default. |
| serviceMonitor.labels | object | `{}` | Extra labels on the ServiceMonitor. The Giant Swarm observability platform routes a scrape to a Mimir tenant by the `observability.giantswarm.io/tenant` label here. |
