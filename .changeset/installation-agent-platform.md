---
'@giantswarm/backstage-plugin-gs-node': minor
'@giantswarm/backstage-plugin-muster-backend': minor
'@giantswarm/backstage-plugin-muster-react': patch
'@giantswarm/backstage-plugin-muster': patch
'@giantswarm/backstage-plugin-agent-platform-backend': minor
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-gs-backend': patch
---

`gs.installations.<name>.agentPlatform` configures muster and kagent routing per installation. The existing kagent allowlist and explicit endpoint overrides retain precedence. A tunnel changes the backend connection address while the browser keeps the public muster address.

Manager availability waits for the configured muster inventory before listing servers.
