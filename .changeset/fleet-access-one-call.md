---
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-gs-backend': minor
'@giantswarm/backstage-plugin-gs-common': minor
'@giantswarm/backstage-plugin-gs-node': minor
---

The sidebar's cluster access status comes from one backend call per page, `GET /api/gs/installations/access`, instead of a cluster token exchange and a `/version` request from the browser for every broker-covered installation. The call answers at once: an installation the backend has not checked yet is `connecting`, and the sidebar asks again every 2 seconds until none is. The browser still probes the installations the backend cannot read as the person, and probes all of them if the call fails or when `gs.clusterAccess.readOnServer` is false. `SharedCallCache` gains `peek`, which answers from the cache without waiting and starts the load in the background.
