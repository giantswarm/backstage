---
'@giantswarm/backstage-plugin-agent-platform': patch
---

The agent lists read agent-manager's public listing every minute on each installation whose agent-manager serves organizations and whose listing has answered once, also while it names no public agent. A public agent made elsewhere whose first install fails now shows within a minute, as Not ready with the release's message, also where the installation's last public agent went while the list was open. Installations that serve no organizations, or run no Muster, are not asked.
