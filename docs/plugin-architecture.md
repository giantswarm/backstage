# Plugin architecture

Which package of this repository may import which, where shared code goes, and
how one plugin's UI gets onto another plugin's page.

## Package kinds

The suffix of a package name says what kind of package it is, and its
`backstage.role` in `package.json` says the same to the tooling.

| Suffix            | Role                    | Runs in | Holds                                                                 |
| ----------------- | ----------------------- | ------- | --------------------------------------------------------------------- |
| none (`gs`)       | `frontend-plugin`       | browser | pages, routes, extensions, the registration of API implementations    |
| `-react`          | `web-library`           | browser | hooks, components, API refs and clients that several plugins use      |
| `-common`         | `common-library`        | both    | types, constants and pure functions, with no React and no Node import |
| `-node`           | `node-library`          | backend | backend code that several backend packages use                        |
| `-backend`        | `backend-plugin`        | backend | routers and services                                                  |
| `-backend-module` | `backend-plugin-module` | backend | an extension of an upstream backend plugin                            |

A `-react` package is a library, not a plugin: it registers no page and no
route.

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

The apps are `packages/app`, `packages/backend` and
`packages/backend-headless-service`. They are where plugins are put together,
and no plugin or library imports them.

The ESLint rule `@backstage/no-mixed-plugin-imports` checks this. It reports a
warning, and `yarn lint` does not show warnings: run `npx eslint <path>` from
the package directory to see it.

**Disabling the rule for a line is not a fix.** When a plugin needs a symbol
that another plugin holds:

1. Move the symbol down into a library, following "Where shared code goes",
   and import it from there in both plugins. Do this in the same pull request
   when the move is small, in one before it when it is not.
2. When it is a piece of UI that belongs on the other plugin's page, don't
   import it: follow "UI of one plugin on the page of another".
3. When neither fits, stop and ask.

## Where shared code goes

Code stays in the plugin that uses it until a second package needs it. Then:

| Who needs it                          | It goes to                                                |
| ------------------------------------- | --------------------------------------------------------- |
| one plugin                            | that plugin                                               |
| several frontend plugins              | the `-react` library of the domain it belongs to          |
| frontend and backend                  | the `-common` library of the domain it belongs to         |
| several backend packages              | `gs-node`                                                 |
| any plugin, with no domain of its own | `ui-react` (components, hooks) or `gs-common` (pure code) |

The domain decides the library, not the plugin that happened to need the code
first: a number formatter is not agent-platform's because the Usage pages were
the first to format a number. The libraries and their domains:

- `ui-react`: components, hooks and utilities that know nothing of Giant Swarm's
  resources.
- `kubernetes-react`: Kubernetes resource classes, the hooks that read them.
- `flux-react`: Flux resources and their cards.
- `gs-react`: the signed-in person's configuration.
- `agent-platform-common`: types and logic of agents, sessions and usage that
  `agent-platform` and `agent-platform-backend` share.
- `gs-common`: everything else frontend and backend share.

An API ref and its client type go into the `-react` library with the hooks that
read it. The plugin keeps the `ApiBlueprint` that registers the implementation.

A domain gets a library of its own (`<domain>-react`, `<domain>-common`) when
its shared code would otherwise go into a library of another domain.

## UI of one plugin on the page of another

There are two cases, by who owns the page.

**A plugin owns the page.** The owner declares an extension input on the page,
and the contributing plugin attaches an extension to it by node id. Neither
imports the other, and a deployment without the contributing plugin shows
nothing in its place. Example: `page:gs/clusters` in `plugins/gs/src/plugin.tsx`
takes `listActions` and `clusterActions`. The node id and the input names are a
contract by string, so both ends carry a comment that names the other.

**No plugin owns the page.** The pages of the Agent Platform shell that show
several plugins' panels (Customize, Platform) are put together in
`packages/app/src/modules/agentShell/`, from panels, providers and hooks the
plugins export. A plugin exports the panel and takes what another plugin
contributes to it as a prop (an element or a render function), which the shell
page passes in.

In both cases what crosses the boundary is a React element. Data that two
plugins read goes into a library instead.

## Imports that break the rule today

These imports between frontend plugins exist and are being removed
(giantswarm/giantswarm#39874). Don't add to them, and don't take them as a
pattern.

| Plugin           | Imports                 |
| ---------------- | ----------------------- |
| `agent-platform` | `gs`, `muster`          |
| `muster`         | `gs`                    |
| `bot-prs`        | `gs`, `muster`          |
| `review-queue`   | `gs`, `muster`          |
| `gs`             | `platform-capabilities` |
