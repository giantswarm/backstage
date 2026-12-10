---
'@giantswarm/backstage-plugin-cluster-manager': minor
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-ui-react': minor
---

A cluster `create_cluster` made can be deleted from its page in the Platform section, through Delete cluster… at the end of the page's ⋮ menu, set apart from its other items (disabled there with the reason where it cannot be). `MoreActionsMenu` items take `separatorBefore`. The Delete dialog no longer asks how: a cluster Flux applies from git is removed by a pull request, any other deleted directly, as cluster-manager's `list_clusters` reads it (`commitTarget`), and one line says which; where cluster-manager cannot read where the cluster comes from, it deletes directly and shows why. cluster-manager's notes show in the dialog's body. What goes reads as one sentence, then a list per kind, split into what is deleted directly and what goes with the uninstall, and the dry run in full under a closed Technical details. After a direct delete the dialog stays through the uninstall and Finish removal, also once the page no longer finds the cluster, with cluster-manager's notes on what it leaves, and the page goes to the clusters list once the removal is complete or the dialog is closed. After a pull request, the dialog says what happens after the merge, with cluster-manager's steps under Technical details.
