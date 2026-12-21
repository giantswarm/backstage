---
name: urls
description: Rules for the agent shell's URLs — the URL tree that follows the rail, identity in the path, the create and edit shapes, routed tabs, reserved words, links through route refs, and what moving a URL or adding a page takes (redirect, telemetry, e2e, docs). Use when adding, moving, renaming or linking to a page, tab, wizard step or route in the agent-platform shell, and when reviewing a change that does.
---

# Agent shell URLs

Load this skill before you add, move or rename a page, a tab, a wizard step or
any route of the agent shell, or write a link to one. Reviewers of a change
that adds or moves a route check it against the
[review checklist](#review-checklist) at the end.

Scope today: the agent shell — `plugins/agent-platform`, `plugins/muster`
and the shell's pages in `packages/app/src/modules/agentShell`. The rules are
the decisions of giantswarm/giantswarm#38510 ("Decisions and plan"); each
later decision adds one here. Nothing in this skill is a preference: if a
change needs something the rules do not settle, it needs a decision first.

## The tree

```
/                                                       new session
/sessions[/<inst>/<id>]
/usage[/cost|/your-sessions|/connectors]                bare = Overview
/profile
/customize/agents[/new[/skills|/tools|/review]]
/customize/agents/<inst>/<ns>/<name>[/sessions|/tools|/usage]
/customize/agents/<inst>/<ns>/<name>/edit[/skills|/tools|/review]
/customize/skills[/new]
/customize/skills/<owner>/<repo>[/<dir…>][/instructions|/used-by|/edit]   (+ the -/<host>/… form)
/customize/connectors                                   tool groups are tags (?tags=)
/customize/connectors/new[/sign-in|/test]
/customize/connectors/<inst>/<server>[/resources|/prompts|/usage|/used-by|/instances|/details]
/customize/connectors/<inst>/<server>/tools/<tool>[/run|/usage]
/customize/connectors/<inst>/<server>/edit[/sign-in|/test]
/customize/connectors/<inst>/-/<ns>/<server>[/<tab>|/tools/<tool>[/run|/usage]]   an organization's
/customize/connectors/<inst>/-/<ns>/<server>/edit/test   an organization's tool settings (connector-manager)
/customize/models[/new]
/customize/models/<inst>/<ns>/<name>[/usage|/used-by]
/customize/models/<inst>/<ns>/<name>/edit
/customize/models/hosting[/serve|/import|/pull|/add-backend]        bare = Running models
/customize/models/hosting/capacity[/add-pool]
/customize/models/hosting/cache
/customize/workflows/<inst>/<name>[/run|/usage|/details]
/customize/workspaces[/new]
/customize/workspaces/<inst>/<org>/<name>[/sessions|/details]
/customize/workspaces/<inst>/<org>/<name>/edit
/platform                                               → /platform/clusters
/platform/clusters                                      gs.features.platformSection only
/platform/clusters/new[/review]                         where a cluster-manager offers create_cluster
/platform/clusters/<inst>/<ns>/<name>[/node-pools|/gateways|/rbac|/ssh-access]  bare = Overview; gateways where Mimir is; rbac management clusters only; ssh-access staff only
/software                                               → /software/apps
/software/apps                                          gs.features.softwareSection only
/software/apps/deploy[/cluster|/configuration|/review]?entity=<ref>  deploying a catalog app; where a cluster-manager deploys the entity's chart
/software/apps/<inst>/<app|helmrelease>/<ns>/<name>[/routes]     an App's or a HelmRelease's page; bare = Overview; routes where Mimir is
/software/apps/<inst>/<deployment|statefulset|daemonset>/<cluster>/<ns>/<name>[/routes]  a workload Mimir alone reports; bare = Overview; routes where Mimir is
/software/catalog                                       gs.features.softwareSection only
/software/catalog/<kind>/<ns>/<name>[/deployments|/dependencies|/definition|/graph]  an entity's page; bare = Overview; deployments an entity tagged helmchart's, dependencies a component's, definition an API's, graph a system's
/agent-platform/**  →  one-hop redirects until the end of 2026
```

How it is mounted:

- `/customize` is the app's page (`page:app/agent-shell-customize`,
  `packages/app/src/modules/agentShell/customizePageExtension.tsx`). It routes
  each tab's bare path to its own list screen and everything deeper to the
  router of the plugin that attached the tab: agent-platform's `agents`,
  `skills` and `models`, muster's `connectors` (`mcp-servers` in code) and
  `workflows`, each a `SubPageBlueprint` with
  `attachTo: { id: 'page:app/agent-shell-customize', input: 'pages' }`.
