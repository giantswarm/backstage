---
'app': minor
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-gs-common': minor
'@giantswarm/backstage-plugin-gs-react': patch
'@giantswarm/backstage-plugin-ui-react': minor
---

In the Agent Platform shell's Software section, each app of the Apps list opens a page of its own: `/software/apps/<inst>/<kind>/<ns>/<name>` for an App or a HelmRelease, `/software/apps/<inst>/<kind>/<cluster>/<ns>/<name>` for a workload only Mimir reports. Its Overview shows the app's status and conditions, replicas and container diagnostics, version and source with auto-upgrade, CPU and memory against requests, friendly labels, GitOps delivery and technical details, with the environment, cluster, namespace, kind and component beside them; the header has Inspect with AI (Troubleshoot with AI where it fails), which opens the agent side panel, and View manifest. The gs plugin exports `SoftwareAppRoute`, `SoftwareLinksProvider` and the app address types, and the Platform cluster page's GitOps panel is shared as `PlatformGitOpsPanel`. The fixture apps add pod series, a HelmRelease applied by Flux, and one whose OCIRepository is gone (`fixtureAppPath` gives an app's page). ui-react adds `UsageMeter` (used against requested and the limit, a `meter`) and `CopyableErrorAlert` (error text to paste: a part of a page that could not be read, or a failure a resource reports, with Copy error); the app page uses both, and the Platform cluster page's GitOps panel shows its source error the same way. gs-react exports `mimirPollingOptions`.
