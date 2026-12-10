---
'@giantswarm/backstage-plugin-gs-common': minor
'@giantswarm/backstage-plugin-gs-node': major
'@giantswarm/backstage-plugin-muster': major
---

`MUSTER_AUTH_HEADER` and `looksNotConnected` move to `gs-common`, so the frontend and the backend share one definition. `gs-node` no longer exports either, and `muster` no longer exports `looksNotConnected`: import them from `gs-common`. `looksNotConnected` takes an error or its message, as `gs-node`'s did.
