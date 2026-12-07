---
'@giantswarm/backstage-plugin-agent-platform': patch
---

In the agent wizard, another environment drops the tools picked one by one (Read-only) from a public namespace's connector, as it drops the connector picked whole (All); another owner on the same environment keeps both. Choose another owner on a New public agent keeps the public connectors picked, and New public agent on the same environment keeps them while it drops the connectors of the organization left. Editing an agent that has a whole connector with a display name keeps the individual tools closed.
