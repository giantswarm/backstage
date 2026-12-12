---
'@giantswarm/backstage-plugin-gs-react': minor
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-cluster-manager': patch
---

`useClusterPageTarget` and `ClusterPageTarget` move from gs to gs-react, with `ClusterPageTargetProvider`, which gs's cluster providers render on the classic cluster page and the Platform section's. `useClusterPageTarget` throws outside a cluster page. BREAKING (`@giantswarm/backstage-plugin-gs`): gs no longer exports `useClusterPageTarget` and `ClusterPageTarget`. cluster-manager reads the cluster from gs-react and no longer depends on gs.
