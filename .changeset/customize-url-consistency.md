---
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-muster': patch
'app': patch
---

Customize addresses follow one shape. A skill's edit form moves to `/customize/skills/<owner>/<repo>[/<dir>]/edit`, a trailing `edit` like agents, models and connectors; a skill directory literally named `edit` keeps its own page. The connector wizard's steps are `sign-in` and `test` (were `auth` and `verify`), for adding (`/customize/connectors/new/…`) and editing (`…/<connector>/edit/…`) a connector; muster's route refs are renamed to match (`newMcpServerSignIn`, `newMcpServerTest`, `editMcpServerSignIn`, `editMcpServerTest`). The former addresses redirect to the new ones with their query until the end of June 2027, and the old `/agent-platform/…` addresses go straight to the new ones.
