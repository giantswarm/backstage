# @giantswarm/backstage-plugin-repositories

## 0.1.2

### Patch Changes

- dbd826c: Every link and button that opens a new tab marks it the same way: the launch icon after its text and "(opens in a new tab)" for a screen reader, in place of the "↗" some of them ended in (Review pull request, Edit on GitHub, View on GitHub, the sign-in buttons, All portal settings, the release line, How it works, How alignment works, Workflow runs, the repository phase links). `ui-react`'s `ExternalLink` is now bui's `Link` (always underlined, bui's focus ring) and takes an optional `variant` and `title`; without a `variant` it keeps taking the surrounding font, and off the agent shell it keeps the classic link colour. `ui-react` adds `ExternalButtonLink` (bui's `ButtonLink` with that treatment) and exports `NewTabHint` and `NewTabLabel` (a button label followed by the hint). `ExternalCellText` and `GSReleaseInfo` are built on `ExternalLink`. A skill page's Path links to the SKILL.md on GitHub at the latest commit, and the Instructions file viewer links a file at the commit it was read at, naming no commit when there is none.

  Every text link to outside the portal now opens in a new tab and shows the icon, including the ones that showed nothing before or another external-link icon: docs, GitHub pull requests, commits, releases and issues, Grafana dashboards and endpoints, hostnames, Teleport, PagerDuty, sign-in pages, and the links in rendered markdown (`GSMarkdownContent` renders an `http(s)` link to another origin as an `ExternalLink`). `ui-react` exports `isExternalHref` for telling such a link apart.

- 2f03302: Every address a server provides (a connector sign-in, a device-code page, a
  GitHub or manager connect, a sign-in an agent asks for) opens only after the
  person agrees in one dialog that shows the full address with its domain
  highlighted and warns about a punycode domain, plain http and a user name
  before the domain.

  - ui-react: `externalUrlConsentApiRef` with `ExternalUrlConsentManager`, and
    `ExternalUrlConsentDialogHost`.
  - app: registers the consent API and mounts `ExternalUrlConsentDialogHost` at
    the app root. A desktop notification whose link leads out of the portal
    asks before it opens.
  - muster: `useServerSignIn` no longer opens a tab on the Sign in click; it asks
    to open the sign-in page once muster answers. `ServerSignInState` gains
    `openSignInPage` and loses `isPreparing`; the hook's options gain
    `displayName` and lose `tabWaitMs`. A device code's page is a button, not a
    link.
  - gs: the GitHub auth API asks before it navigates to muster's connect; a
    connect not opened is a `no_grant` error and is not asked again for two
    minutes. Concurrent token requests share one prompt and its answer.
  - plans, roadmap, repositories, platform-capabilities: a missing grant offers
    Connect instead of navigating on first sight.
  - agent-platform: an agent's sign-in, a provider sign-in, a connector
    sign-in link in a message and the toolchain-manager's App install page are
    buttons that ask first.

- f5615a0: Polling stops from hidden tabs and after a permanent error. `ui-react` adds
  `pollingQueryOptions`, `isPermanentReadError` and `causeChain`: a query
  spreads the options and polls only while the tab is visible, reads again as
  it becomes visible where its data is stale, and stops after a 401, a 403 or a
  "not connected" answer until a read succeeds again; a stopped query is not
  read on becoming visible either. `inBackground` keeps a poll going from a
  hidden tab while the caller has a reason, and `refetchOnVisible: false`
  leaves the read on becoming visible to the next tick. `muster` adds
  `musterPollingOptions` and `isPermanentMusterReadError`, which also stop on
  muster's `server_sign_in_required` and a portal session that is gone. The
  retry policies of the gs, flux, repositories and muster clients and of the
  Mimir queries build on the same classifier.

  The model-manager reads of the Serving view (`list_backends`, `list_models`,
  `list_nodes`), the pull jobs, the GPU node pools, workspaces, toolchain
  builds, session reads, the Kubernetes and Mimir polls, muster's status and
  connector reads and the repositories watches follow the rule. The GPU node
  pools read polls from a hidden tab only while a pool is being deployed, and
  the inventory only while a served model is on its way in, so a pool's serve
  intent still loads its model meanwhile. Where muster asks the person to sign
  in to model-manager, the Serving view offers the sign-in, and polling resumes
  once it lands.

