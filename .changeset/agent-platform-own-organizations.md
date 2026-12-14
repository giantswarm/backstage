---
'@giantswarm/backstage-plugin-agent-platform': minor
---

Organizations hides the organizations agent-manager says the person is not a member of (`list_organizations` `member: false`), reached through wider rights, behind a "Show all" switch. Access is unchanged. Where agent-manager does not say, or the person is a member of none, the whole list shows as before. The plugin reads `list_organizations` permissions by their new names, `updateOrganization` and `listAgents`, and still accepts `manage` and `member` from an older agent-manager. The notice before a first session on another organization's public agent also shows to a person who reaches that organization only through wider rights (`member: false`).
