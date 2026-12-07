---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Moving an agent between an organization and its public namespace shows, before the person confirms, when the target has no model of the agent's name and the move switches the agent to the target's default model, with the reason in plain words; the success message names the model the agent then runs on. A move whose target has no default model is refused with the agent's model and what to do on the Models tab, and Move agent stays off. This needs agent-manager 4.2.0-rc.28 or later; an older one shows the dialog as before.