- Updated dependencies [313a4fa]
- Updated dependencies [3e38874]
- Updated dependencies [c0113f8]
- Updated dependencies [7b2a341]
- Updated dependencies [6ead71e]
- Updated dependencies [1d76543]
- Updated dependencies [78e874d]
- Updated dependencies [f100bad]
- Updated dependencies [d553603]
- Updated dependencies [77d1c12]
- Updated dependencies [28ffdfe]
- Updated dependencies [2f03302]
- Updated dependencies [c74bb35]
- Updated dependencies [4536f3d]
- Updated dependencies [2cd9d62]
- Updated dependencies [01a63aa]
- Updated dependencies [d0f4197]
- Updated dependencies [7afecae]
- Updated dependencies [5ef5343]
- Updated dependencies [0f3570e]
- Updated dependencies [b06949e]
- Updated dependencies [913c030]
- Updated dependencies [2362ef5]
- Updated dependencies [19d820a]
- Updated dependencies [dbd826c]
- Updated dependencies [21927b0]
- Updated dependencies [2f03302]
- Updated dependencies [168ca66]
- Updated dependencies [c775cfb]
- Updated dependencies [cefb9d4]
- Updated dependencies [b3c8677]
- Updated dependencies [4536f3d]
- Updated dependencies [371fda2]
- Updated dependencies [d97c11d]
- Updated dependencies [afbcd7c]
- Updated dependencies [859651d]
- Updated dependencies [3b65ce4]
- Updated dependencies [959b908]
- Updated dependencies [694e2ae]
- Updated dependencies [21927b0]
- Updated dependencies [d49c447]
- Updated dependencies [3a928db]
- Updated dependencies [358d58d]
- Updated dependencies [c59425b]
- Updated dependencies [f28862b]
- Updated dependencies [bba7299]
- Updated dependencies [e8c5832]
- Updated dependencies [6d4ec97]
- Updated dependencies [1cb96a7]
- Updated dependencies [baa68c7]
- Updated dependencies [3b4a31f]
- Updated dependencies [a673e4c]
- Updated dependencies [7d735e1]
- Updated dependencies [8f89413]
- Updated dependencies [0ab4ecd]
- Updated dependencies [269c67b]
- Updated dependencies [a7ecd9d]
- Updated dependencies [e36a91c]
- Updated dependencies [91515f9]
- Updated dependencies [b0fc821]
- Updated dependencies [7befd90]
- Updated dependencies [5dac044]
- Updated dependencies [1e6e97f]
- Updated dependencies [4921d31]
- Updated dependencies [b623ab3]
- Updated dependencies [21927b0]
- Updated dependencies [06dfa3d]
- Updated dependencies [a05070d]
- Updated dependencies [0da4230]
- Updated dependencies [d29861d]
- Updated dependencies [2b04f75]
- Updated dependencies [4988051]
- Updated dependencies [2dd00c9]
- Updated dependencies [99b5956]
- Updated dependencies [23b1bed]
- Updated dependencies [20e6659]
- Updated dependencies [172b3de]
- Updated dependencies [daa939d]
- Updated dependencies [164b2e4]
- Updated dependencies [416b463]
- Updated dependencies [8949a13]
- Updated dependencies [d29861d]
- Updated dependencies [9d415e8]
- Updated dependencies [c65ee7b]
- Updated dependencies [3627dfd]
- Updated dependencies [7e12f91]
- Updated dependencies [b905271]
- Updated dependencies [719239c]
- Updated dependencies [671372c]
- Updated dependencies [a5971c9]
- Updated dependencies [313a4fa]
- Updated dependencies [129b0af]
- Updated dependencies [b0f7be8]
- Updated dependencies [7bd3a8c]
- Updated dependencies [db30c57]
- Updated dependencies [42adcd6]
- Updated dependencies [c7a9a5d]
- Updated dependencies [8a0680a]
- Updated dependencies [7d5a160]
- Updated dependencies [f5615a0]
- Updated dependencies [f1e56fe]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [2c1d5dd]
- Updated dependencies [c514d90]
- Updated dependencies [35f1cdd]
- Updated dependencies [c837c1f]
- Updated dependencies [249a84a]
- Updated dependencies [f37a3f1]
  - @giantswarm/backstage-plugin-gs-common@0.24.0
  - @giantswarm/backstage-plugin-analytics-react@0.4.0
  - @giantswarm/backstage-plugin-ui-react@0.11.0

