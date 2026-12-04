---
'@giantswarm/backstage-plugin-agent-platform': minor
'@giantswarm/backstage-plugin-gs-common': patch
---

The organization page no longer has an Agents tab: an organization's agents are on Customize › Agents, with the Owner filter, and the tab's old address opens the organization's Members. Moving an agent between an organization and public is now in the agent page's actions menu, as Move to public… on an organization's agent and Move to <organization>… on a public one, offered to the organization's admins only; after the move the page opens at the agent's new address. The New agent form's Owner field offers Organization and Public to an organization's admins, Public listing the organizations whose public namespace they may create agents in; one without a public model yet is shown, not picked, with a link to add one.
