---
'@giantswarm/backstage-plugin-gs-node': minor
'@giantswarm/backstage-plugin-muster-backend': minor
---

The muster proxy no longer derives an installation for every `gs.installations` entry with a base domain: it targets the `muster.installations` entries only, each with its `url`, and an entry is reached with the person's token when it names an `authProvider`.