## 0.1.1

### Patch Changes

- Updated dependencies [db5c770]
- Updated dependencies [5ded107]
- Updated dependencies [8fd67a7]
- Updated dependencies [8ab4a8f]
- Updated dependencies [a665a44]
- Updated dependencies [a2e34ef]
- Updated dependencies [6bfac24]
- Updated dependencies [0314965]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5bde8bf]
- Updated dependencies [4f2299d]
- Updated dependencies [0f927e4]
- Updated dependencies [c72aab9]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [6dee1f6]
- Updated dependencies [ed68f95]
- Updated dependencies [3745db0]
  - @giantswarm/backstage-plugin-analytics-react@0.3.0
  - @giantswarm/backstage-plugin-ui-react@0.10.0

## 0.1.0

### Minor Changes

- 34d161d: An undeclared repository's row -- on GitHub, in no team file, the _Unassigned_
  scope -- offers **Adopt**, **Deprecate**, **Archive** and **Align now** in
  place of four disabled buttons, and a line says no team file declares it.
  Adopt opens the Create form on what GitHub knows of the repository -- the
  team a choice, the person's own first, the name the repository's, the
  description and visibility as they are, the language it is written in, the
  generic nature with the CircleCI generator off, the opt-in to alignment as
  the checkbox, the reason -- and runs the manager's `adopt_repository` through
  the dry run and the commit like the other row actions: the entry is added to
  the team's file in a pull request the team reviews. Deprecate and Archive on
  an undeclared row make the same call with the lifecycle in the entry: the one
  pull request declares the repository and ends its life; the team and the
  reason are all there is to fill in, the manager adds the opt-in the lifecycle
  needs. The backend routes `POST /repositories/:name/adopt` to
  `adopt_repository`. Needs giantswarm-repo-manager 0.24.0 or later.
- a7a9a6e: _Align now_ is one dialog. A declared repository has nothing to fill in, so
  the manager's dry run starts as the dialog opens -- no Review step -- and
  the dialog says in one sentence what the commit does (aligned now; the
  opt-in pull request opened, whose merge aligns; a check), links the
  intranet's repository set-up page for the rest, and lists the changes the
  last check planned with when it checked. The manager's paragraph-long
  warning, the opt-in plan (entry before and after, pull request, ask) and the
  dispatch preview are no longer repeated in the dialog. An undeclared
  repository asks for the team and _Check now_ dispatches the check directly.
  `ActionDialog` runs its dry run on open when it has no form fields.

  A row action's result stays on screen: the record and the listing are
  re-read when its dialog closes, not the moment the write lands -- the
  re-read listing re-mounted the detail panel and took the dialog with its
  _Pull request opened_ or _Dispatched_ view away.

- bfa597e: _Align now_ on a repository that has not opted in to alignment opts it in
  and aligns it. The dialog renders the manager's three modes: opted in
  (`align: true` in its team-file entry), the set-up workflow is dispatched
  and the button reads _Align now_; declared but not opted in, the dry run
  shows the entry as it will read, the pull request and the ask the team's
  channel receives, the button reads _Opt in and align_, the commit opens that
  pull request as the person and the reconciler aligns the repository when it
  merges -- nothing is dispatched; without an entry, the run checks from the
  team alone and the button reads _Check now_. The opt-in line names the
  repository, not its team. `Alignment.mode` gains `'opt-in'` and
  `Alignment.optIn` carries the manager's plan and, after the commit, the pull
  request and the delivered ask.
