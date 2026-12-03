---
'@giantswarm/backstage-plugin-agent-platform': minor
---

The Tools step of the agent wizard offers the MCP servers every organization shares in its public namespace, each with its organization and the Public badge, which says that the organization shares the connector with everyone and that it may use the organization's credentials; such a server is not marked as the organization's own. A toolset names it as `server:<public namespace>/<name>`, a change of the agent's owner keeps it, and the agent page's Toolset names its organization with the badge. Where a person may not list MCP servers across the installation, the portal lists them in each public namespace, and leaves out a namespace it cannot read.
