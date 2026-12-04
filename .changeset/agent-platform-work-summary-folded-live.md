---
'@giantswarm/backstage-plugin-agent-platform': minor
'@giantswarm/backstage-plugin-analytics-react': minor
'@giantswarm/backstage-plugin-gs-common': patch
---

On the session page, a turn's tool activity stays folded under its summary line while the agent works, too: the line turns and counts the steps as they land ("Used 2 tools · 5 steps"), and opening it shows the steps so far, which keep coming. The "Show tool activity" switch is gone from the session's meta line: tool activity always shows, folded, and a choice stored from the switch is ignored. `AgentPlatform.toolActivityChanged` is no longer a portal event. In fixture mode, the "Turn running" session's turn lands its tool calls one by one.