- f46a45f: The Repositories page's _Reconcile now_ becomes _Align now_, and its dialog
  says what the run does before the person confirms it.

  - The row action, the dialog title and the confirm label read _Align now_;
    the backend maps `POST /repositories/:name/align` to the manager's
    `align_repository` tool (`RepositoriesApi.alignRepository`; the
    `reconcile` route and `reconcileRepository` are gone).
  - The dialog states plainly that the run changes the repository on GitHub and
    CircleCI to its declared set-up and the company baseline, as the signed-in
    person.
  - The dry run renders the manager's answer: its warning, the opt-in line --
    the owning team has opted in and the changes below are applied, or it has
    not and the run checks and changes nothing -- and the changes the last
    check planned, per step, with when they were checked ("no check yet" and
    "nothing to change" named as such), then the workflow dispatch as before.
    Without the team's opt-in the confirm label reads _Check now_.

- ea1324f: Create repository is a form of choices with its review beside it. The team is
  picked, not typed: the person's own teams first (the form opens on the first),
  then every team the inventory knows. A **Kind** -- Go service, chart-only app,
  Go CLI, Go library, configuration, customer project, other; the shapes the
  org's team files declare -- fills component type, language and flavours, and
  turns _Generate CircleCI config_ on where the kind has a job; the three stay
  editable as choices of the schema's values and re-derive the switch when
  changed by hand. Visibility is a choice (private, the org's default, is left out
  of the entry as the team files do). The name is held to the engine's rule as
  typed -- lowercase; a chart repository's name without the `-app` suffix -- and
  the manager's verdict on it (free on GitHub, taken) shows under the field.

  The review no longer waits for a button: the dry run runs on its own once the
  person pauses and is kept current with every change -- the entry with the
  schema's defaults, the template, the name check, the refusals with their
  one-click fix, the guard notices and the creation as the person would run it.
  **Create** is enabled once the dry run for the form as it stands is accepted.
  The page opens as a Go service for the person's team.

- b6a5641: Create repository says what it does in the order the manager writes as the
  person -- the repository, one scaffold commit on its default branch (the first
  release follows from that push), then the declaration as a pull request under
  the person's name -- and its result names the three in that order, with the
  repository and the scaffold commit linked. The dry run shows the creation as
  the manager plans it (create, scaffold, then the pull request), or the
  manager's refusal of the creation. The wait text after Create no longer says
  the reconciler creates the repository: it sets a repository that exists up.

  The form gains **Generate CircleCI config** (`gen.ci.generate`, on by
  default), written out true or false the way `devctl repo create` writes it.
  A configuration repository -- `language: generic`, no `app` flavour, nothing
  to build -- can now be created from the page: the manager's refusal
  (`gen.ci.generate: no CircleCI job … set it to false`) is rendered with its
  fix as a button that turns the switch off and runs the dry run again. A Go
  service and a chart-only app keep `gen.ci.generate: true`.

- f6f1d50: Create repository asks one question -- _What are you creating?_ -- as a
  compact grid of presets, and shows the declaration as that preset's result:
  one line (`service · go · app · CircleCI config generated`) with **Adjust**
  opening the raw controls for a shape no preset fits; the controls open by
  themselves when the manager refuses one of the fields. Component type is
  labelled as the catalog type it is. Flavours are a nature -- one of app,
  generic, cli, customer, fleet -- and add-ons (cluster-app, only with app;
  k8sapi), each saying what devctl generates for it; cli is held to Go as
  devctl's Makefile generator holds it, and helmchart, which devctl's
  generators refuse, is no longer offered.
- 6ead0ab: The Repositories page gains **Delete**: a red button apart from the other row
  actions of the expanded record. Its dialog says what the reconciler does
  (the repository's CircleCI project unfollowed, the repository deleted on GitHub
  with its code, issues, pull requests, releases and packages; the entry kept in
  the team file as the record; restorable by an organization owner for 90 days),
  asks the person to type the repository's name and takes a reason, then runs
  `set_lifecycle` with `lifecycle: deleted` and the typed name as `confirm` --
  the manager refuses a deletion without it -- through the dry run and the
  commit like Archive: the pull request is opened as the person and a member of
  the owning team other than the author approves. `deleted` joins the lifecycle
  filter; the backend passes `confirm` through.
