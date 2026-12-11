---
'@giantswarm/backstage-plugin-muster': minor
'@giantswarm/backstage-plugin-muster-react': minor
'@giantswarm/backstage-plugin-agent-platform': minor
---

The Connectors overview lists a person's connectors first: muster and the platform's own connectors (the `agent-platform` tool group, by its label, never by an editable tag) are left out at first: the menu beside "Add connector" shows or hides them (`?platform=show`, which the retired Internal sub-tab's link sets). While hidden they are out of the filters (their tag and counts) and the tab's count too; their pages and links are unchanged. An agent's Overview says whether it can use the platform's tools (On, Off, Partly on where a more specific entry with its own setting wins over a Block, naming those entries), from its settings and default as muster resolves them (tool over server over preset, naming the entries that keep or block a platform server), for a chat-only agent too, once its settings are read, and links to the edit wizard's tools step where the page may write the agent. On an agent chart 4.x agent the wizard keeps an opt-out: removing the platform's preset saves it with a Block, as the chart would add it back, and the approval preview resolves a list as the chart renders it, with the preset.
