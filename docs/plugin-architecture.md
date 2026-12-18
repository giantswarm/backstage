# Plugin architecture

Which package of this repository may import which, where shared code goes, and
how one plugin's UI gets onto another plugin's page.

## Package kinds

The name of a package says what kind of package it is, and its `backstage.role`
in `package.json` says the same to the tooling.

| Name                             | Role                    | Runs in | Holds                                                                 |
| -------------------------------- | ----------------------- | ------- | --------------------------------------------------------------------- |
| no suffix (`gs`)                 | `frontend-plugin`       | browser | pages, routes, extensions, the registration of API implementations    |
| `-react`                         | `web-library`           | browser | hooks, components, API refs and clients that several plugins use      |
| `-common`                        | `common-library`        | both    | types, constants and pure functions, with no React and no Node import |
| `-node`                          | `node-library`          | backend | backend code that several backend packages use                        |
| `-backend`                       | `backend-plugin`        | backend | routers and services                                                  |
| `<plugin>-backend-module-<name>` | `backend-plugin-module` | backend | an extension of the upstream backend plugin it names                  |

A `-react` package is a library, not a plugin: it registers no page and no
route.

`packages/` holds the apps (`app`, `backend`, `backend-headless-service`), where
plugins are put together, and `backend-common` (`@internal/backend-common`), a
`node-library` that only the two backend apps import. No plugin or library
imports a package of `packages/`.

## The import rule

**A plugin never imports another plugin.** A frontend plugin imports `-react`
and `-common` packages, a backend plugin or module imports `-node` and `-common`
packages, and neither imports a package of the other side.

| Package                  | May import                   |
| ------------------------ | ---------------------------- |
| frontend plugin          | `-react`, `-common`          |
| backend plugin or module | `-node`, `-common`           |
| `-react`                 | other `-react`, `-common`    |
| `-node`                  | other `-node`, `-common`     |
| `-common`                | other `-common`              |
| the apps                 | everything of their own side |

The ESLint rule `@backstage/no-mixed-plugin-imports` checks this. It reports a
warning, and `yarn lint` does not show warnings: run `npx eslint <path>` from
the package directory to see it. CI fails on it through the gate described in
"The CI gate" below.

**Disabling the rule for a line is not a fix.** When a plugin needs a symbol
that another plugin holds:

1. Move the symbol down into a library, following "Where shared code goes",
   and import it from there in both plugins. Do this in the same pull request
   when the move is small, in one before it when it is not.
2. When it is a piece of UI that belongs on the other plugin's page, don't
   import it: follow "UI of one plugin on the page of another".
3. When neither fits, stop and ask.

### Fixtures and tests

Fixture and test code follows the same rule, with one way through: it may
import another plugin's `./fixtures` or `./testUtils` entry point (`gs`,
`muster` and `agent-platform` have them), never its main one. The lint rule
reports these imports too, so each carries the disable comment with the reason.
This is the one place that comment is right, and the CI gate below lets these
imports through from fixture and test files only.

A type a fixture needs from another plugin's main entry point belongs in a
library, like any other shared symbol: `FixtureMcpServer`, which agent-platform's
fixture MCP servers implement, is muster-react's.

## Where shared code goes

Code stays in the plugin that uses it until a second package needs it. Then:

| Who needs it                       | It goes to                                        |
| ---------------------------------- | ------------------------------------------------- |
| one plugin                         | that plugin                                       |
| several frontend plugins           | the `-react` library of the domain it belongs to  |
| frontend and backend               | the `-common` library of the domain it belongs to |
| several backend plugins or modules | `gs-node`                                         |
| the backend apps only              | `packages/backend-common`                         |
| any frontend plugin, no domain     | `ui-react`                                        |
| frontend and backend, no domain    | `gs-common`                                       |

The domain decides the library, not the plugin that happened to need the code
first: a number formatter is not agent-platform's because the Usage pages were
the first to format a number. It has no domain, and only the frontend formats
numbers, so it goes to `ui-react`.

The libraries and their domains:

- `ui-react`: components, hooks and utilities that know nothing of Giant Swarm's
  resources.
- `kubernetes-react`: the Kubernetes resource classes, Flux's among them, and
  the hooks that read them.
- `flux-react`: the views, cards and hooks that show Flux resources, and the
  blueprints for extending them.
- `gs-react`: the signed-in person's configuration, the lifetime of their ID
  token and the end of their main session; the installations, the
  installation scope, the inventory of each installation's platform
  components, the muted installations and the cluster access status, with the
  gates and the scope picker built on them; the Mimir query hooks; the Usage
  screen's time window and its URL parameter; the blueprints other plugins
  attach to gs's pages with, and the cluster of a cluster page that an
  attached action reads (`useClusterPageTarget`). gs registers the
  implementations of its API refs and provides that cluster.
- `muster-react`: the muster gateway client: `musterApiRef` and the client, the
  errors a call through muster ends in, the availability of an MCP server, the
  installations muster serves, polling, the sign-in to an MCP server with its
  dialog and alerts, the shared components of tools and connectors
  (`ToolTable`, `ConnectorLogo`, the approval controls), the names, keys,
  owners and addresses of connectors, the fixture MCP servers' types, and the
  plumbing of calls to manager MCP servers through muster
  (`useMusterPluginApi`, the end of the portal session, `GitOpsCommit`). muster
  registers the implementations of its API refs.
