---
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-gs-common': patch
---

Egress on a coding Harness (Claude Code, Codex, a custom image) is no longer presented as the agent's own to edit. The agent page's Configuration card shows it as Network access, set by the platform for its runtime, instead of Extra egress; the edit review no longer lists the platform's origins as Extra egress; Blocked outgoing connections no longer says to allow a destination in the agent's network access, and points to each destination's page, whose remedy for an agent on a coding Harness now also links Start a session with that agent. Fixture mode runs one agent on a Claude Code Harness, with refused connections beside an agent on the platform Harness.
