---
'@giantswarm/backstage-plugin-gs-common': patch
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-muster': patch
---

In fixture mode, every seeded agent, connector, workspace, toolchain and toolchain source carries a `shows` note worded as its page shows its state ("Deploying: the agent's release did not become ready", "Sign in needed", "Not synchronized yet"), and `docs/fixtures-index.md` lists their paths in the base data set. The data set marks the agent whose Flux labels agent-manager cannot confirm and the one with a seeded approval exception (`FixtureAgent.seeded`), and the fixtures subpath of `@giantswarm/backstage-plugin-gs-common` exports `ORGANIZATION_PULL_REQUEST_INSTALLATION`, `OLDER_AGENT_MANAGER_INSTALLATION`, `UNCONFIRMED_AGENT_INSTALLATION`, `WITHOUT_TOOL_APPROVAL` and `AgentSeed`, from which agent-platform's fixtures take their installations.
