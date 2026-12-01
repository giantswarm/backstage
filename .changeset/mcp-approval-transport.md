---
'@giantswarm/backstage-plugin-gs-node': minor
'@giantswarm/backstage-plugin-muster-backend': patch
---

Use MCP tools for inline approval reads and decisions, with isolated person and workload credentials for each interaction. Upgrade Muster to expose `core_approval_get` and `core_approval_decide` before deploying this portal version. If inline approval is unavailable, use Open in Muster.

Bound discovery, initialization, approval operations and session cleanup by one deadline. Validate structured approval answers and distinguish authentication, HTTP, protocol and timeout failures without retrying decisions.
