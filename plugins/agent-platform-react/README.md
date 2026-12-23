# Agent Platform React

Web library of the agent-platform plugin: the contract other plugins use to open an agent platform session beside their page.

- `agentSessionPanelApiRef`: the session panel's API, which the agent-platform plugin provides.
- `AgentPromptButton`: "Inspect with AI" / "Troubleshoot with AI". In the Agent Platform shell it starts a session in the session panel; on classic pages it is the legacy AI chat button.

How the panel works: "The session panel" in [`docs/agent-platform.md`](../../docs/agent-platform.md).
