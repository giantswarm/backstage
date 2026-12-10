---
'@giantswarm/backstage-plugin-agent-platform': patch
---

The new-session composer keeps the toolchains a person picked, an explicit none included, when they switch to another agent, instead of resetting to that agent's defaults. On an agent of another installation it keeps the picks that installation lists and names the dropped ones under the box. "Use the agent's defaults" in the picker goes back to following each agent's defaults.
