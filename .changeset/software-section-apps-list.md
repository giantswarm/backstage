---
'app': minor
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-gs-common': minor
---

The Agent Platform shell has a Software section at `/software`, off unless `gs.features.softwareSection.enabled` is set: a rail item below Platform and a page whose Apps tab lists the workloads the classic Deployments list shows, from the same sources, with search, the classic list's filters as dropdowns, a column picker and sortable headers. The gs plugin exports `SoftwareAppsPanel`, `SoftwareAppsProvider` and `useSoftwareAppsCount`; its `DeploymentsDataProvider` takes the installations to read as a prop and reports the installations it could not read (`unlistedInstallations`), and the classic Deployments page is unchanged. The fixture data set has apps from each source (`buildApps`), which gs's fixtures serve as App, HelmRelease, HelmRepository and OCIRepository objects and Mimir workload series.
