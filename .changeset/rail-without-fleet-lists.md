---
'@giantswarm/backstage-plugin-agent-platform': patch
---

The shell rail's session list mounts only the query client and the sessions provider: shell pages outside the Agent Platform no longer list Agents, Harnesses, RemoteMCPServers and ModelConfigs on every installation or load the organization directory. Without the Agent list the rail names a session's agent by its id.
