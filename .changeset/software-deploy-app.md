---
'@giantswarm/backstage-plugin-cluster-manager': minor
'@giantswarm/backstage-plugin-muster-react': minor
'@giantswarm/backstage-plugin-ui-react': minor
'@giantswarm/backstage-plugin-gs': patch
'@giantswarm/backstage-plugin-analytics-react': patch
---

Deploy an app from the Software section: an entity tagged `helmchart-deployable` has Deploy on its page wherever an environment's cluster-manager deploys one of its charts, asks the person to sign in first, or could not be read, and the wizard at `/software/apps/deploy` takes the version and how it follows newer ones, the workload cluster, name, namespace and registry credentials, and the values as YAML, sent as written. Its review shows cluster-manager's dry run in both modes, and Commit or Deploy asks for muster's approval on the page itself. muster-react adds `approvalPage` to a tool call's options, `useToolCallApproval` and `ToolCallApproval` for that (requests that arrive together are decided one after the other, and a call whose approval the person declined or left undecided ends in `MusterInputNotAcceptedError`); `WizardFrame` takes `isLocked`, which turns Close and Cancel off while a flow's work runs; the gs entity page takes header actions of the app's (`renderActions`); and the portal reports `Software.appDeployed`.
