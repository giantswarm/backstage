---
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-ui-react': minor
'@giantswarm/backstage-plugin-agent-platform': patch
---

Add the Platform section's Environments: `PlatformEnvironmentsPanel` lists every installation of `gs.installations` with its provider, region, Kubernetes version and whether the Agent Platform is available there, and `PlatformEnvironmentRoute` shows one environment with its base domain, Grafana link and a link to its clusters. `PlatformLinks` gains `environments` and `environment`, the clusters list takes `?environment=<installation>`, and `useManagementClusterVersions` can skip the release (`withRelease: false`). `EntryCard` moves from the agent-platform plugin to ui-react.