- `analytics-react`: the portal's events and the hooks that track them
  (`docs/telemetry.md`).
- `error-reporter-react`: the error reporter's API ref.
- `agent-platform-common`: types and logic of agents, sessions and usage that
  `agent-platform` and `agent-platform-backend` share.
- `agent-platform-react`: the session panel's API ref (`agentSessionPanelApiRef`,
  the contract other plugins open an agent session beside their page through)
  and `AgentPromptButton`, the "Inspect with AI" button that uses it. Kept
  thin: the panel, the conversation and the session hooks stay in
  `agent-platform`, which registers the implementation.
- `gs-common`: everything else frontend and backend share.
- `gs-node`: everything backend plugins and modules share.
- `ai-chat-react`: deprecated with `ai-chat`. Nothing new goes in or imports it,
  except `agent-platform-react`'s `AgentPromptButton`, which is the legacy AI
  chat button on classic pages until the legacy chat is removed.

An API ref and its client type go into the `-react` library with the hooks that
read it. The plugin keeps the `ApiBlueprint` that registers the implementation.

A domain gets a library of its own (`<domain>-react`, `<domain>-common`) when
its shared code would otherwise go into a library of another domain.

## UI of one plugin on the page of another

A plugin's UI gets onto a page it does not own in one of two ways. Neither is
an import between the two plugins.

**An extension input.** The owner of the page declares an input on it, and the
contributing plugin attaches an extension to it by node id. A deployment
without the contributing plugin shows nothing in its place. Plugins and the app
both own such pages:

- `page:gs/installations` in `plugins/gs/src/plugin.tsx` takes `columns`,
  through `InstallationColumnsBlueprint` of `gs-react`: platform-capabilities
  attaches its capability columns there.
- `page:gs/clusters` in `plugins/gs/src/plugin.tsx` takes `listActions` and
  `clusterActions`. A cluster action reads the page's cluster with
  `useClusterPageTarget` of `gs-react`, from a context gs provides.
- `page:app/agent-shell-customize` in
  `packages/app/src/modules/agentShell/customizePageExtension.tsx` takes the
  sub-pages of the Customize screen as `pages`.

The node id and the input name are a contract, and it goes into a library, once:
a blueprint in the owner's `-react` library where there is one
(`FluxListFilterBlueprint` in `flux-react`), a constant in `-common` otherwise
(`FIXTURE_MCP_SERVERS` in `gs-common`). Where it is still a string at both ends,
as for `page:gs/clusters`, each end carries a comment that names the other.

**Assembly in the app.** A page of the Agent Platform shell that belongs to no
single plugin is put together in `packages/app/src/modules/agentShell/`, from
panels, providers and hooks the plugins export. The Customize screen's tabs are
panels of `agent-platform` and `muster` side by side. What one plugin's panel
needs from another plugin, it takes as a prop the shell page passes in: an
element, a callback or a value. Example: `CustomizeConnectorsPanel` of `muster`
takes `ownerOf`, which the shell page reads from `agent-platform`.

A page of the Customize screen does both: its tab is assembled in
`CustomizePage.tsx`, and the pages below the tab are sub-pages attached to the
`pages` input.

The shell page passes what one panel needs from another. State that two plugins
each read by themselves (which installations there are, whether a server is
reachable) goes into a library instead.

## The CI gate

`scripts/check-plugin-imports.mjs` (`yarn lint:plugin-imports`; CI runs it and
its tests in `ci:lint`, `yarn lint` does not) runs
`@backstage/no-mixed-plugin-imports` over every plugin's `src/` with the
disable comments ignored, so it sees each import between plugins, suppressed
or not. It checks the module a `jest.mock()` or `jest.requireActual()` names
the same way.

- Fixture and test files (`*.test.*`, `setupTests`, and files under
  `fixtures/`, `__fixtures__/`, `testUtils/`, `__testUtils__/`, `__tests__/`
  or `testing/`, or named `*FixtureApi` or `*Fixtures`) may import another
  plugin's `./fixtures` or `./testUtils` entry point ("Fixtures and tests"
  above). These imports are not counted. The same import from any other file
  fails.
- `agent-platform` → `cluster-manager` (GPU node pools, model hosting) is the
  one named exception. It may stay at its count in
  `scripts/plugin-imports-baseline.json`, the only entry there. Splitting model
  hosting out of `agent-platform` is worth it only once it has a second
  consumer.
- Any other import between plugins fails, with or without the disable comment.
  Fix it as "The import rule" says.

The baseline only goes down, and it has to match: a count above it fails, and
so does one below it. A pull request that removes imports of `cluster-manager`
lowers the baseline with `yarn lint:plugin-imports --update` and commits it,
so the imports cannot come back later. `--update` never raises a count. Run
`yarn lint:plugin-imports` before you push a change to imports between
plugins.
