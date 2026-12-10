---
'@giantswarm/backstage-plugin-agent-platform': minor
'@giantswarm/backstage-plugin-agent-platform-common': minor
'@giantswarm/backstage-plugin-gs-react': minor
---

The Usage screen's Overview and Cost views read model usage from the recorded series of the `agent-platform-usage.recording` rule group (giantswarm/prometheus-rules) wherever they reach back over a query's whole window, instead of the raw agentgateway counters of every gateway pod. How far they reach is read once from the rules' heartbeat; until they cover a window, that window reads the raw counters as before. The home page reads the Cost view's figures ahead in the background, for the default window and the one last chosen, so its first view opens from the cache. `useMimirQuery` and `useMimirRangeQuery` take a `gcTime`.
