---
'@giantswarm/backstage-plugin-agent-platform': minor
---

Organization page, Members tab: the members table comes first, without the admins and the Binding column, with the roles as Agent platform editor and Agent platform user (in the role select with what each can do). An Add member button under it opens the add form, with Group and Person and a Cancel. The Admins section moves to the bottom, lists its groups and people in a fact list, shows them to everyone who reads the organization, and lets a person who manages it add and remove admins in place, a removal after a confirmation, instead of in the Change admins dialog. For an organization applied from git, a change waits for its pull request before the next one. Every field that takes a group or a person explains the Dex connector prefix.
