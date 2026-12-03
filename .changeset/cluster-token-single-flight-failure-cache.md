---
'@giantswarm/backstage-plugin-auth-backend-module-gs': patch
'@giantswarm/backstage-plugin-gs': patch
---

The cluster-token route makes one broker exchange for concurrent requests of one person, installation and subject token, gives up on the broker after 15 seconds, and answers a failed exchange from memory for `gs.clusterTokenBroker.failureCacheTtlSeconds` (default 30, `0` turns it off), keyed by person, installation and the subject token's SHA-256, so a new sign-in always exchanges again. A timeout is not cached. Every failed exchange, a rejected subject token included, is logged at warn with its installation and reason; the broker's response body is no longer logged.