- bb9134b: The row action _Configure_ is _Edit_, and its dialog is the Create form
  rather than a YAML box: the entry opens as Create repository shows a
  declaration -- description and visibility, the preset it matches with the
  declaration line and _Adjust_ for the raw controls, the opt-in to alignment
  (`align`) and the reason -- with the team and the name fixed (Transfer moves a
  repository; a rename is followed by the reconciler). `update_repository` still
  takes the entry whole: the form's fields are replaced, and every field the
  form does not carry (lifecycle, system, choreReviewers, the knobs under
  `gen.ci`, …) stays as it was and is named on the form. The Create form's
  declaration line names an unset language or flavours instead of leaving a
  gap, and its raw controls open by themselves when the generator's rule is
  broken.
- 3c8bcd0: Create repository follows the new repository to readiness on the page. After
  `create_repository` answers, the page calls the manager's `watch_repository`
  with the pull request it opened (one call blocks 20 s at most, called again
  while the repository is neither ready nor failed) and renders the phases as
  they complete -- created, scaffolded, declared, merged, set up, released --
  with their time since the creation, the manager's reason while a phase waits
  (the release's CircleCI statuses reported and what is awaited, the settle
  window), and a failure with the manager's reason (a red first release names
  the job). The repository is linked and marked ready only when every phase is
  done; until then it is the name with the phase list. The reconciler run's
  findings show once it has reported, and the record's set-up steps beneath.

  The same phase list follows an _Align now_ dispatch through the record: its
  pending run, then the run's report with the verdict and the run linked, or
  the inventory's `reconcile-run-missing` finding when the run never reported.
  The expanded row names a pending reconciler run and the change a run
  followed.

  Backend: `POST /repositories/:name/watch` (`pullRequest`, `timeout`) runs
  `watch_repository` as the person.

