---
'@giantswarm/backstage-plugin-auth-backend-module-gs': minor
'@giantswarm/backstage-plugin-gs-node': minor
'@giantswarm/backstage-plugin-muster-backend': patch
'@giantswarm/backstage-plugin-gs-backend': patch
'@giantswarm/backstage-plugin-gs': patch
'@giantswarm/backstage-plugin-kubernetes-react': patch
---

The cluster-token route asks the broker once for concurrent requests of one person and installation, answers a failed exchange again for `gs.clusterTokenBroker.failedExchangeTtl` (default 30 seconds, `0s` turns it off) for the same session, and gives the broker 10 seconds, answering a timeout with the new reason `broker_timeout`. A rejected subject token, a muster call refused as unreachable and a failed session refresh are logged at `info`. `gs-node` adds `SharedCallCache`, which muster-backend's usage reads now use.
