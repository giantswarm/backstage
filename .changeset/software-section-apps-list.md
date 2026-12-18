---
'app': minor
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-gs-common': minor
'@giantswarm/backstage-plugin-ui-react': minor
---

The Agent Platform shell has a Software section at `/software`, off unless `gs.features.softwareSection.enabled` is set: a rail item below Platform and a page whose Apps tab lists the workloads the classic Deployments list shows, from the same sources, with search, the classic list's filters as dropdowns, a column picker and sortable headers, 50 apps a page. ui-react's `ShellPage` takes `width="full"` for a data-heavy list (no maximum, the gutters kept), which the Apps list uses, and ui-react exports `Pager` (first, previous, next and last page, the range and the page shown), `usePageParam`, which keeps the page in `?page=`, and the helpers `pageOf`, `clampPage`, `pageCountOf` and `LIST_PAGE_SIZE`. The gs plugin exports `SoftwareAppsPanel`, `SoftwareAppsProvider` and `useSoftwareAppsCount`; its `DeploymentsDataProvider` takes the installations to read as a prop and reports the installations whose Apps or HelmReleases it could not read (`unlistedInstallations`) and those whose OCIRepositories it could not read (`incompleteInstallations`), and the classic Deployments page is unchanged. The fixture data set has apps from each source (`buildApps`), which gs's fixtures serve as App, HelmRelease, HelmRepository and OCIRepository objects and Mimir workload series.
