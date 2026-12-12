---
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-muster-react': minor
'@giantswarm/backstage-plugin-muster': patch
---

The Usage read-ahead from the home page also reads the Connectors section's installation-wide MCP usage and tool latency, so its first view of a long window opens from the cache and Mimir's results cache is warm. `muster-react` exports `useMcpUsagePrefetch` with the section's query keys (`mcpUsageQueryKey`, `mcpToolLatencyQueryKey`) and `MCP_USAGE_STALE_MS`.
