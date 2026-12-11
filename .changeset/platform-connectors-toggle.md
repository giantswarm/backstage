---
'@giantswarm/backstage-plugin-muster': minor
'@giantswarm/backstage-plugin-muster-react': minor
'@giantswarm/backstage-plugin-agent-platform': minor
---

The Connectors overview lists a person's connectors first: muster and the platform's own connectors (the `agent-platform` tool group, by its label, never by an editable tag) are left out at first: the menu beside "Add connector" shows or hides them (`?platform=show`, which the retired Internal sub-tab's link sets). While hidden they are out of the filters (their tag and counts) and the tab's count too; their pages and links are unchanged. An agent's Overview says whether it can use the platform's tools (On, Off, Partly on where a more specific entry wins over an opt-out's Block, naming those entries), for a chat-only agent too, and links to the edit wizard's tools step where the page may write the agent.