- 7a5904a: The write side of the Repositories page. Every action is one tool call of
  giantswarm-repo-manager as the signed-in person and lands as a team-file pull
  request under their name; the page shows what the manager returns and composes
  nothing.

  - **Create repository** (`/repositories/create`, from the page's button):
    the declaration form (team, name, component type, language, flavours,
    description, visibility, reason), _Review_ — the dry run as
    `validate_repository` renders it: the entry with the schema's defaults, the
    implied template and its options, the GitHub name check, the refusals per
    field and the guard notices (`team-review`, `batch-review`,
    `names-unchecked`) — and _Create_ (`create_repository`, `mode: commit`): the
    pull request link, then the new repository's set-up steps live once the
    reconciler has it.
  - **Row actions** on the expanded record: _Configure_ (the whole entry as it
    should read, `update_repository`), _Transfer_ (the receiving team; who gives,
    who takes, who approves), _Deprecate_ and _Archive_ (`set_lifecycle`, with
    what each does and the review asked in the team's channel), _Reconcile now_
    (`reconcile_repository`, a workflow dispatch as the person), _Refresh_ and
    _Keep_ (`decide_repository`). Each dialog reviews the manager's plan — the
    entry before and after, the planned pull request and its author, the ask
    and notice — before the commit, and shows the pull request it opened.
  - A write the manager refuses (`mode: apply`, a taken name, a refused
    declaration) shows the manager's reason verbatim; no override is offered.

- b863d7c: Add the repositories frontend plugin: a `/repositories` page behind a
  _Repositories_ sidebar entry that shows the org's repository inventory from
  giantswarm-repo-manager, read as the signed-in person.

  - Scopes _My team_ (the default; _Unassigned_ for a Planeteer), _Unassigned_
    and _All repositories_, kept in the URL.
  - Tiles counting the listed repositories per set-up state, orphan score band
    and lifecycle.
  - The manager's filters (search, Renovate state, team including no team,
    visibility, fork, lifecycle, inactivity, minimum orphan score, decision,
    finding), each a URL parameter passed to `list_repositories` unchanged.
  - A table sortable by every column; a row expands to the full inventory record
    with its findings and fix text, the links (repository, catalog entity, last
    reconciler run, latest release), the set-up steps laid out as `devctl repo
status` prints them and re-read every 15 s while they converge, and the
    record's age with _Refresh_.
  - A person without a grant for the manager is sent through muster's connect
    once and lands back on the page.
  - The page and API extensions are disabled by default and must be enabled via
    `app.extensions` (`page:repositories`, `api:repositories`), so customer
    portals are unaffected.

- bfe6914: The Repositories page's header links the intranet page on repository set-up
  (_Repository set-up docs_, in a new tab), beside **Create repository**. The
  _Align now_ dialog links the same page from the same constant.
- beda76b: The Repositories page rebuilt for use, from the portal's own building blocks.

  - The summary tiles (set-up state, orphan score, lifecycle) are gone, and so
    is the orphan score everywhere: no column, no filter, no facts. The table
    lists by repository name.
  - No decision tracking: _Keep_ and its dialog are gone; ownership moves or a
    repository is archived right away through _Transfer_, _Deprecate_ and
    _Archive_.
  - Archived repositories are hidden by default (the listing asks for
    `archived=false`); _Show archived_ lists them, and the URL keeps the choice.
    The lifecycle filter offers any / active / deprecated / archived.
  - Every filter works: the Team and Finding options come from the scope's
    whole inventory rather than the rows a filter already narrowed, so no team
    vanishes from the list; the team goes to the manager under every scope
    where it applies and is not offered under _Unassigned_; _Fork_ sends a
    boolean, _Inactive for (days)_ a number; the search waits for the person to
    pause.
  - The page uses what the other pages use: the Clusters page's filter column
    (`FiltersLayout`, `SingleSelect`, `Autocomplete`), the `Table` of
    `@backstage/core-components` with its detail panel and sorting, `StatusLabel`
    for the set-up state and the step verdicts, `InfoCard` and `FactList` for the
    record.
  - The expanded row is redesigned: a header with the repository link, its
    set-up state and the actions; the facts grouped as Ownership, Activity and
    Tooling with empty ones left out; the findings as a readable list with their
    fix; the set-up steps as a compact table whose verdict is a status icon and
    word with the detail text wrapped.
  - `yarn start` in the plugin serves the page over the fixture records for
    development, without a backend.

- d3378b3: Create repository offers a **Team plans** preset: componentType
  `unspecified`, language `generic`, the `generic` nature with the new `plans`
  add-on -- a team plans repository (PRDs, their companion websites and the
  plan-workflow agent skills, from `giantswarm/template-plans`), CircleCI config
  generation off since the shape has no job. The `plans` add-on needs the
  `generic` nature, same as the other add-ons need theirs, and is dropped when
  the nature changes to one it does not go with.
- 92d42d6: The Repositories plugin's declaration form -- Create repository, Edit and
  Adopt -- offers the values giantswarm-repo-manager reports in `get_info`'s
  `schema` instead of lists of its own.

  - The catalog type and language selects, the nature radios, the add-on
    checkboxes and the visibility radios are bound to the reported
    `componentTypes`, `languages`, `flavours` and `visibilities`. The plugin
    keeps only the presentation keyed by value: labels, descriptions, the
    nature and add-on grouping. A reported value without one is offered under
    its own id; a value the manager stops reporting is no longer offered. The
    `fork` flavour is not offered: a new repository is not a fork line, and an
    existing entry that declares it keeps it.
  - A preset whose catalog type, language or flavours the manager does not
    report is not offered.
  - While `get_info` is asked, the form says so; when the manager could not
    read the schema, or predates it, the form shows its reason, and Create
    and the Edit and Adopt dialogs' dry run and pull request stay disabled.
    There is no built-in fallback.
  - The in-memory fixture API reports a `schema`, and its validator judges
    entries against it.

- a8bb5a6: The Repositories table's Set-up column shows one icon per row instead of
  the state as text, the same marks the Installations page's capability
  columns use: a green check where the engine's check found the repository
  set up as declared (in sync), an orange sync-problem where it found it off
  its declared set-up (not in sync), a blue sync where it is declared but not
  reconciled yet (no check has run through it, or an Align now waits for its
  run), an empty circle where no declaration sets it up (not installed), a
  red error where the engine refused the declaration or the check could not
  run (failed), and a question mark where GitHub no longer has it (unknown).
  The state in the manager's words is the icon's tooltip and accessible name,
  the header's tooltip is the legend; sorting by set-up puts the repositories
  wanting a look first. The expanded record keeps the state as text.
- bddd1c9: The row action _Transfer_ asks for the receiving team as a choice instead of
  a typed GitHub slug: the same teams _Create repository_ offers -- the
  person's own first, labelled so, then every team the inventory knows a
  declaration of -- less the giving team, which cannot take what it gives. The
  teams are read the way the Create form reads them (`get_info`, the `mine`
  listing and the whole inventory, shared in one hook and answered from the
  Repositories page's cache); the receiving team's member still approves, and
  the giving team is told.

### Patch Changes

- 9312feb: The agent page's Technical details drop the Resource card's "Copy system
  prompt" button, show the agent's namespace and name as two facts, Namespace
  and Name, and link each skill version to its skill's page. The model and
  connector pages' Technical details split their resources the same way; a
  reference in the agent's own namespace (its ModelConfig, a sub-agent, the
  HelmRelease behind it) is named alone. The Configuration card's "See tools" is
  bui's link.

  Every git SHA the portal shows is 7 characters, a digest 12, with the full
  value as its title and a copy button on touch screens: skill pins and
  versions, agent revisions, workspace heads, Flux revisions and digests,
  branch-build versions, the release footer, scaffold and revert commits, and
  the backend's messages.

  New in `gs-common`: `shortSha`, re-exported by `ui-react`. New in `ui-react`:
  `CommitSha` and `namespacedNameFacts`.

- 9c0ba49: Report meaningful portal actions through Backstage's analytics API: a new
  `analytics-react` library with the typed event list and `useTrackedMutation`.
  Creating an agent (`AgentPlatform.agentCreated`), starting a session
  (`AgentPlatform.sessionStarted`) and registering an MCP server
  (`Muster.mcpServerAdded`) are tracked; every other write opts out explicitly.
- 4114dde: A page whose first read failed no longer says "No items" while the retry
  waits for the tab to come back to the foreground: it shows its loading state
  until the retry answers, then the data or the error. `isAwaitingData` in
  `ui-react` is the shared check (no data yet, fetching or waiting to retry),
  used in place of react-query's `isLoading`, which is false while a retry is
  paused.
- 3199a67: A write's plan and its outcome name the ask's and notice's Slack channel as
  the team's channel file does -- "Approval asked to #team-bumblebee
  (team-bumblebee)", "The ask posted to #team-bumblebee (team-bumblebee)" --
  from the manager's `channelName`, instead of the channel ID the manager
  delivers to. Without a name the ID shows, as before. Needs
  giantswarm-repo-manager 0.32.0 or later for the name.
- 93210e4: Create repository opens on the person's team where the identity carries no
  team groups -- the Dev Portal behind the GitHub App: the caller's teams are now
  read off the manager's `mine` listing (membership as the manager reads it on
  GitHub as the person), the identity's groups staying a second source. Before,
  the Team choice listed every team of the inventory but preselected none and
  marked none as _your team_ on the Dev Portal.
