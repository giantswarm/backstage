---
'@giantswarm/backstage-plugin-gs-node': minor
'@giantswarm/backstage-plugin-muster-backend': minor
'@giantswarm/backstage-plugin-muster-react': patch
'@giantswarm/backstage-plugin-agent-platform-backend': minor
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-gs-backend': patch
---

`gs.installations.<name>.agentPlatform` says whether an installation runs the Agent Platform and, for one reached through a tunnel, its `gatewayUrl`: muster and the kagent controller are not derived for an installation with `enabled: false`, go through `<gatewayUrl>` where it is set, and an installation with `enabled: true` is a kagent target without an `agentPlatform.kagent.installations` entry.

Manager availability waits for the configured muster inventory before listing servers.
