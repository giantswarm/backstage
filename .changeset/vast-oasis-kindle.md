---
'@giantswarm/backstage-plugin-cluster-manager': minor
'@giantswarm/backstage-plugin-muster': minor
'@giantswarm/backstage-plugin-ui-react': minor
'@giantswarm/backstage-plugin-agent-platform-common': minor
---

Add the cluster-manager frontend plugin: the cluster-manager client, its library and hooks, and the Create cluster and Delete actions on the Clusters pages, moved out of agent-platform, which builds its GPU node pools on it. muster now exports the portal-session, shared-identity and not-connected helpers and `useMusterPluginApi`, ui-react `DIALOG_FORM_STYLE`, `DIALOG_FOOTER_WRAP_STYLE` and `useOpenGeneration`, and agent-platform-common the `GitOpsCommit` and `CommitFile` types.
