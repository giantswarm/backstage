---
'@giantswarm/backstage-plugin-agent-platform': patch
---

The new-session composer keeps the toolchains a person picked, an explicit none included, when they switch to another agent, instead of resetting to that agent's defaults. On an agent of another installation it starts with the picks that installation lists and names the others under the box, keeping them for the next installation; where the installation's toolchains can't be read or are none, the agent's defaults apply and the line says so. "Use the agent's defaults" in the picker goes back to following each agent's defaults.