- `/sessions`, `/usage` and `/profile` are agent-platform's own
  `PageBlueprint`s.
- `/platform` is the app's page (`page:app/agent-shell-platform`,
  `packages/app/src/modules/agentShell/platformPageExtension.tsx`), a tab per
  area (`platformTabIds.ts`), the bare path redirecting to the first,
  Clusters. Only where `gs.features.platformSection.enabled` is on: its `if`
  reads the `platform-section` flag `PortalFeatureFlags` reports from that
  key, and `isAgentArea` counts `/platform` in the shell only then
  (`useIsAgentArea`). A cluster's page is
  `/platform/clusters/<inst>/<ns>/<name>` (`platformClusterRouteRef`, a sub
  route of `platformRouteRef`; the page is gs's `PlatformClusterRoute`, which
  links through the `PlatformLinks` the app's page provides). Creating a
  cluster is `/platform/clusters/new[/review]` (`platformNewClusterRouteRef`,
  `platformNewClusterReviewRouteRef`; the page is the cluster-manager
  plugin's `CreateClusterPage`, which takes its links from the app's page). Its Node pools
  tab selects a pool with `?name=<pool>`, as the classic cluster page does:
  a selection within the tab, not a page of its own, so it stays in the query
  (rule 3 is about which resource a page shows). Its SSH access tab is
  Giant Swarm staff's only (`useCurrentUser`'s `isGSUser`): a person known
  not to be staff has no such tab, and its path opens Overview. Its RBAC tab
  is a management cluster's only (`isManagementCluster`): a workload
  cluster has no such tab, and its path opens Overview. Its Gateways tab
  exists only where the installation has Mimir (`useMimirAvailable`, as the
  classic tab): without, there is no such tab and its path opens Overview;
  while that is read, the path stays. It selects a Gateway with
  `?gateway=<namespace>/<name>`, as Node pools selects a pool. Items 1 to 6
  of giantswarm/giantswarm#39295; the planned tree adds
  `/platform/clusters/<inst>/<ns>/<name>/access`,
  `/platform/environments` and `/platform/environments/<inst>`.
