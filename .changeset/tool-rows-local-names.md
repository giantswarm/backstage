---
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-muster-react': patch
---

The rows of a connector's tools name each tool within its connector, without the `x_<server>_` prefix muster gives it: `dns_domain_ready` rather than `x_tcp-tools_dns_domain_ready`. This applies on an agent's Tools step (new and edit), in its resolved list and How it asks, on the agent's Tools tab and on the review step. The full name is in a tooltip on hover and on keyboard focus, and the search still finds a tool by it. Two tools of one connector that would read the same keep their full names. `ToolTable` takes a `nameTooltip` for a row whose name is shortened.
