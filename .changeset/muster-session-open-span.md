---
'@giantswarm/backstage-plugin-gs-node': patch
---

Opening an MCP session to muster gets a span of its own (`muster.session.open`) and an info log with its duration, so a person's first request after a sign-in shows how much of its time the session open takes.
