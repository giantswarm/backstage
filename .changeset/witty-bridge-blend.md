---
'@giantswarm/backstage-plugin-cluster-manager': minor
'@giantswarm/backstage-plugin-gs': minor
'app': minor
---

Create clusters in the Platform section: **Create cluster** on `/platform/clusters` opens `/platform/clusters/new`, a wizard of Details and Review built like New agent. It offers the classic dialog's form, with the installation picker labelled Environment, and reviews both modes' dry runs with the manifests folded under Technical details. A Deploy lands on the new cluster's page. `PlatformClustersPanel` takes a `createAction` for the page's header.
