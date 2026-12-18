---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Customize's credentials panel keeps an organization's connector credentials when reloading them fails, for example after a sign-in to a muster server, instead of dropping them from the list. The warning that some connector credentials could not be listed now says that those shown from an earlier load may be out of date.