- a47a299: A repository action's dialog can be left while its review (a dry run) is still out; it holds itself open only while the action is being committed.
- 296a1e0: The planned pull request in a dry run -- where and as whom, then the title,
  branch and files -- reads as two lines again. `Text` renders inline, so the
  two ran together ("as teemowfeat(repositories): …") in the Create form's
  creation plan and in the row actions' plan.
- 2b79a0c: The link on a success message after a pull request is opened reads "Review pull
  request ↗" instead of "Open the pull request ↗": the pull request is already
  open. This covers creating a repository and the repository row actions.
- 1ec7387: The Repositories page reads a repository's set-up state from one place for
  the row's icon and the expanded record's header, so the two never disagree:
  the header prints the icon's words (`run pending · not reconciled yet`,
  `refused · the last check failed`, `converged · set up as declared`, …) in
  the colour of the icon's mark, with the detail on hover -- the steps not ok,
  the dispatch a pending run waits on, the schema's problems with a refused
  entry. A declaration the engine refused reads `refused` whatever the
  engine's result says of convergence, beside the Declaration refused alert
  instead of `converged` next to it. The expanded record is re-read every
  15 s while a run is pending, not only while its set-up has not converged.
- Updated dependencies [6c096fb]
- Updated dependencies [5859267]
- Updated dependencies [e62dd24]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2494c9a]
- Updated dependencies [c5b9c46]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [57df63e]
- Updated dependencies [d6bec76]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [c4f3eca]
- Updated dependencies [fedd5d8]
- Updated dependencies [2b79a0c]
- Updated dependencies [d129ee1]
- Updated dependencies [2b94c2a]
- Updated dependencies [9312feb]
- Updated dependencies [a060513]
- Updated dependencies [1e1e0e3]
- Updated dependencies [2b79a0c]
- Updated dependencies [9c0ba49]
- Updated dependencies [281d787]
- Updated dependencies [ef01d42]
- Updated dependencies [9602074]
- Updated dependencies [9e00143]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [f905068]
- Updated dependencies [86eec55]
- Updated dependencies [884bd42]
- Updated dependencies [23bfca0]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2789f3d]
- Updated dependencies [3043a1d]
- Updated dependencies [0a05757]
- Updated dependencies [66ac70b]
- Updated dependencies [5c82125]
- Updated dependencies [4f6d765]
- Updated dependencies [2b79a0c]
- Updated dependencies [4114dde]
- Updated dependencies [731296e]
- Updated dependencies [56d8c05]
- Updated dependencies [ee2786b]
- Updated dependencies [ad90805]
- Updated dependencies [cfb83c6]
- Updated dependencies [94a61cb]
- Updated dependencies [7b63a47]
- Updated dependencies [6b3ac77]
- Updated dependencies [4aa60ba]
- Updated dependencies [b8afa37]
- Updated dependencies [8e3b668]
- Updated dependencies [bbb9406]
- Updated dependencies [9180429]
- Updated dependencies [12aaa8b]
- Updated dependencies [398c4b1]
- Updated dependencies [22b2ad6]
- Updated dependencies [fd7799f]
- Updated dependencies [582faca]
- Updated dependencies [ce9e155]
- Updated dependencies [2b79a0c]
- Updated dependencies [b9aff1b]
- Updated dependencies [fd05081]
- Updated dependencies [b4a3dee]
- Updated dependencies [ebd7572]
- Updated dependencies [eb7ed35]
- Updated dependencies [69e07c8]
- Updated dependencies [eb2bbd1]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [f205e33]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [14e878c]
- Updated dependencies [2b79a0c]
- Updated dependencies [14e878c]
- Updated dependencies [a2443de]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [b44a375]
- Updated dependencies [2b79a0c]
- Updated dependencies [1893681]
- Updated dependencies [f94930d]
- Updated dependencies [2b79a0c]
- Updated dependencies [0bed874]
- Updated dependencies [483c8f4]
- Updated dependencies [e807fa6]
- Updated dependencies [b097034]
- Updated dependencies [2e425c5]
- Updated dependencies [6e0bd9d]
- Updated dependencies [b9433d4]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [322e58c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [0d6360e]
- Updated dependencies [d19ad0c]
- Updated dependencies [b990251]
- Updated dependencies [2b79a0c]
- Updated dependencies [d9673e8]
- Updated dependencies [9e57736]
- Updated dependencies [2b79a0c]
- Updated dependencies [d95e52d]
- Updated dependencies [ff8b3f1]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [a8bb5a6]
- Updated dependencies [1ec7387]
- Updated dependencies [d63665c]
- Updated dependencies [6ce4a71]
- Updated dependencies [2b79a0c]
- Updated dependencies [600a4c3]
- Updated dependencies [6079d5b]
- Updated dependencies [e6ced92]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [ca3ad93]
- Updated dependencies [af67bbf]
- Updated dependencies [b032f65]
- Updated dependencies [0388b0e]
- Updated dependencies [2b79a0c]
  - @giantswarm/backstage-plugin-ui-react@0.9.0
  - @giantswarm/backstage-plugin-analytics-react@0.2.0
