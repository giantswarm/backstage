---
'@giantswarm/backstage-plugin-cluster-manager': minor
'@giantswarm/backstage-plugin-gs': minor
---

A cluster `create_cluster` made can be deleted from its page in the Platform section, as on the classic Clusters page, and lands on the clusters list once the deletion is under way. The Delete dialog no longer asks how: a cluster Flux applies from git is removed by a pull request, any other deleted directly, as cluster-manager's `list_clusters` reads it (`commitTarget`), and one line says which. Where neither is possible, the dialog shows cluster-manager's reason and no confirm button. What goes with the cluster reads as one sentence (its GPU node pools, GPU operator and model serving, apps and served models), the objects grouped by kind, each group closed, and the dry run in full under a closed Technical details, with the create review's markers.