- `/software` is the app's page (`page:app/agent-shell-software`,
  `packages/app/src/modules/agentShell/softwarePageExtension.tsx`), a tab per
  area (`softwareTabIds.ts`), the bare path redirecting to the first, Apps
  (`softwareAppsRouteRef`, a sub route of `softwareRouteRef`; the list is
  gs's `SoftwareAppsPanel`). Only where `gs.features.softwareSection.enabled`
  is on: its `if` reads the `software-section` flag `PortalFeatureFlags`
  reports from that key, and `isAgentArea` counts `/software` in the shell
  only then (`useIsAgentArea`). The list's page is a view, kept in the query
  (`?page=<n>`, ui-react's `usePageParam`), as a filter is. Each row opens
  its app's page, kind first: `/software/apps/<inst>/<kind>/…`
  (`softwareAppRouteRef` for an App or a HelmRelease, `<ns>/<name>` of the
  resource; `softwareWorkloadRouteRef` for a workload only Mimir reports,
  `<cluster>/<ns>/<name>`, since a workload is only unique on its cluster;
  both sub routes of `softwareRouteRef`). The page is gs's
  `SoftwareAppRoute`, which reads the kind, routes the rest by it, sends an
  unknown kind to the list, and links through the `SoftwareLinks` the app's
  page provides. Deploying a catalog app is
  `/software/apps/deploy[/cluster|/configuration|/review]`
  (`softwareDeployAppRouteRef` and a ref per step, sub routes of
  `softwareRouteRef`; the page is the cluster-manager plugin's
  `DeployAppPage`, which takes its links from the app's page), the entity
  in the query (`?entity=<ref>`): the wizard is about that entity, and its
  steps keep it. The static `deploy` segment is routed before
  `apps/:installationName/:kind/*`, so it outranks an environment named
  `deploy`. A Deploy lands on the release's app page. Item 4 of
  giantswarm/giantswarm#40048. An app page's tabs are Overview, the bare path, and Routes
  (`routes`, `SOFTWARE_APP_PAGE_TABS`), which exists only where the
  installation has Mimir (`useMimirAvailable`), as the Platform cluster
  page's Gateways tab: without, there is no such tab and its path opens
  Overview; while that is read, the path stays. Items 1 to 3 of
  giantswarm/giantswarm#40048. Its Catalog tab is `/software/catalog`
  (`softwareCatalogRouteRef`; gs's `SoftwareCatalogPanel`), which keeps its
  whole view in the query: `?q=`, a parameter per filter (`?kind=all` for
  every kind, no `kind` for Components), `?sort=` and `?order=desc`, and
  `?page=`. Each row opens its entity's page, kind first and the
  namespace always: `/software/catalog/<kind>/<ns>/<name>`
  (`softwareCatalogEntityRouteRef`, a sub route of `softwareRouteRef`;
  the kind lowercase, as the catalog's references write it). The page is
  gs's `SoftwareCatalogEntityRoute`, which writes an uppercase kind in
  lowercase, sends an address without a namespace or a name to the list
  of its kind, and links through `useSoftwareLinks`' `entity(ref)`, as
  the app page's Component fact does (`CatalogEntityRefLink`). Its
  tabs are the bare path (Overview), `deployments` (an entity tagged
  `helmchart`'s: the Apps list's rows of its charts, each opening its
  app's page), `dependencies` (a component's),
  `definition` (an API's) and `graph` (a system's); a tab the entity does
  not have goes to the bare path. Item 6 of the epic. The planned tree
  adds the app page's other tabs.
- `/agent-platform` (`page:agent-platform`) and `/agents` are the app's
  catch-alls (`legacyPagesModule.tsx`), which call
  `legacyAgentPlatformTarget` (`legacyPaths.ts`).

Every page is enabled by default and gated by `AGENT_SHELL_ON`; the Platform
and Software sections' pages also by their configuration keys, which only
add the page where they are set. Deployments
replace `app.extensions` wholesale, so an opt-in extension silently drops out
there; attach in code, never through config.

## Rules

### 1. The URL tree follows the rail

The only roots are `/`, `/sessions`, `/find` (a phone's Search; `/search`
is the classic portal's), `/usage`, `/profile`, `/customize`,
`/organizations` and, where the deployment turns them on, `/platform`
(giantswarm/giantswarm#39295) and `/software`
(giantswarm/giantswarm#40048); no classic route uses either. A new root needs a
decision, a check that no classic route uses it, and an entry in
`AGENT_AREA_PREFIXES` (`agentArea.ts`), which decides where the shell renders;
a root behind configuration is added in `isAgentArea` under its setting
instead, as `/platform` and `/software` are. The rail lights an item on its own path and every path below
it, so a page under the right root needs no rail configuration.

### 2. A resource's pages sit under its list

`/customize/<section>/<id>/…`: the detail page, its tabs, its edit and its
sub-pages hang under the list they are found in, so the breadcrumb, the
rail's current item and the address agree.

### 3. Identity lives in the path, never the query

The shapes:

| Resource | Path |
|---|---|
| agents, models | `<inst>/<ns>/<name>` |
| connectors, tools, workflows (muster resources) | `<inst>/<name>` |
| an organization's connector (outside muster's namespace) | `<inst>/-/<ns>/<name>` |
| clusters (Platform) | `<inst>/<ns>/<name>` |
| apps (Software): an App or a HelmRelease | `<inst>/<kind>/<ns>/<name>` |
| apps (Software): a workload alone | `<inst>/<kind>/<cluster>/<ns>/<name>` |
| sessions | `<inst>/<id>` |
| skills | the `<owner>/<repo>[/<dir…>]` splat, or `-/<host>/<repo path>[/-/<dir…>]` |

`?installation=` only sets a section's scope — a list, Usage, Model hosting —
never which resource a page shows. A page reads its installation from its
route params; muster's routers pin their providers to it
(`MusterSubPage installation=…`), so the page shows that installation's
resource whatever the scope, and says so when it cannot read it — never a
same-named resource from another installation.

### 4. Create is `<section>/new[/<step>]`; edit is `<id>/edit[/<step>]`

Agents, models, connectors and skills edit at a trailing `edit`. A skill's
address is a splat whose directory could be named `edit`, so `…/edit` is read
as the skills' tabs are (`skillEditSplat`, `resolveSkillDetailPath` in
`lib/skills.ts`): the whole splat as a skill first, and only then its last
segment as the edit — a skill directory named `edit` keeps its page, at the
price of its parent's edit. The former `/customize/skills/edit/<…>` and the
connector wizard's former steps (`auth`, `verify`) redirect to the new
addresses until the end of June 2027. No create or edit through a query
parameter (the old `new?edit=<name>`).

### 5. Every tab is a routed segment; the default tab is the bare path

Tabs, sub-tabs and wizard steps are path segments, with the default as the
parent's own path (`/usage` is Overview, `/customize/models/hosting` is
Running models, a connector's bare path is Tools). An unknown or unavailable
tab redirects to the nearest valid parent: an unknown wizard step to the
wizard's first, an unknown tab to the page, an address that names nothing
(`/customize/agents/<inst>`) to the list. Every router in the tree ends in a
catch-all that does this.

### 6. Reserved words

`new` (under agents, connectors, models and clusters), `edit`, `hosting` (under
models), and the Connectors tab's retired sub-tab names (`infrastructure`,
`internal`, `families`), which redirect to the list with `?tags=` until the
end of 2026. Under `/software/apps/<inst>/`, the kinds (`app`,
`helmrelease`, `deployment`, `statefulset`, `daemonset`) are the segment
that says how the rest is read: a new kind is added to gs's
`softwareAppAddress.ts`, never guessed from the depth. A new static segment is checked against them and
against the dynamic segment it sits beside: at the same depth a static
segment outranks an installation name, so it makes that name unusable.
The retired sub-tabs stay apart from connector pages by depth (one segment
against two).

### 7. Links through route refs, never string literals

- A link resolves through a route ref, an external route ref the app binds
  in `packages/app/src/App.tsx`, or a helper built on one. Helpers:
  `useCustomizePaths`, `useSkillPaths`, `useNewSessionHref`
  (agent-platform); `useServerPageLinks`, `useWorkflowPageLinks`,
  `useConnectorListPaths`, `useConnectorWizardLinks` (muster);
  `usePlatformLinks` (gs, from the app's Platform page); `useSoftwareLinks`
  (gs, from the app's Software page), whose `app(address)` builds an app's
  page from the `SoftwareAppAddress` that `appAddressOf(row)` reads off a
  list row, `entity(ref)` a catalog entity's page from its reference, and
  `catalog` the Catalog list (gs's `catalogListHref` adds a view to it).
- Every route ref is exported in its plugin's `routes`, so the app and the
  other plugin can bind and link to it.
- Splat paths (skills) are built through one helper (`useSkillPaths` on
  `skillDetailPath`), never by concatenation at the call site.
- A connector page's address is built and read through one helper,
  muster's `lib/connectorAddress.ts` (a page key, `<name>` or
  `-/<ns>/<name>` with `-` its `ORGANIZATION_CONNECTOR_SEGMENT`, and
  `connectorPageHref` / `connectorToolPageHref`): `useServerPageLinks` in
  muster, `useConnectorPageLinks` in agent-platform, both
  `(server, installation)`. Routes, the router, telemetry's
  `CONNECTOR_ADDRESSES` and the layout-check spec take the segment from it. An organization's connector
  never links by its name alone, which two organizations may share; its old
  address, `<inst>/<name>`, redirects to its own where the name is unique and
  lists the connectors of that name where it is not, deciding only once
  muster's keys are read (`useConnectorAddress`).
- The ESLint rule `giantswarm/no-restricted-syntax` fails CI on a literal
  that starts with a shell root in `plugins/*/src` and
  `packages/app/src/modules`. A route definition, `AGENT_AREA_PREFIXES` and
  the redirect mapping carry a disable comment with the reason; nothing else
  does.

### 8. Moving or renaming a URL

- A one-hop redirect through the central mapping (`legacyAgentPlatformTarget`
  in `packages/app/src/modules/agentShell/legacyPaths.ts`, with a row in its
  table-driven test) with a removal date. Never a redirect that lands on
  another redirect.
- The same telemetry page and view names: the new path's case in
  `getTelemetryPageViewPayload` (`packages/app/src/utils/telemetry.ts`)
  reports what the old one did, and the old path reports as a redirect.
- Updated `e2e/agentlab` specs and `docs/`.

### 9. A new page needs

- an exported route ref;
- a telemetry case, and an entry in `knownTopLevelPaths`
  (`packages/app/src/utils/telemetry.test.ts`);
- the area prefix, if it is a new root (rule 1);
- a check in a browser and a run of the [`layout-check`](../layout-check/SKILL.md)
  skill on it.

## Review checklist

A reviewer of a change that adds or moves a route checks:

1. The path sits in the tree above: under its rail root, under its list,
   identity in the path, the create/edit shapes, the default tab bare.
2. Its router ends in a catch-all to the nearest valid parent.
3. No new segment collides with a reserved word or a dynamic sibling.
4. Every link goes through a route ref or a helper; no shell path literal
   outside a route definition.
5. The route ref is exported.
6. A moved address redirects in one hop through the mapping, with a test
   row, and keeps its telemetry names.
7. A new page has its telemetry case and `knownTopLevelPaths` entry, and the
   layout check ran on it; `e2e/agentlab` and `docs/` follow a move.
