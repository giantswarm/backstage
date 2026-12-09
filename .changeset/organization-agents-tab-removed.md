---
'@giantswarm/backstage-plugin-agent-platform': minor
'@giantswarm/backstage-plugin-gs-common': patch
---

The organization page no longer has an Agents tab: an organization's agents are on Customize › Agents, with the Owner filter, and the tab's old address opens the organization's Members. Moving an agent between an organization and public is now in the agent page's actions menu, as Make public… on an organization's agent and Limit to <organization>… on a public one, offered to the organization's admins only; the dialog says who can use the agent afterwards, and the page then opens at the agent's new address. The New agent form's Owner field offers Organization and Public to an organization's admins, Public listing the organizations whose public namespace they may create agents in; one without a public model yet is shown, not picked, with a link to add one. The agent page's Owner, and the owner of a public connector on its Tools tab and in the New agent form's Tools step, name the organization by its display name.
