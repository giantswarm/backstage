---
'@giantswarm/backstage-plugin-agent-platform': minor
---

The shell's recent sessions and Notification inbox use Agent lists and the organization directory's public-agent summaries for agent names and avatar identities. They no longer list Harnesses, MCP servers or model configurations on every page. `AgentPlatformShellProviders` supplies the query client, organization directory and sessions. `SessionsDataProvider` accepts an `agentIndex` for metadata supplied without an `AgentsDataProvider`.
