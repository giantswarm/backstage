---
'@giantswarm/backstage-plugin-gs-common': patch
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-muster': patch
---

Fixture mode seeds a session "On a ChatGPT subscription" per installation, whose agent runs on the person's own ChatGPT login (a `chatgpt` ModelConfig in its namespace), with muster reporting the login connected. The gateway metrics leave that agent's calls unpriced.
