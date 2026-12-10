---
'@giantswarm/backstage-plugin-gs-react': minor
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-cluster-manager': patch
---

`useClusterPageTarget` and `ClusterPageTarget` move from gs to gs-react, with `ClusterPageTargetContext`, which gs provides around the `clusterActions` of `page:gs/clusters`. BREAKING (`@giantswarm/backstage-plugin-gs`): gs no longer exports `useClusterPageTarget` and `ClusterPageTarget`. cluster-manager reads the cluster from gs-react and no longer depends on gs.
