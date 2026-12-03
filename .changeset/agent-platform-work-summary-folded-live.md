---
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-gs-common': patch
---

On the session page, a turn's tool activity stays folded under its summary line while the agent works, too: the line turns and counts the steps as they land ("Used 2 tools · 5 steps"), and opening it shows the steps so far, which keep coming. In fixture mode, the "Turn running" session's turn lands its tool calls one by one.
