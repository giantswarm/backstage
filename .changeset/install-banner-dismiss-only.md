---
'@giantswarm/backstage-plugin-agent-platform': patch
---

The install banner no longer hides for good after an accepted install. Only its close button stores that. The installed app still never shows the banner, and neither does a browser while the app is installed, since Chrome offers no prompt then. Once the app is uninstalled, the banner comes back.
