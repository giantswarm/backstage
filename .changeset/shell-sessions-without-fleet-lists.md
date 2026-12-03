---
'@giantswarm/backstage-plugin-agent-platform': minor
---

The sessions list in the shell rail and the shell's Notification inbox read only the person's sessions and each installation's agents, for the agents' names. They no longer list Harnesses, MCP servers or model configurations on every page. New export `AgentPlatformShellProviders`: the query client, the organization directory and the sessions, for the shell around the plugin's pages. `SessionsDataProvider` takes an `agentIndex` to name sessions after instead of the agents of an `AgentsDataProvider` above it.
