---
'@giantswarm/backstage-plugin-agent-platform': minor
'@giantswarm/backstage-plugin-analytics-react': minor
---

An organization's page has an Agents tab. It lists the organization's agents and, for its admins, apart from them and with the Public badge, the agents the organization shares with everyone in its public namespace; the Models tab shows its admins the public namespace's models. An admin creates a public agent with New public agent, also in an empty public namespace once it has a model, adds a public model and replaces its key, and moves an agent to the public namespace and back after a dry run that names the sessions that end and the connectors the agent would not reach for everyone. When an organization's folder in git has no kustomization file, a public pull request is refused with that reason in plain words. The move is reported as `AgentPlatform.agentMoved`.
