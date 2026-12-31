# Fixture modes

A fixture mode swaps a plugin's frontend API for an in-memory implementation,
so its pages render made-up data without their backends: for local
development, design reviews and layout checks. Fixture code never ships in a
production build.

| Flag                           | Plugin                                                                                                                                                | Fixture implementation                                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `plans.fixtures: true`         | plans (Hive, the plan list)                                                                                                                           | `plugins/plans/src/apis/PlansFixtureApi.ts`, `plugins/plans/src/lib/hiveFixtures.ts`, `plugins/plans/src/lib/scenarioFixtures.ts` |
| `roadmap.fixtures: true`       | roadmap (Hive's Roadmap tab)                                                                                                                          | `plugins/roadmap/src/apis/RoadmapFixtureApi.ts`                                                                                   |
| `muster.fixtures: true`        | muster (`MusterApi`), and every tool call through it                                                                                                  | `plugins/muster/src/apis/fixtures/`, plus the fixture MCP servers of other plugins                                                |
| `agentPlatform.fixtures: true` | agent-platform (`KagentApi`, `ModelManagerApi`)                                                                                                       | `plugins/agent-platform/src/apis/fixtures/`                                                                                       |
| `gs.fixtures: true`            | the Kubernetes API of the installations (`kubernetesApiRef`), their cluster access, Mimir (`mimirApiRef`), and the software catalog (`catalogApiRef`) | `packages/app/src/modules/kubernetes/fixtures/`, `plugins/gs/src/apis/mimir/fixtures/`                                            |

Set the flags in `app-config.local.yaml` and run `yarn start`. In a production
build (`NODE_ENV=production`, what `backstage-cli package build` and the image
use) the flags have no effect.

## Fixture mode

`yarn fixtures start` runs the portal with the Agent Platform's fixture flags
(`gs`, `muster`, `agentPlatform`) on and the guest signed in, without a
cluster or a person (`app-config.fixtures.yaml` on top of `app-config.yaml`;
no `.env` and no `app-config.local.yaml`). The Organizations pages' browser
flag (`agent-platform-organizations`) starts on in a browser that never had
fixture mode set it, and stays where the person's toggle puts it after that.
It is made for agents checking pages, several at a time, each in its own
checkout:

```bash
yarn fixtures start     # prints the portal's URL once it answers
yarn fixtures status    # the running server's state, as JSON
yarn fixtures stop
yarn fixtures index     # writes docs/fixtures-index.md; needs no server
```

To find the page that shows a state (an approval pending, a running turn, a
long user message), look it up in [`fixtures-index.md`](fixtures-index.md),
the index of seeded states: see "The index of seeded states".

- The ports come from the operating system, never 3000 or 7007;
  `FIXTURES_APP_PORT` and `FIXTURES_BACKEND_PORT` choose them instead. Both
  servers bind `127.0.0.1`.
- The state is in `.fixtures-server.json` at the checkout's root (the URLs, the
  ports, the process ids, a token), the generated port config, the log and a
  lock in `.fixtures-server/`. Both are gitignored.
- `start` in a checkout whose server runs reuses it and prints its URL; `start`
  and `stop` take the lock, so concurrent starts spawn one server. A process
  counts as the checkout's server only while its command line carries the
  state's token, so `stop` never signals a process that took over a stale
  process id.
- The server stops on its own once no `start` or `yarn fixtures touch` has
  asked for it for `FIXTURES_IDLE_MINUTES` (default 60), and at once when
  `.fixtures-server.json` no longer names it. The layout check touches the
  server it reads from `.fixtures-server.json` while it runs, so a long run
  keeps it. A start that fails stops what it started. Stop the server when
  you are done: a frontend and a backend per checkout are heavy.
- `--enable <extension>` adds an extension to `app-config.yaml`'s
  `app.extensions`, which the server copies as it starts (Backstage replaces a
  list rather than merging it), for example to turn on Hive:
  `yarn fixtures start --enable page:plans --enable api:plans`.
- `--config <file>` adds a config on top. A relative path is read from the
  directory you run the command in; from a workspace directory, run
  `yarn run -T fixtures …`.

### Scenarios

The `fixtures` query parameter switches the data set of the Agent Platform's
fixture APIs (muster, kagent, agent-manager's credentials, model-manager), of
the fixture Kubernetes API, of the fixture Mimir and of the Plans and Roadmap
fixtures (Hive, see "Plans" and "Roadmap") without restarting the server: load
any page with `?fixtures=<scenario>`.

| Scenario              | What those fixture APIs serve                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base`                | The base data set (see "The data set"). The default.                                                                                                                                                                                                                                                                                                                                                                        |
| `empty`               | The three installations, with nothing in them: no organizations, agents, sessions, connectors, workflows, workspaces, toolchains, skill repositories, model backends or clusters (not even a management cluster).                                                                                                                                                                                                           |
| `many`                | Hundreds of items in each list a page shows: per installation about 250 agents, 200 connectors, 120 workflows and their executions, 300 sessions, 100 hosted models, 100 clusters, and dozens of pools, workspaces and toolchains.                                                                                                                                                                                          |
| `long-names`          | Every name as long as a Kubernetes name may be (63 characters), display names as long in whole words. Except: GPU clusters 40, so their pools' names, which start with them, stay apart; the mounted cache claim, `hf-cache` as the serving slice names it; executions, named by their id; model backends, which model-manager names by their kind and the pages read as it; and the installations, which the config names. |
| `loading`             | No call ever answers.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `error`               | Every call fails (below).                                                                                                                                                                                                                                                                                                                                                                                                   |
| `kubernetes-error`    | The base data set, but every read of objects from the installations' Kubernetes APIs fails with a 500, as in `error`; discovery, the catalog, Mimir and the other fixture APIs answer. The Software section's apps and an entity's Deployments tab say the environments could not be read.                                                                                                                                  |
| `kubernetes-partial`  | The same as `kubernetes-error`, but only `tarragon`'s reads fail: the Software section lists the apps of `meadow` and `fennel` and names `tarragon` in a warning.                                                                                                                                                                                                                                                           |
| `mixed-fleet`         | The base data set, but the installations do not all run the same: `fennel` runs no muster, and `tarragon`'s API groups cannot be read (below).                                                                                                                                                                                                                                                                              |
| `no-org-create`       | The base data set, but the person may create no organization, as one without the agent-platform:organizations-admin role: the fixture Kubernetes API answers no to `create` on Organizations, and agent-manager's `create_organization` refuses.                                                                                                                                                                            |
| `send-not-accepted`   | The base data set, but kagent does not take a message or an answer until its fourth try (`KAGENT_SEND_NOT_ACCEPTED`, the backend's 503), as while a session's runtime is resumed: the page sends it again meanwhile.                                                                                                                                                                                                        |
| `send-never-accepted` | The same, but kagent never takes a message or an answer: the page gives up after its retries and offers to send it again.                                                                                                                                                                                                                                                                                                   |
| `sign-in-needed`      | The base data set, but the person has not signed in to cluster-manager on `meadow`: its tools fail with muster's `server_sign_in_required` until they sign in to it (the Deploy flow's sign-in on its Version step, for one).                                                                                                                                                                                               |

The app reads the scenario as it starts, before any redirect can drop the
parameter, and keeps it for the page load (`fixtureScenarioOfPage` in
`@giantswarm/backstage-plugin-gs-common`); the tab keeps it too
(sessionStorage), so a reload after the app's own navigation, which drops the
parameter, serves it again. `?fixtures=base` goes back. A name fixture mode does
not know serves `base`, for the tab too, with a console error. The data sets
are `fixtureDataSet()` in `@giantswarm/backstage-plugin-gs-common/fixtures`
(`plugins/gs-common/src/fixtures/scenarios.ts`), which the fixture APIs and
tool handlers read instead of `baseDataSet()`; each fixture API's factory wraps
it with `withFixtureScenario` for `loading` and `error`. A module that keeps a
state built from the data set registers how to drop it with
`onFixtureScenarioReset`, so a test that switches the scenario with
`setFixtureScenarioForTests` gets one built from the new data set.

In `mixed-fleet`, only the fixture Kubernetes API differs from `base`: `fennel`
serves no `muster.giantswarm.io` API group (its `/apis` leaves it out, and its
reads answer 404), and `tarragon`'s `GET /apis` answers a 503. muster-backend
still lists all three installations, as it derives a muster address for every
installation it knows. So the installation inventory says `fennel` runs no
muster and cannot read `tarragon`, and the Platform section's Environments say
the Agent Platform is not available on `fennel` and that `tarragon`'s
Kubernetes version timed out (the fixture versions API reports its read so): the state of the Organizations page, whose
"could not be checked" line leaves `fennel` out and names `tarragon` with the
inventory's reason, and of every page that reads which installations run
kagent or muster.

In `error`:

- muster fails in its own words, by installation: on `meadow` with
  muster-backend's 401 (a tool call asks for the sign-in to the tool's server,
  `server_sign_in_required`; any other call has its token refused,
  `token_rejected`); on `fennel` the person is signed out (the session-expired
  `MusterTokenMintError`); `tarragon` is not reachable, as in every scenario
  (503, and `unavailable` from the background reads). As the real client,
  `signIn` reports `false` rather than throwing, and `authHeaders`, which only
  resolves a token, fails only on `fennel`. muster-backend's list of
  installations answers: it is configuration, not a call to a muster.
- The Kubernetes API fails every read of objects with a 500, and every read by
  entity; the installations, discovery and access reviews answer, so the pages
  go on to their muster and kagent calls and show how those fail.
- Mimir fails every query with a 503, as the gs backend answers when Mimir
  does not, and the person's model cost falls back with kagent.
- kagent and model-manager's `tryModel` fail with a 500. model-manager's other calls go through muster
  and fail as muster does.
- Plans fails every call that reaches GitHub as plans-backend does when
  muster does not answer: a 503, `ServiceUnavailableError` in the client,
  "meadow did not answer: …". The plans repositories and the magazine's place
  answer: plans-backend reads them from its configuration.
- The Roadmap fails every call with roadmap-backend's 503 for a muster it
  cannot reach (`meadow did not answer: the connection failed`).

The plugins persist their query caches to localStorage and restore them as a
page loads, before any fixture API answers. Each provider adds the page's
scenario to its cache's `buster` (`fixtureScenarioCacheBuster`, outside
production builds and for every scenario but `base`), so a cache written under
another scenario, by this tab or another one, is never restored.

Customize · Skills reads the portal's own skill source through
`SkillDiscoveryFixtureApi`, which serves the base data set in every scenario
(see "gs-backend's skill routes").

### The installations

Fixture mode serves three made-up installations, `meadow`, `fennel` and
`tarragon` (`FIXTURE_INSTALLATIONS` in
`@giantswarm/backstage-plugin-gs-common`, which every fixture API reads; a
test checks that `gs.installations` in `app-config.fixtures.yaml` names them
and no other). muster and kagent report `tarragon` as not reachable from the
portal, as the base data set says. The config gives `meadow` (AWS,
`eu-central-1`) and `fennel` (Azure, `westeurope`) a region and the base
domain `example.com`, and `tarragon` (vSphere) neither, for the Platform
section's Environments (`/platform/environments`): there `meadow` and `fennel`
have the Agent Platform and `tarragon` says it couldn't check, its muster not
being reachable. The management clusters' versions
(`ManagementClustersFixtureApi`) are read in the browser through the fixture
Kubernetes API (`v1.33.0`), except in `mixed-fleet`. A call for any other installation fails
with a console error, in every fixture API. With `gs.fixtures` the fixture
Kubernetes API answers for each without a cluster: `/version` answers, `/apis`
lists the API groups of the portal's resource classes (kagent's, muster's and
Cluster API's among them; model hosting's is left out, so that component reads
as absent in the installation inventory), discovery answers
the versions the classes support (the newest preferred), a list or a read of
one object answers the objects the plugins' fixtures hold (see "Objects in the
Kubernetes API"), a list narrowed by its `labelSelector` (`key=value`,
`key!=value` and bare keys), every other list is empty and any other object not found,
and access reviews are allowed, except that only an organization's admins may
create its models (`ModelConfig`), so Add a model offers an organization
as owner only to them, and write its RoleBindings (Add member and Remove)
and Secrets (Replace key, Replace credential); only one who manages an
organization may delete it, and in the `no-org-create` scenario no one may
create one. Their cluster access is healthy from the start. Any
other request, a write among them, fails with a 501 and a console error.
Their Mimir is the fixture one (`mimirEnabled: true`, see "Mimir").
The guest's token for each (`KubernetesAuthProvidersFixtureApi`, next to the
fixture Kubernetes API) is an unsigned JWT in the group
`fixture-giantswarm-staff`, which `gs.adminGroups` in
`app-config.fixtures.yaml` lists: the guest is Giant Swarm staff in every
scenario, so the pages show what only staff see, such as the Teleport
commands and a cluster page's SSH access tab. What anyone else sees, the
pages' unit tests check.

If the backend fails with "Invalid app bundle schema", a production build of
the app in `packages/app/dist` predates a config schema change: delete the
directory and start again.

### muster

The fixture `MusterApi` serves each installation's muster from the data set:
its connectors (MCP servers) in every state muster knows, live and in the
person's sign-in status (`auth://status`), and one connector, `wiki`, in each
ready organization's namespace, which muster names `<namespace>/<name>` and
whose tools it names `x_<namespace>_wiki_<tool>`, and one, `handbook`, in the
public namespace of `quince` (agent-manager's fixture below), which the Tools
step offers every agent with the Public badge, and on the first installation
one connector family, `hedgerow`: six instances sharing `spec.family` and its
tool prefix, all but the last connected, which the portal lists as one
_Partly connected_ connector with a searchable Tools tab; the catalogue, with the tools,
resources and prompts of the connectors that serve the session (Connected and
Running), the available workflows' `workflow_<name>` tools (an unavailable
workflow has none, as muster lists no invalid one) and muster's own `core_*`
tools, each described with its input schema; toolsets resolved within the
catalogue (`filter_tools` with `toolset`) and the presets, the built-in ones
and the installation's own; the workflows (with a category, tags and GitOps
provenance in turn, as `buildWorkflows` gives them), their executions with
their steps and their run statistics (`fennel`'s muster is a muster 6, the
others' a muster 5: its workflows also have a waiting run, a dry run, a
cancelled and a queued one, and a list of its runs gives no total when there
are more than it asked for); and MCP usage and tool latency over any window,
narrowed to some connectors or one tool. A connector's tools are named after
its tool prefix, or its name without one, and derived from it
(`connectorToolsOf`), so every read names the same ones. The tools of the
data set's connectors have no handler: running one fails as described
below. Of muster's own tools, `callTool` answers the two the New connector
flow calls before it saves, the transport probe (`core_mcpserver_detect`: a
reachable streamable-HTTP server without OAuth, except at a host under
`.invalid`, which no probe reaches, in muster's words) and the definition
check (`core_mcpserver_validate`, which passes), and the writes to
connectors. The catalogue describes them all, the definition tools
with the arguments the flow asks about (`displayName`, `tags`).

The session catalogue names the `Awaiting Session` connectors under
`connecting` in both list and filter answers, even when no tools match a
filter. Aster Hazel in `base` shows the named Connecting state.

The connector writes (`core_mcpserver_create`, `_update`, `_connect`,
`_set_approval`, `_delete`, `core_service_start`, `_stop`, `_restart`) are
kept in memory until the page
reloads, in one state per scenario that every muster read takes its data
from (`plugins/muster/src/apis/fixtures/musterFixtureState.ts`): the
`MCPServer` and `Workflow` objects, the servers list, the connector names,
the person's sign-in status, the catalogue with its workflows and presets,
the executions and the usage. An installation's reads are worked out again
only after a write there. `_update` and `_connect` take muster's split
arguments and refuse each other's in muster's words before writing
(`core_mcpserver_update does not take url: use core_mcpserver_connect …`).

- Tool approval: the first connected connector of muster's own namespace in
  each installation and every organization's connected connector (`wiki`) start
  reviewed (_Recommended_; muster's own also with delete tools blocked and a
  _New_ last tool); all others are not reviewed. `core_mcpserver_set_approval`
  and a create's `preset` write `spec.approval`. Governance mode on
  `core_mcpserver_list`: the first installation is trusted, the second
  governed. `filter_tools` with `agentTools` reports an agent's list as muster
  does.
- connector-manager (`plugins/muster/src/apis/fixtures/connectorManagerFixtures.ts`)
  runs behind every installation's muster but the second
  (`connectorManager` on the data set's installation): `get_connector` answers
  a connector with its etag and the guest's `permissions`,
  `set_connector_approval` writes the same `spec.approval` as muster, refusing
  a stale `etag` (`conflict`) or `ifMatch` (`precondition_failed`), and
  `create_connector` (the platform's Public connectors only),
  `update_connector`, `suspend_connector`, `restart_connector` and
  `delete_connector` write the connectors muster's fixture keeps; `dryRun`
  writes nothing, and mode `commit` answers a pull request and writes nothing. The
  `many` scenario advertises only the older `ifMatch` argument for this check.
  The guest may update muster's own
  connectors; of an organization's `wiki`, as its admin yes, as a user no, as
  an editor not known (no `updateConnector`), which a save then refuses
  (`forbidden`). Quince's `handbook` is in none of the guest's organizations,
  so the portal does not ask about it.
- An agent's tool approval: agent-manager (not on `fennel`, which has no
  `update_agent_access`, `set_agent_approval` or `list_approval_grants`)
  answers `toolSettings`, takes `tools` and `default` on `create_agent`, splits
  `update_agent` from `update_agent_access`, and refuses an `Allow` over a
  connector's `Ask` except through `set_agent_approval` for a connector the
  guest administers. Every save drops grants on connectors the guest does not
  administer. Agents carry an `etag`; `update_agent`, `update_agent_access`,
  `set_agent_approval` and `validate_agent` refuse a stale `etag` or
  `expectedGeneration` with `conflict` (an `etag` wins). `tarragon`'s
  agent-manager (`WITHOUT_AGENT_ETAG`) reports `generation` but no `etag`, and
  takes `expectedGeneration` alone.
  `approvalEnforcement` is `pending` until a write settled, then `enforced`;
  `tarragon`'s first organization serves an older chart (`unsupported`). The
  last ready agent of an organization starts with an exception on its `wiki`
  connector granted by `dana@example.com`. On the second installation's muster
  tools that ask also report `approval.unavailable`.
- A workflow's steps call the tools they were written against, from the data
  set's serving connectors; it is available while a serving connector offers
  each of them. Deleting, turning off or failing a connector makes the
  workflows that call its tools invalid (`Step <n> calls <tool>, which no
connector offers.`) and takes their `workflow_<name>` tools out of the
  catalogue. Past executions are records: they read as they ran, whatever
  the connectors do since. Usage counts the tools of the connectors there
  now.

- A connector a write starts (registered with `autoStart`, edited while
  active, turned on, reconnected, or signed in to) is `Connecting` for two
  seconds (`CONNECT_MS`, shorter than the pages' follow-up read after a
  write), then settles where its definition leads: `Failed` at a host under
  `.invalid` (RFC 2606), `Auth Required` with OAuth until the person signs
  in (`signInServer`; signing out asks again), `Awaiting Session` with OAuth
  that forwards the person's token, `Connected` otherwise, with six tools. A
  data set connector that is failed, disconnected or running keeps that
  state when it connects again, until an edit changes its URL or its
  sign-in; the starting and connecting ones stay as they are until a write
  starts them. An edit of a connector never started (registered without
  `autoStart`) leaves it stopped.
- Turning a connector off sets `spec.suspended`, as muster does, and the data
  set's stopped connector is off from the start; turning it on and
  reconnecting set `spec.restartRequestedAt`. Every write to the spec bumps
  `metadata.generation`, as the API server does, and the `Ready`
  condition's `observedGeneration` catches up once the connector has settled
  (at once when it is turned off), so the Test step shows an edit being
  applied. An edit merges onto the stored definition: a field left out, the
  type included, keeps its value.
- The writes are checked and answered in muster's words: a name taken
  (`MCP server '<name>' already exists`, a 422 like muster-backend's
  `connector_refused`), a connector not found, a reconnect of one turned off
  (`use core_service_start to resume it`) or waiting for the person's
  sign-in, which only `core_auth_login` connects, and a start or stop of one
  already in that state.

In `error` the writes fail as every call does, and in `loading` they never
answer. A scenario's writes start from its own data set.

The unreachable installation's reads fail as muster-backend refuses them, with
a 503 "<installation> did not answer: not reachable from this portal", and its
background reads (connector names, server info, sign-in status) answer
`unavailable`. Its `MCPServer` and `Workflow` objects stay readable: the portal
reaches its Kubernetes API, not its muster.

### agent-manager

agent-manager's tools answer from the data set
(`plugins/agent-platform/src/apis/fixtures/agentManagerFixtureState.ts`): the organizations with the
person's role in each, their members, models, connectors and egress policies,
and their agents, read back as `get_agent` reads them and listed as `Agent`
objects, each with its carrier `RemoteMCPServer` (the toolset), beside each
organization namespace's models (`ModelConfig`) and platform `Harness`.
`get_info` reports as `managed` the platform's namespace (`kagent`), the
namespaces of the organizations whose role lets the person create agents
there and the public namespaces of those they are an admin of, except one
being erased: Add a model reads its owners from them
(narrowed by the access reviews above), and the agent lists read agents from
them. The New agent form takes its owners from `list_organizations` instead.
Every organization with a namespace has a public namespace
(`public-agents-<name>`), which `list_organizations` names as
`publicNamespace`. The first organization the person is an admin of shares
`triage-desk` there, and `quince`, an organization `list_organizations` does
not list, shares `onboarding-guide`, whose first session shows the notice
before a public agent's session; `quince`'s public namespace also holds
muster's `handbook` connector. `list_agents` with `public: true` answers
both and names those two public namespaces only; the agent tools reach them
with `organization` and `public: true` and refuse their namespace by the
state, not by its name. `list_agents` with `organization` (and
`public: true`) lists one of an organization's namespaces. The model tools
take `public: true` for the public namespace, written by the organization's
admins only, and the member tools refuse it. `get_info`'s `managed` lists
the public namespaces of the organizations the person is an admin of, and
the access reviews of a public namespace allow its admins every write and
every person a read. `move_agent` moves an agent between an organization's
two namespaces for its admins: its dry run names the person's sessions of
the agent and says that every other person's go too, uncounted; it refuses
a name the target holds. A model the target lacks becomes the target's
default model, as agent-manager 4.2.0-rc.28 decides it: the answer, and its
dry run, name the switch in `modelChange` and in a note, and the moved agent
runs on the default, in a pull request too; a target with no default model
(none marked, several, or no model at all) refuses the move in
agent-manager's words (`invalid_request`). On `meadow` in `base`, Bramble Heather's
failed agent runs on `retired`, which no namespace holds, so its Make
public names the switch to the public namespace's `default`, and the
moved agent turns ready one settling time (`SETTLE_MS`) later; Sorrel
Foxglove's public namespace has no model, so Make public on any of its
agents is refused. On `fennel`, a public
write in mode commit (a create or a move) is refused, as agent-manager does,
because the content path of an organization created directly has no
kustomization file; an organization applied from git (Missing from git,
Pending erase) has one and gets the pull request.
Each namespace's default model carries the
`agent-platform.giantswarm.io/is-default-model-config` annotation, as
`list_models` and `list_model_configs` report it (`default`), and the mark moves with
`set_organization_model`'s `default`. Its settings (`maxTokens`,
`promptCaching`, `cacheTTL`) are written and listed as agent-manager does: a
new Anthropic model caches for `5m`, an omitted setting keeps its value, and a
setting the provider's block lacks is refused with the field it names; every
organization's OpenAI model has a token limit of 8192. On `fennel`, whose
agent-manager predates model operations, the tool's schema lists none of them.
Arguments and answers cross as JSON, as
over MCP and HTTP, so no page shares the fixture's objects. The writes are
checked as agent-manager checks them (a person with the user role may not
create agents, a name taken is a `conflict`, a model the namespace lacks fails
the dry run, the last admin of `organization-admins` stays, nothing is written
in an organization being erased) and kept in memory until the page reloads:

- creating, editing and deleting an agent: an agent created or changed
  reports its new generation at once and the controller's verdict on it four
  seconds later (`SETTLE_MS`), so the pages show the progress before the
  result;
- adding and removing members, and erasing an organization, which goes
  through one erasure step per four seconds (`ERASURE_STEPS`) and is then
  gone, with its agents and models;
- adding a model or asking for a new key of a model or a connector: the
  write answers as if the person had saved the key on credential-api's page,
  with the key `present` (`committed` in mode `commit`), and writes the model
  at once; no page opens. A write with `create` of a model that exists is
  `already_exists`;
- the installation's models, in `kagent`, in platform scope (the person is a
  cluster admin): `endpoint` and `noCredential` apply only there, and only
  `tenant-credential-*` Secrets are replaced;
- deleting a model (`delete_organization_object`), and its dry run, which
  decides whether the model page offers the deletion.

The data set seeds the models (`models`, from
`plugins/gs-common/src/fixtures/modelBuilders.ts`), and agent-manager's fixture
serves them. Each organization has two models: `default`, which its agents
use, and `gemini-vertex` on Vertex AI, which none uses, so its deletion
completes. Each public namespace that shares an agent has a `default`.
Each installation's `kagent` namespace has `platform-default`, its default,
which a Helm release renders: agent-manager refuses to change it, delete it or
move the default off it (`gitops_owned`). On `tarragon`, whose namespaces are no
organization, the first namespace also has `claude-direct`, which no agent
uses and whose key Secret is missing, so kagent reports it Incomplete and
`list_model_configs` reports it with `resolvedRefs: false`. On `meadow`, the
organization that shares `triage-desk` (Bramble Heather in `base`, which the
person is an admin of) has `claude-haiku` ("Claude Haiku") with its key
Secret missing in both its namespaces: each model's page shows it
Incomplete with its hint and offers Replace key in its actions menu, and a
new key saved creates the Secret, so the model turns
Configured (`INCOMPLETE_ORGANIZATION_MODEL`). `fennel`'s agent-manager predates
the model fields: its `set_organization_model` schema lacks the
model fields, so the portal refuses every model write there.

The network policies (`list_egress_policies`) come from the data set
(`networkPolicyBuilders.ts`): `model-providers` in the platform's namespace,
`package-registry` in each organization namespace (its origin adds
`Authorization` from a credential Secret, so Replace credential is offered
where the person is an admin), `docs-sites` of two origins in each ready
one's, and `shared-docs` in the public namespace of the first organization
the person is an admin of. The namespace of the first organization missing
from git fails its read. `fennel`'s agent-manager (`WITHOUT_EGRESS_POLICIES`)
does not announce the `egressPolicies` capability, so nothing is read there
and its New agent form offers no network policies.

Each organization lists five connectors (`list_organization_connectors`), one
in each state the agent form tells apart: `issue-tracker` and `docs-search`
ready, `deepwiki` with its credential missing and not accepted by kagent,
`status-page`, which another Helm chart renders (`managedBy: Helm`), and
`helpdesk`, an agent's muster binding (`musterBindingOf`), which the form
does not show. `create_agent`, `update_agent` and
`validate_agent` take `connectors`, refuse a name the organization lacks or a
muster binding as agent-manager does, and `get_agent` reads them back. The
agent-manager reports version 3.3.4. `fennel`'s reports 3.2.0: it sends no
`musterBindingOf`, so the portal hides every Helm-rendered connector there
(`status-page` too), and its `create_agent` and `update_agent` schemas lack
`connectors`, so the Tools step does not offer the organization's connectors
there.

`set_organization_model`, `replace_organization_credential` and
`start_session` honour their idempotency key (`requestId`): a retry answers
what the first call answered. This agent-manager writes live only: it reports
no `commit` capability, and a write in mode `commit` is refused as
`unsupported`. On `fennel` it reports the `commit` capability, so the Create
organization dialog and the New agent review offer a pull request there:
`create_organization`, `create_agent`, `update_agent` and `delete_agent` in
mode `commit` answer a pull request and write nothing live, since the pull
request is never merged. `validate_agent` in mode `commit` answers as it does
live, and the dry run of `update_agent` in mode `commit` answers the values
and the pull request's files, without a pull request. Edit agent, Delete agent
and Update agents of a skill offer a pull request only for an agent applied
from git, and no fixture agent is, so they write live on `fennel` too, but for
one agent there that they do not write at all. Its release carries the Flux
labels of a Kustomization that is gone (`flux-giantswarm/agents`), so
agent-manager reports it `managed: unconfirmed`, with its reason in
`helmRelease.gitOpsUnconfirmed`, and refuses `update_agent` and `delete_agent`
in mode apply (`gitops_owned`) and in mode commit (`conflict`: it finds no
target of its own, and the fixture takes no named one), as agent-manager
does. It is the ready agent of the ready organization the person is an
editor of (`seedUnconfirmed`), and no
test writes to it: its page says it is read-only and why, with no Edit,
Update skills, Change Harness, Delete or pull request, and its edit page says
it cannot be edited from here. Every other write in mode `commit` is refused
there too.

A second agent of that organization turns so while a write dialog is open:
the first one that is not ready (`burdock-poppy`, Burdock Poppy, in `base`;
`writesWithdrawn` in the data set). It is written live, as any other, until
`RELABEL_MS` (10 seconds) after agent-manager's fixture first reads it
(`get_agent`); from then on every read finds the same Flux labels, and every
write is refused, as for the first. The agent page trusts its reading of the
agent for 15 seconds, and Update all skills to latest… reads the agent again
when it opens after that, while it keeps the mode it opened with: open the
agent's page (reload it to start again), wait 15 seconds, then open Update
all skills to latest… from Agent actions. The dialog reads the agent, and
says "You can no longer change this agent" with the reason, and offers only
Close. Change Harness and Delete read nothing that the page reads, so they
do not reach that state in fixture mode; the page's unit test
(`AgentDetailPage.writeWithdrawn.test.tsx`) covers all three. The layout
check's entry "Agent · writes withdrawn" steps through it.

One organization on `fennel` has Flux labels that agent-manager cannot
confirm: the first ready one the person is an admin of (`nettle-ivy`, Nettle
Ivy, in `base`; `seeded: ['gitOpsUnconfirmed']` in the data set). Its labels
name the Kustomization `flux-giantswarm/agent-platform-organizations`, which
neither the person nor agent-manager's ServiceAccount may read, so
`list_organizations` and `get_organization` answer `gitOpsUnconfirmed` with
that reason in agent-manager's words, and no `gitops`
(giantswarm/agent-manager#570). The portal changes it as one applied from
git: Delete organization and a change of its admins open pull requests, each
saying why, with agent-manager's reason. `delete_organization` without the
typed name and `update_organization` in mode `commit` answer a pull request
and change nothing live, for it and for the organizations applied from git;
for any other organization they refuse as agent-manager does (`conflict`:
written live), and on every other installation as `unsupported`.
`delete_organization` with the typed name erases, in mode `commit` too, as
Erase now sends it on Pending erase. Replace key of its models answers a pull
request (`replace_organization_credential` in mode `commit` on `fennel`). Its content
path still has no kustomization file, so a public write in mode `commit`
there is refused as for any organization created directly. The layout
check's entry "Organization · Flux labels unconfirmed" opens it.

`start_session` creates the session in kagent's fixture (see "kagent"), so
the session page it leads to opens it and sends the first prompt.

### kagent

The fixture `KagentApi`
(`plugins/agent-platform/src/apis/fixtures/kagentFixtureState.ts`) serves
each installation's sessions from the data set, with their conversations, and
the sessions agent-manager's `start_session` creates. The answers go through
the parsers the real client's go through, so the pages read what they read
from kagent.

- The conversations are the recorded kagent API v2 answers in
  `@giantswarm/backstage-plugin-agent-platform-common/testFixtures`, recast
  onto a session (its ids, its agent, its times;
  `plugins/agent-platform/src/apis/fixtures/kagentConversations.ts`). A
  session's newest turn is in the state its `turn` says: completed (tool calls
  the person approved, an answer, and the recorded PNG attached to the
  prompt), working (a reply being written, kept current), waiting on an
  approval or on answers to questions, failed (the model provider's refusal),
  canceled, failed because kagent lost the session's runtime (reported on
  the session too), and unanswered (completed after a finished turn with
  nothing from the model: no reply, artifact, status message or usage, as the
  Go runtime ends a turn whose model response had no content). A session whose `message` is `long` has a user message
  of more than ten lines on its newest turn (`LONG_USER_MESSAGE`), which the
  timeline collapses behind Show more, and the agent's answer to it
  (`LONG_USER_MESSAGE_REPLY`), without an attachment or tool calls. A
  session whose `message` is `codeBlock` ("Long code lines") has the agent
  answer with a new agent's system prompt in a code block whose lines are
  wider than the timeline (`CODE_BLOCK_REPLY`), to a short request
  (`CODE_BLOCK_USER_MESSAGE`), likewise without either. A session whose
  `message` is `musterTools` ("Muster tool calls") has the agent call each of
  muster's meta tools through the toolserver named after the agent
  (`<agent>.call_tool`, with the toolserver's extra `arguments` level), on the
  installation's first two serving connectors (`musterToolsCalls`), after a
  `load_skill` and before a `read_file` and a `write_file` of the harness's
  own (the write approved first: an approval row and the person's decision),
  then two calls the timeline shows as they came: another server's `list_resources`
  (`FIXTURE_OTHER_TOOLSERVER`) and a `call_tool` without the tool's name. The
  states no v1 recording has are derived from one, with the words of the
  older recordings of that state. About one agent in three
  (`reportsCost`, by its name) has a runtime that reports a cost, as the
  claude harness does: its turns' usage carries `costUsd`, so Usage · Your
  sessions shows the Reported cost column, with and without a figure.
- The session states summary (the session lists and the rail) and the
  usage summary (Usage · Your sessions) are computed with the backend's own
  code, shared through agent-platform-common (`kagentSessionRollups.ts`):
  the same selection (the sessions of the last seven days, at most twenty;
  of the last 31 days, at most sixty), the same state of each session and
  the same rollup of its turns. A session's record moves with its turns: a
  new turn, an answer or a cancel makes it ready and moves its `updatedAt`.
- A new turn replays the recorded stream, one frame per 300 ms (`FRAME_MS`),
  with a reply that says it is a replay. The turn runs on a timer, so it goes
  on when its stream is cut, as a real one does, and a subscription follows
  it again. A second message while a turn runs is refused as kagent refuses
  it, and so is a turn on a session whose runtime is being created, deleted
  or failed. In `send-not-accepted` and `send-never-accepted` a message or
  an answer is refused as kagent refuses one while the session's runtime is
  resumed (`mustTake`). Answering an approval, a question or a sign-in resumes the
  waiting turn, checked as the backend checks an answer (the request answered
  already, another request since, a question rejected, an answer missing);
  an approved tool call adds its recorded result before the reply. The seeded working
  turn has no end: its stream stays open until it would be cut (55 seconds,
  `STREAM_CUT_MS`), and stopping it cancels it.
- Renaming, deleting and canceling are kept in memory, refused in the
  backend's words; a cancel reaches the streams following the turn at once,
  and a deleted session ends its streams and is gone from every read.
- kagent on the unreachable installation fails every call as a timeout.
- The person's model cost (Usage · Your sessions) runs agent-platform-backend's
  queries through the fixture Mimir (`fixtureModelCost.ts`), and the backend's
  own decision (`modelCostOf` in agent-platform-common) reads their answers:
  partial on `meadow`, where some calls name no one, and
  `identity-unreadable` on the unreachable installation.

### workspace-manager, toolchain-manager and skill-manager

The three managers' tools answer from the data set too, so the Workspaces,
Toolchains and Skills tabs, their detail and edit pages, and the New session
dialog's workspace and toolchain pickers show data. agent-manager's `get_info`
reports the `toolchains` and `defaultWorkspace` capabilities, which the
dialog and the agent form ask for. On each installation that publishes two
or more toolchains, up to two ready agents have default toolchains
(`seedDefaultToolchains`), different for each, so the picker can be checked
across agents and installations; the index of seeded states names them.
Arguments and answers cross as JSON, as for agent-manager.

- workspace-manager
  (`plugins/agent-platform/src/apis/fixtures/workspaceManagerFixtureState.ts`)
  lists the workspaces of the ready organizations the person is a member of,
  in every state (synced, syncing, failed, pending its first sync, being
  deleted), with their mirrors and the Session directories of the
  organization's sessions. A sync mirrors everything a workspace selects, as
  the manager fetches with the workspace's own credentials; the person's
  access counts when they start a Session. Its two provider instances are one
  the person granted and one they have not, which one workspace of each
  installation selects from; the access check before a Session answers
  granted, refused (a repository the person cannot read, a workspace not
  synced yet or being deleted) or connect_required (that workspace), which
  the fixture muster answers as the real one does: its `auth_required` 401
  naming the Apps to grant, never the manager's answer. The
  repository picker pages, searches and filters the owners' repositories
  from the manager's own listing, whatever the person's grant, and the
  preview resolves a selection as workspace-manager does. Creating, editing,
  syncing and deleting a workspace are kept in memory: a sync runs for four
  seconds (`SETTLE_MS`), a sync requested or an edit saved while one runs is
  served after it, a workspace being deleted syncs no more, and a deleted
  workspace goes once no Session directory is left on it.
  Refusals use workspace-manager's wording (`<operation>: permission denied:
…`, `not found`, `already exists`, `invalid workspace`, and the stale
  `resourceVersion` of an edit as a conflict), so the client classifies them
  as it classifies the real ones.
- toolchain-manager
  (`plugins/agent-platform/src/apis/fixtures/toolchainManagerFixtureState.ts`)
  lists the toolchains of the offered sources at their newest version, one
  name published by two sources, and an offered source it cannot read as
  unreachable; describes any published version; lists the sources, configured
  and added, approved and pending. Adding a source, searching packages,
  writing a Dockerfile from them and opening its pull request are kept in
  memory: the pull request moves on one build state per four seconds until it
  waits for a merge. Its refusals are toolchain-manager's: a name two sources
  publish, described without its source; a toolchain name or a Dockerfile
  label the contract check would refuse; a source its App does not reach;
  a toolchain the source has, or one with an open pull request.
- skill-manager (`plugins/agent-platform/src/apis/fixtures/mcpServers/skillManager.ts`)
  lists each installation's skill repositories in every state (readable,
  private, read-only, failed, failed with its last listing kept, private and
  hidden from the person, and private on a GitLab instance the person has not
  connected, which Connect lists), with their skills and a plugin, and reads a
  skill and its files. It writes nothing, as skill-manager does not. The
  pages of one installation read it: an agent's page and the agent form. A
  new or changed skill is a pull request, which fixture mode opens in memory
  (see below).

### gs-backend's skill routes

The pages reach gs-backend's skill routes through the `SkillDiscoveryApi`
(`plugins/agent-platform/src/apis/SkillDiscoveryApi.ts`): the reads of the
portal's own skill source, `agentPlatform.skills.repositories`, and the pull
request that proposes a skill to any source. In fixture mode
`SkillDiscoveryFixtureApi` answers them from the data set, so nothing reads
from or writes to GitHub, and no GitHub token is asked for.

- The reads. Customize · Skills reads the home installation's skills, and
  fixture mode has no home installation (it sets no `gs.authProvider`), so
  the tab, a skill's page and Add skill read the portal's own source.
  `app-config.fixtures.yaml` configures the skill repositories of `meadow`,
  one in each state but the one that waits for a person to connect GitLab
  (`portalSkillRepositories` and `portalSkillSourceOf`; a
  test checks the URL, `path` and `readOnly` of each entry). The portal reads
  with its own credentials, as gs-backend does, so both private repositories
  are listed and marked private, whoever asks (the one skill-manager hides
  from the person has no skills in the data set). The read-only repository is
  off GitHub and scans `skills/`. A failed repository fails as the route
  forwards GitHub's 503 (`Failed to discover skills: …`), and a stale one
  answers its last listing with `stale: true` and the time it was read. A
  skill and its files are read at the commit asked for, as skill-manager's
  fixture reads them: a GitHub repository at another commit answers 404 (the
  data set holds only the current one), a git repository whose branch moved on
  409, and an unknown branch 404, in the route's words. A repository the data
  set lacks fails with a console error.
- The pull request. Proposing a new or changed skill, to the portal's source
  or through an installation's skill-manager, is checked as the route checks
  it (a skill name that is no slug, a repository off GitHub, read-only or not
  among the sources, a name taken, an edit started from an older commit, a
  pull request already open from the branch) and answers a made-up pull
  request on the repository, numbered from 101, kept in memory until the page
  reloads.

### model-manager and cluster-manager

Model hosting (Customize · Models · Model hosting: Running models, GPU pools,
Model cache, and its Serve, Import, Pull, Add backend and Add GPU node pool
flows) answers from one state
(`plugins/agent-platform/src/apis/fixtures/modelHostingFixtureState.ts`),
which model-manager's tools, cluster-manager's tools and the fixture
`ModelManagerApi` share, as the two managers share an installation: the nodes
model-manager places models on are the ready nodes of cluster-manager's pools,
and a cluster's first pool registers its KServe backend.

- model-manager runs a KServe and an Ollama backend in each installation
  (`fennel`'s Ollama host unhealthy, so its failure shows beside the other
  backend's models), with models served, starting, failing and downloaded,
  pulls running and failed, the presets, the nodes with their budget and
  cache, and a made-up Hugging Face Hub to search. A serve moves through its
  phases (`scheduling` to `ready`, two seconds each), a pull finishes after
  `PULL_MS`, and both are refused where model-manager refuses them: a model
  that fits no node (`does_not_fit`), a model on none or several backends, a
  served model deleted, a backend the chart configures, mode `commit`.
  Refusals keep model-manager's `<code>: <error>` wording, so the client
  names them as it names the real ones.
- The fixture `ModelManagerApi` is the real client over the portal's
  `MusterApi`, so its reads and the serving tools go through the same muster
  and the same parsers; only `tryModel`, which the portal's backend carries
  out, is answered by the fixture (401 without a token, the model's answer
  with one). KServe weights stay only in a cluster's model cache: on a
  cluster without one, a model is served or not listed.
- cluster-manager lists the GPU cluster under each KServe backend, with its
  GPU operator and serving slice, its pools in every phase and its model
  cache claims (mounted, kept, pending) with their prices. Adding a pool
  prices its sizes and the presets each hosts in the dry run, and the pool
  comes up after a while; deleting one is refused while a model is served on
  its nodes, naming them, unless forced; removing the cache is refused while
  a served model reads from it. Its pool and cache writes are mode `apply`
  only.
- Deleting a cluster (Delete on a cluster's page, in the Platform section and
  on the classic Clusters page) answers from `clusterDeletionFixtureState.ts`
  for the GPU clusters, which `create_cluster` made: the others are refused
  as not made by it, so their pages offer no Delete. Every second GPU cluster
  is managed through GitOps (moss-thistle on meadow): `list_clusters` names
  its `commitTarget`, mode `apply` is refused as in git, and mode `commit`
  opens a removal pull request numbered from 401, taken as merged:
  `list_clusters` then names no `commitTarget` for it, and the live step
  deletes it. The rest are deployed directly (bramble-moss on fennel): no
  `commitTarget`, mode `commit` refused, mode `apply` deletes. The dry run
  names the cluster's release, source and values, the backend registration,
  the served models and their presets, and the 29 default apps that go with
  the uninstall. A deleted cluster shows as deleting for 30 seconds
  (`FIXTURE_CLUSTER_UNINSTALL_MS`), then is gone from the Kubernetes fixture
  and from `list_clusters`, leaving one default app (`<cluster>-security-bundle`)
  that the dialog's Finish removal removes. A cluster in git then has
  nothing left. One deployed directly also has `<cluster>-log-shipper`, a
  release another owner made: every later pass leaves it and names it in its
  warnings, cluster-manager's one warning of `delete_cluster`, so its removal
  never reaches nothing left. The first pass has no warnings. This holds until the scenario is switched or the page reloads. In `many`,
  the Kustomization of each GPU cluster in git is gone: `list_clusters` gives
  its `commitTarget` with a `note`, mode `commit` is refused and mode `apply`
  deletes it (nettle-rowan on meadow).
- Creating a cluster (the Platform section's `/platform/clusters/new` and the
  classic Clusters page's dialog) answers from
  `clusterCreationFixtureState.ts`: `list_releases` names an `aws` and an
  `azure` line with active releases and a preview and a deprecated one it
  does not create, and `create_cluster` renders the cluster's ConfigMap and
  HelmRelease in `org-<organization>`, dry run and real, in both modes. Mode
  `commit` lands in the organization's GitOps repository
  (`example/<organization>-gitops`) where one of its workload clusters is
  managed through GitOps, with a made-up pull request numbered from 301, and
  is refused where none is. Values with a top-level key other than `global`
  are refused in both modes (the review's failing state: type
  `controlPlane: {}` under Values), and so is a name taken anywhere in the
  installation, naming the namespace that has it. On fennel, the azure line has no release offered (it creates aws clusters only), so its Provider offers AWS alone. `list_releases` and a dry run answer after a second and a write after two, so the form's loading line, Checking…, Committing… and Deploying… show.
  A cluster created is kept in memory until the page reloads;
  one deployed (mode `apply`) is served to the Kubernetes fixture as its
  ConfigMap and its HelmRelease, still reconciling, so the page Deploy lands
  on says it is being created. One whose name starts with `fail` has its
  HelmRelease's install failed, so the page shows the failed state with Try
  again.
- Deploying an app (the Software section's `/software/apps/deploy`) answers from `appDeploymentFixtureState.ts`. `list_chart_versions` gives every chart of an allowed registry the same versions, two release candidates newer than the newest stable one (2.4.0), so Include pre-releases changes the list; a chart of a registry other than `gsoci.azurecr.io` and `registry.example` is refused as not on the allow list (the catalog's unlisted-tool). tarragon is not reachable from the portal, so whether it deploys a chart is never known: unlisted-tool keeps its Deploy, the flow's Version step names tarragon with Try again, and so does the Cluster step of every other chart. "This app cannot be deployed here", which needs an answer from every environment, therefore shows in no scenario; its tests are `useAppDeploymentOffer.test.tsx` and `DeployAppPage.test.tsx`. `check_app_deployment` and `deploy_app` write an OCIRepository and a HelmRelease into the workload cluster's organization namespace, the values inline in the HelmRelease (YAML text is read as YAML 1.1, as cluster-manager reads it) and registry credentials in a Secret, in both modes: mode `commit` lands in the cluster's GitOps repository with a made-up pull request numbered from 501, and is refused where the cluster has none. `get_chart_default_values` and `get_chart_values_schema` answer from `chartValuesFixture.ts`: the same `values.yaml` and schema for every chart, with a `$ref` to another file of the chart, and `serviceMonitor` from 2.0.0 on, so 1.9.3 checks differently. `ingress-nginx` ships no schema, `toolbox-agent` (the second chart of toolbox-charts) no `values.yaml`, `prometheus-blackbox-exporter` (observability-charts) a schema with a `$ref` out of the chart, which the dry run refuses too, `loki` (observability-charts) a draft-07 schema with the format `email`, which the portal does not check, so it is checked in part, `preview-tool` has pre-releases only, so without them and with a version range no version is known, and the first read of each file of `grafana-agent` (observability-charts) fails, so Try again reads it. Values the schema does not take at the top level, such as a `fail` key, are refused in both modes, and secret values go into a Secret shown without its content; a chart of `registry.example` (the catalog's private-dashboard) is refused without registry credentials; the chart `ingress-nginx` (the catalog's ingress-chart) ships no values schema, so the review says the values were checked as YAML only. A name used once is taken until the page reloads, and a deployment applied is served to the Kubernetes fixture as its OCIRepository and HelmRelease, still reconciling, so the app page Deploy lands on shows it coming up. fennel's cluster-manager predates app deployments: its `get_info` lists none of the app tools (`unservedTools`), so the flow does not offer it. The catalog's toolbox-charts names two charts, the first from a registry no environment allows: the flow preselects the second, and its Chart picker says of the first that not every environment could be read. In the `sign-in-needed` scenario the person is not signed in to cluster-manager on meadow: Deploy shows on a deployable entity all the same, and the flow's Version step offers the sign-in.
- muster asks the person before `deploy_app` (the server's `asks`; its `writeOnly` arguments show hidden), as cluster-manager's chart sets it: a call that is no dry run and gives an `approvalPage` gets a made-up approval request on `https://muster.<installation>.example.com/approvals/fixtureapprovalNNNN`, which `getApproval` and `decideApproval` serve (`directApprovals.ts` in the muster plugin), and runs once the person approved it; declined, or left undecided, it ends in `MusterInputNotAcceptedError` (`decline` or `cancel`) as the portal's client ends such a call, with muster's own answer to the retry as its cause (`declined: the person declined <tool>. It did not run.`). A call without an `approvalPage` is refused with `approval_required`.
- `create_node_pool` is described with its input schema (the accelerators,
  zones and cache the Add GPU node pool form offers): a fixture MCP server
  declares the schemas a page reads in `inputSchemas`.

Cost (Usage · Cost) reads the gateway's metrics from Mimir, not these
managers (see "Mimir").

### Mimir

The fixture `MimirApi` (`plugins/gs/src/apis/mimir/fixtures/`) answers each
fixture installation's agent gateway metrics, which Usage (Overview, Cost and
the rates of Your sessions) reads, and the series of its clusters' nodes
(`clusterNodeSeries` in gs-common): kube-state-metrics' and the kubelet's per
node, with the `nodepool` label on `kube_node_labels`, and Karpenter's per
node and per pool, which the cluster pages' Node pools tab and worker figures
read. Those are gauges, one point each from the time the node or pool started.
It also answers the Gateway API and Envoy Gateway series of each ready
workload cluster (`gatewayApiSeries` in gs-common), which the cluster page's
Gateways tabs read: the bundle's Gateway `giantswarm-default` with its http
and https listeners, a team's `payments-internal` Gateway, and `legacy-edge`,
accepted but not programmed; a set of HTTPRoutes in the states the tabs show
(a weighted split, a backend in another namespace, a route whose ResolvedRefs
is false, one with no status, one on two Gateways that the second does not
accept, one attached through a ListenerSet that was not accepted, one with no
backends, one with two hostnames in `shipping`); Envoy Gateway policies
(accepted, invalid, on a Gateway, on a route, and one whose target is gone);
and cert-manager's series of the Certificate gateway-shim makes for each HTTPS
listener (`gateway-<gateway>-<listener>`), ready and valid for 62 days but the
internal Gateway's, which expires in 5. The apps' namespaces on the workload
cluster give a Software app's Routes tab its states: in `shop`, routes to
the Services `checkout` and `checkout-worker`, which the two apps' tabs tell
apart by backend (`checkout-worker`'s callbacks route on the legacy Gateway,
whose Certificate is not issued yet: an expiry of 0, not ready), and to
`storefront…`, which `shop-frontend` claims through its Deployment's name; in `payments` a route to `payments-api` on the internal
Gateway, whose certificate expires soon; `orders` none; the second
installation's app cluster exports no rule backends (only those series,
`exportsNoRouteBackends`), so its apps' tabs list every route of their
namespace; and two reads fail as a query that timed out (`fixtureMimirQueryFailure`
in gs-common): the routes of `cache` (redis's), and the parents of the routes
in `shipping`, so their certificates cannot be found. The Gateways tabs read
by cluster and are not affected. Every third ready workload
cluster runs older bundles: no conditions, no backends and no policy target
or status, so the tab shows them as not available. In `many` the first ready
workload cluster has 150 routes and 12 more Gateways, in `long-names` a cluster with a name of 60
characters or more gives its routes, their namespaces and backends, and the
policies on those routes names of up to 63 characters, as does the
`payments-internal` Gateway (`giantswarm-default`, its namespace and the
routes and policies there keep theirs), and the management cluster and clusters being created or deleted have
no Gateway. To see a cluster page without Mimir, which has no Gateways tab,
start the server with a config that turns Mimir off for one installation,
`yarn fixtures start --config <file>` with
`gs: { installations: { tarragon: { mimirEnabled: false } } }` in the file.
Each installation's series are built once per data set, and a selector with a
metric name looks only at that metric's series. The series are derived from the data set
(`gatewayUsage.ts` in gs-common): the ready agents of ready organizations,
the ones with sessions, call the organization's default model
(`FIXTURE_AGENT_MODEL`, the default ModelConfig's model) at its list price;
the person (`FIXTURE_PERSON_EMAIL`) through their sessions on the days each
ran, and two teammates on most working days of the 100 days before, busier
in some weeks than others; on `meadow` a share of one agent's calls names no one. The
teammates also run the public agents (`fixturePublicAgentsOf` in gs-common,
which agent-manager's fixture lists too): `triage-desk` in the public namespace
of the first organization the person is an admin of, so Usage · Cost narrowed
to that organization shows its private and its public line, and
`onboarding-guide` in `quince`'s, which stays a namespace of its own because
`list_organizations` does not name it. On `meadow` the teammates also called
`intake-desk` in `agents-sedge-7c2d9`, the namespace of an organization
removed twelve days ago (`removedNamespaces` of the data set), so Usage's
Organization select offers it marked as removed. Cost, tokens
by type, calls, durations, output speed, the inference listener's statuses
and price lookups all count the same calls. Each series starts on the day of
its first call, as the gateway creates it. kube-state-metrics'
`kube_namespace_created` (`namespaceSeries` in gs-common) names every
namespace the cluster has: the platform's, each organization's, and every
namespace an agent, a model or a cluster of the data set is in, never a
removed organization's.

The figures are fixed for a seed and a time: the series count back from the
data set's time (`now`), and the fixture Mimir evaluates instant queries at
it, so a page shows the same figures however long it stays open. A load of
the page builds the base data set at that moment, though, so figures over a
window that ends now ("the last 30 days", "this month") move with the clock:

- within a day, by a few percent from midnight to midnight: the window takes in
  more of today's calls and less of its first day's;
- from day to day, by a few percent more: the window slides by a day, and the
  person's sessions, dated back from the data set's time, move with it.

A day in the past keeps its calls whichever day the data set is built on
(the teammates' calls depend on the calendar day, not on the window), and
nothing depends on the browser's time zone: days are UTC days. A figure to
check is therefore one with data, not a fixed amount; a test pins the amount
for a fixed time (`MimirFixtureApi.test.ts`). A page restored from the query
cache shows the previous load's figures until its queries answer again.

The fixture Mimir needs no token: the Mimir hooks pass the person's token
for the installation as they find it, and the real `MimirClient` refuses to
ask without one.

The queries are evaluated, not matched (`promql.ts`): selectors with
`offset` and `@ <time>`; `increase`, `rate`, `min_over_time`,
`max_over_time`, `avg_over_time`, `last_over_time`, `label_replace` and
`histogram_quantile`; the aggregations with `by` or `without`; `or`, `and`,
`unless`, arithmetic and comparisons, with `on` or `ignoring` and
`group_left` or `group_right`. That covers the gs pages' Mimir widgets too.
A metric without fixture series answers no series, as Mimir does; so does a
query the evaluator cannot read, with a console warning that names what it
could not read: extend the evaluator, or the series a new page reads.

### Plans

The fixture `PlansApi` (`plugins/plans/src/apis/PlansFixtureApi.ts`, the
magazine and the knowledge documents in `plugins/plans/src/lib/hiveFixtures.ts`,
the names and the length limits of `many` and `long-names` in
`plugins/plans/src/lib/scenarioFixtures.ts`) serves Hive's Now, History, Plans
and Knowledge tabs and a plan's review. `app-config.fixtures.yaml` sets
`plans.fixtures`, but Hive is off in plain fixture mode; turn it on with its
extensions:

```bash
yarn fixtures start --enable page:plans --enable api:plans
```

Its data is its own, not the data set's: plans and magazine cards, not
Kubernetes objects. It follows the page's scenario
(`plansFixtureData` and `hiveFixtureMagazine`):

| Scenario     | What the Plans fixtures serve                                                                                                                                                                                                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base`       | One plans repository, `example/bumblebee-plans` (Hive's default team's), with three open plans and two merged ones; the magazine's Now (four lanes, plans to review, blockers, other teams' work), three weeks of History and eight knowledge documents. Names are made up, epic titles are public roadmap issues.   |
| `empty`      | The same repository and the team's data set, with nothing in them: no open or merged plans, lanes without cards, no plans to review, nothing moved and no knowledge documents.                                                                                                                                       |
| `many`       | A plans repository for each of Hive's teams (a picker in the header for all teams), 300 open and 300 merged plans, 200 comments and 120 review comments on each plan, 75 cards in each lane of Now, 120 plans to review, 100 other teams' cards, 150 groups in History and 100 knowledge documents in each category. |
| `long-names` | The base data with every title as long as GitHub allows (256 characters, in whole words), every login as long (39), every plan folder, branch and knowledge document's file name as long as git allows a path segment (255), and people and customers named in 80 characters of whole words.                         |
| `loading`    | No call ever answers.                                                                                                                                                                                                                                                                                                |
| `error`      | Every call that reaches GitHub fails (see `error` above).                                                                                                                                                                                                                                                            |

### Roadmap

The fixture `RoadmapApi` (`roadmap.fixtures`, Hive's Roadmap tab) serves a
board of its own, not the data set: `roadmapBoardFixtures.ts` in
`plugins/roadmap/src/apis/` builds one per scenario, and the factory wraps
the API with `withFixtureScenario`. `app-config.fixtures.yaml` sets
`roadmap.fixtures`; turn Hive and its Roadmap tab on with their extensions:

```bash
yarn fixtures start --enable page:plans --enable api:plans --enable page:roadmap --enable api:roadmap
```

| Scenario     | The board                                                                                                                                                                                                                                                                                                                                                                           |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base`       | Thirty items, most of them Team Bumblebee's, in every status column, with assignees, three to five sub-issues each, and a description; no comments or labels. Titles are public `giantswarm/roadmap` issues; people and figures are made up.                                                                                                                                        |
| `empty`      | The board's fields and options, and no items: the board and the team activity show "No board items".                                                                                                                                                                                                                                                                                |
| `many`       | 100 items in each status column of Team Bumblebee, 40 without a status, and 200 of the other teams; 60 people, a third of the items moved in the last week; each item with 100 sub-issues (GitHub's limit per issue), 100 comments and 30 labels; twelve quarters.                                                                                                                  |
| `long-names` | The base board with every name as long as GitHub allows: titles of sub-issues and items 256 characters in whole words, logins 39, the repository's name 100, labels 50; field options (status, kind, quarter, availability) 63 in whole words, starting with the base option's words so the team activity finds its columns. The teams keep their names, which Hive's header lists. |
| `loading`    | No call answers.                                                                                                                                                                                                                                                                                                                                                                    |
| `error`      | Every call fails (see "Scenarios").                                                                                                                                                                                                                                                                                                                                                 |

A status move changes the board until the page reloads; linking or unlinking
a sub-issue fails. The layout check's spec for the pages is
`.agents/skills/layout-check/specs/roadmap.mjs`.

### Reviews

Hive's Reviews tab (the review-queue plugin) reads GitHub through muster's
`github` server, so it has no flag of its own: with `muster.fixtures`, the
fixture `MusterApi` answers its `x_github_search_pull_requests` and
`x_github_pull_request_read` calls, and the Post to Slack dialog's
`x_slack_search_channels` and `x_slack_send_message`, from the plugin's
fixture servers (`plugins/review-queue/src/apis/fixtures/`). The fixture Slack
knows `#team-bumblebee`, `#team-shield`, `#team-shield-alerts` and
`#standup-shield`, and refuses a send to any other channel as Slack does
(`channel_not_found`). The tab follows Hive; turn
Hive on with its extensions:

```bash
yarn fixtures start --enable page:plans --enable api:plans
```

| Scenario     | The PRs                                                                                                                                                                                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base`       | Twelve PRs across the sections with every CI, review and merge value (a merge state GitHub is still computing stays "Checking"), a GitHub App and a Giant Swarm bot, a draft, and a request that names you. Hive's Up team answers GitHub's rate refusal, for the rate-limited state. |
| `empty`      | No PRs: every section is collapsed and says why.                                                                                                                                                                                                                                      |
| `many`       | 143 PRs waiting on you (one page of 100 and a link to the rest), 120 on Team Bumblebee, 60 you reviewed and 40 of yours.                                                                                                                                                              |
| `long-names` | The base PRs with GitHub's longest title (256 characters), login (39) and repository name (100), and a long label.                                                                                                                                                                    |
| `loading`    | No call answers.                                                                                                                                                                                                                                                                      |
| `error`      | muster's errors (see "Scenarios"): on `meadow`, where the tab reads, the sign-in to GitHub.                                                                                                                                                                                           |

### Objects in the Kubernetes API

The pages read some objects from the installation's Kubernetes API, not from
the plugin's API: muster's `MCPServer` and `Workflow` objects, for example. The
fixture Kubernetes API (`KubernetesFixtureApi`) lists and reads the objects of
`FIXTURE_OBJECTS`, one function per plugin that returns the objects of an
installation. A plugin exports its function from a `fixtures` subpath of its
own, as muster does with `musterKubernetesObjectsOf` in
`@giantswarm/backstage-plugin-muster/fixtures` and agent-platform with
`agentPlatformKubernetesObjectsOf` in
`@giantswarm/backstage-plugin-agent-platform/fixtures`, which only fixture
modules and tests import. A function answers the same array while its objects
stay the same and a new one after a fixture write changed them: the fixture
Kubernetes API indexes them again only then.

### Tool calls through muster

Most Agent Platform backends (agent-manager, workspace-manager,
toolchain-manager, skill-manager, cluster-manager, the model-manager tools) are
MCP servers the pages call through `musterApi.callTool()`. In fixture mode the
fixture `MusterApi` dispatches each call by its name, `x_<server>_<tool>`, to a
handler of a fixture MCP server, and lists those servers as connected and their
tools in the catalogue. A call no handler answers fails with "Fixture mode has
no handler for the tool …", in the console and as the page's error state, never
as an empty result: add the handler.

A handler answers as the MCP server does, and the fixture `MusterApi` answers
as muster does: an answer of `status: "grant_required"` with `apps` (a manager
that needs the person's grant of a provider App) never reaches the page, but
fails the call with muster-backend's 401, `server_sign_in_required` with
`error.apps`, as muster's `auth_required` error does on an installation.

A plugin contributes its servers with an extension that attaches to
`FIXTURE_MCP_SERVERS.attachTo` (`api:muster/muster`, input `fixtureServers`)
with a data ref of the id `FIXTURE_MCP_SERVERS.dataRefId`, both from
gs-common, and loads its handler modules with a dynamic `import()` behind the
production check, as agent-platform's
`muster-fixture-servers:agent-platform` does (`plugins/agent-platform/src/plugin.tsx`):
one module per server under `src/apis/fixtures/mcpServers/`, a `FixtureMcpServer`
whose `tools` map a tool's own name to its handler. The handlers live with the
plugin that calls the tools, and each declares the answer type its client
reads (`ListWorkspacesAnswer`, `ToolchainList`, …), so a change to it breaks
the fixture's build.

A unit test in agent-platform and in muster keeps the handlers in step with
the calls (`fixtureToolCoverage.test.ts` under each plugin's
`src/apis/fixtures/`). Both use `fixtureToolCoverage` from
`@giantswarm/backstage-plugin-muster/testUtils`, a subpath only tests import,
which reads the plugin's source with the TypeScript compiler: it finds every
call to `MusterApi.callTool` and `callToolWithProgress`, in any form (a type
argument, a destructured or bracket access), and works out the tool names it
can call. A name resolves when it is a string literal, a constant or a
property of one, a template literal or concatenation of such parts, either
branch of a conditional, or what a function returns; a parameter resolves
through every call of its function in the plugin, so wrappers such as
`callManagerTool` and the clients' `call` methods resolve to what their
callers pass, and a component's prop to what its JSX elements pass. Anything
else resolves through its type when that is a string literal or a union of
them. A test fails:

- when fixture mode has no handler for a tool a page calls, unless the test
  lists it as not served, with a comment saying why;
- when a call's tool name cannot be worked out, unless the test lists the call
  (`<file>: <expression>`), with a comment;
- when a listed tool is answered or no longer called, or a listed call now
  resolves.

A pull request that calls a new tool adds its handler, or lists it. The guard
covers the Agent Platform and muster pages only; review-queue's own test
(`mcpServers.test.ts`) holds its fixture server to the tools it calls. bot-prs also calls tools
through muster (`MargeClient`), but it has no fixture mode and is outside the
first scope of fixture mode (giantswarm/giantswarm#39251), so nothing checks
its calls.

### The data set

Every fixture API and tool handler reads one data set (the scenario's, see
"Scenarios"), so the pages tell one story: the agents an organization lists are the agents whose sessions kagent
lists. It is in `@giantswarm/backstage-plugin-gs-common/fixtures`
(`plugins/gs-common/src/fixtures/`), a subpath of its own that only fixture
modules and tests import (`giantswarm/no-fixture-imports` fails on any other import):

- `baseDataSet()` is the base data set, built once from a fixed seed: the
  three served installations (`tarragon` unreachable), and in each
  organizations, agents, connectors, sessions, workflows and executions in
  every state their pages know, and what the platform managers serve
  (`managerBuilders.ts`): the provider instances' owners and repositories,
  workspaces, toolchain sources and toolchains, and skill repositories; and
  model hosting (`hostingBuilders.ts`): model-manager's backends, their GPU
  clusters with pools and cache claims, and their models; and the Cluster API
  clusters (`clusterBuilders.ts`): each installation's management cluster,
  named after it, workload clusters of its ready organizations, ready,
  creating (no node pools yet) and deleting, on three releases (the oldest's
  Kubernetes 1.30 past its end of life in `app-config.fixtures.yaml`), and the
  GPU clusters among them, and one Azure (CAPZ) workload cluster, drawn from
  its own seed; the management clusters and every other workload cluster are
  managed through GitOps. Each pool has its nodes (instance type, zone, ready,
  the CPU and memory its pods request, running pods); about one pool in four
  of three nodes or more has a node that is not ready. Every other AWS
  workload cluster has a Karpenter pool besides its Auto Scaling group pools,
  spot and on-demand, about half of them with a zone requirement; the Azure
  cluster has two pools. Node names are unique in a cluster, cluster names in
  an installation. In `many`, each installation's first ready workload
  cluster has 30 pools of 40 nodes (`busiestCluster`). gs maps them onto
  Cluster, AWSCluster, AWSClusterRoleIdentity (or AzureCluster),
  KubeadmControlPlane, App, MachinePool with AWSMachinePool or
  KarpenterMachinePool (MachineDeployment with AzureMachineTemplate on Azure)
  objects, plus a Flux Kustomization (applied, with its
  revision) and GitRepository per GitOps repository, a Release per release
  the clusters run and an Organization per organization with a namespace (`gsKubernetesObjectsOf` in
  `@giantswarm/backstage-plugin-gs/fixtures`), which the Clusters pages and the
  Platform section's list and cluster pages read. Each installation with a
  management cluster has fifteen apps (`appBuilders.ts`, made from the clusters
  alone), on its management cluster and its first ready workload cluster
  outside model hosting: Apps deployed (with a friendly Service priority
  label), with a pending upgrade and failed; HelmReleases from a
  HelmRepository (reconciled and applied by the management cluster's Flux
  Kustomization, and reconciling with a StatefulSet not all ready) and from
  an OCIRepository (failed, its upgrade attempted; and one whose
  OCIRepository is not served, `sourceMissing`), and from a HelmRepository
  stalled (`Stalled=True`) and remediated (`Remediated=True` after a
  rolled-back upgrade), and one whose chart names its Deployment otherwise
  than the release (`shop-frontend`'s `storefront`, `workloadName`); and Deployments and a
  StatefulSet only Mimir reports, ready, scaled to zero and with no replica
  ready, and a Deployment named like the failing one's pods
  (`checkout-worker` beside `checkout`), and a Deployment with a 50-character
  name, whose pods' names Kubernetes cuts within the template hash. The reconciling HelmRelease sets no
  `releaseName`, so its release and StatefulSet are named
  `<targetNamespace>-<name>`. An App for a workload cluster is named
  `<cluster>-<name>` with its chart as `spec.name`, and its release is
  `<name>`, as app-operator names it. gs maps them onto App, HelmRelease, HelmRepository and
  OCIRepository objects (`appObjectsOf`), and the fixture Mimir serves their
  workloads' kube-state-metrics series and their pods' (`workloadSeries`):
  CPU and memory use, requests and limits, phases, their owners
  (`kube_pod_owner`), and for a pod past the
  ready ones CrashLoopBackOff and restarts. The Software section's Apps list
  and app pages and the classic Deployments list read them; `many` has 120 per installation and `empty` none. The software catalog (`catalogBuilders.ts`, fixed templates, the portal's own
  rather than an installation's) has groups and users that own things,
  domains, systems, resources and templates, and components and APIs of
  several types, owners, lifecycles, namespaces and tags; gs's
  `catalogFixtureApi` serves it as the catalog's `CatalogApi` (the app's
  `CatalogApiOverride`), so the Software section's Catalog list and the
  classic `/catalog` show it. `many` has 150 components and APIs, `long-names`
  names of 63 characters, `empty` no entity at all, and `error` fails the
  Catalog list's calls and an entity page's read (`queryEntities`,
  `getEntityFacets`, `getEntityByRef`) while the other pages' catalog
  reads answer. The templates name their relations as a YAML file would
  (system, domain, subdomain, subcomponent, provided and consumed APIs,
  dependencies, a group's parent, a user's groups), and the client turns
  them into the catalog's relations, both ways, so the entity pages (the
  Software section's and the classic ones) show them. Two references
  name an entity that is not there: `payments-cache` is missing, and
  `ledger-archive` (`UNREADABLE_CATALOG_ENTITY`) fails `getEntitiesByRefs`,
  a partial read of the `orders` page. `legacy-billing` carries a
  processing error in `status.items`. Some entities have links, a source
  location, an edit URL and a GitHub project slug, an API a definition, a
  template its steps; a template's `pageShows` puts its page in the index
  of seeded states. The components tagged `helmchart` have the Software
  entity page's Deployments tab, matched by the charts their
  `giantswarm.io/helmcharts` annotation names: `ingress-chart` (an App's
  chart), `payments-api` (workloads only Mimir reports), `metrics-exporter`
  (a chart nothing runs) and `observability-charts` (three charts);
  `deploymentsShows` puts their tab in the index. The tag stays as it is
  in `long-names`, and only the first of each template names its charts,
  so in `many` the copies say they name no chart. The client expands a filter of several values into
  one per value, which `InMemoryCatalogClient` does not, so the Ownership
  counts differ per owner. Each management cluster has
  RBAC bindings (`rbacBuilders.ts`, from a seed of each installation's own),
  which gs maps onto RoleBinding and ClusterRoleBinding objects for the
  cluster pages' RBAC tabs: in every installation the system ones Kubernetes
  brings along (`system:` subjects, service accounts in `kube-system`); in
  `meadow` and `tarragon` also the platform team's groups and a person with
  `cluster-admin` and `read-all` cluster-wide, an automation service account,
  and per organization of the workload clusters its admins' group and a
  person, a deployer service account and its readers' group (who read the
  next organization's namespace too), then three people with `view` in an
  organization's namespace (`rbacSubjects`: 150 in `many`, none at all in
  `empty`). `fennel` has only the system ones, so the tab's "only system
  subjects" state shows there. The cluster pages' tool
  links are `gs.clusterDetails.resources` of `app-config.fixtures.yaml`, at
  made-up addresses; the fixture installations have no base domain, so the
  login command is not shown. The classic Deployments list shows the
  clusters' Apps, and the Flux pages the Kustomizations and GitRepositories. The
  person has each role in the ready
  organizations of each installation (admin, editor, user, so the New agent form's "needs the
  editor role" shows), manages the orphaned, pending-erase and deleting ones and is no
  member of the pending one. Only ready agents of ready organizations have
  sessions, and one pending agent has a failed release. agent-manager's
  fixture reports one ready agent on `fennel` as `managed: unconfirmed`, so
  its page shows it read-only, and one that is not ready so from 10 seconds
  after its first read, so an Update skills dialog opened later has its
  writes withdrawn (see "agent-manager"). Each session's `turn`
  says what its newest turn came to; besides the sessions of each agent, every
  installation has one session per turn state (`SESSION_TURNS`, the
  `turnSessions` setting), moved in the last two days, drawn after every other
  list so adding them changed none, and one per kind of user message
  (`SESSION_MESSAGES`, the `messageSessions` setting: a long one, and one
  whose answer has a long-lined code block, "Long code lines", and one
  whose turn calls muster's meta tools, "Muster tool calls"), drawn after
  the clusters, and one per kind of usage (`SESSION_USAGES`, the
  `usageSessions` setting: "Turn total over several calls", whose newest
  turn reports one total over several calls with its cost, as the claude
  Harness does, so the composer's chip shows the reported cost and the model's
  name; "On a ChatGPT subscription", whose agent's runtime reports a cost
  and runs on the person's own ChatGPT login
  (`SUBSCRIPTION_MODEL_CONFIG`, a model of the agent's namespace), so the chip
  shows no cost all the same), drawn after them, and one per turn state added
  since (`SESSION_LATER_TURNS`, the `laterTurnSessions` setting: "Turn without
  an answer"), drawn last. The subscription is the agent's,
  so every session of that agent in the installation runs on it and shows no
  cost, and the gateway counts none of their calls. The other sessions are
  priced: by a reported cost where the agent's runtime reports one, else by
  the gateway's price of their model. The seeded agents' models have a
  context window in `app-config.fixtures.yaml`, so the other sessions' chip
  shows its ring and share. Each session is named after what it shows ("Approval
  pending", "Runtime lost"), numbered where an installation has several
  ("Turn completed 2"); in `long-names` drawn words follow until the name is 63
  characters long. Each installation's
  muster has three toolset presets made from its connectors and workflows
  (`buildToolsetPresets`, which draws no numbers): one that resolves in full,
  one that builds on `preset:read-only`, and one whose selectors match nothing
  for the person. Names are made of plant words, never a real installation,
  customer or repository.
- `createFixtureDataSet(settings)` builds another one: per list a `count`
  (per parent, such as agents per organization), a least `nameLength` (cut at
  63, a Kubernetes name's limit; display names keep their words whole) and
  the `states` the items take in turn. The served installations keep their
  names whatever the length; any beyond them have made-up names and are not
  served. The same `seed` and `now` build the same data set.
- The records are plain, not any client's answer. Each plugin maps them onto
  the types its clients read, next to its fixtures, through the parsers the
  real answers go through where there are any: muster's in
  `plugins/muster/src/apis/fixtures/musterFixtureData.ts` (MCP servers as
  objects and as muster lists them, their tools, resources, prompts and the
  person's sign-in status, installations, workflows as objects and in the
  catalogue, executions with their steps, run statistics, usage),
  agent-platform's in
  `plugins/agent-platform/src/apis/fixtures/agentPlatformFixtureData.ts`
  (Agent objects and their carriers, ModelConfig and Harness objects,
  agent-manager's agents and organizations, kagent sessions), kagent's
  conversations in `kagentConversations.ts`, and the managers' states next to
  them (`workspaceManagerFixtureState.ts`,
  `toolchainManagerFixtureState.ts`, `mcpServers/skillManager.ts`).

A page that reads a new field or shows a new state extends a builder or a
mapper in the same pull request, and the base data set gets the state.

### The index of seeded states

[`fixtures-index.md`](fixtures-index.md) lists, per page, each state the base
data set shows, with the name of an item that shows it and its path (without
the host: fixture mode picks its port). It is generated: write it with
`yarn fixtures index`, never by hand; the script formats it as Prettier
does, so committing it changes nothing. It is made of the `shows` notes of the
items (`FixtureShows` in `plugins/gs-common/src/fixtures/builders.ts`): one
sentence a tester looking for the state recognizes, which the builder sets
next to the item's name, from the state it gives the item. A note describes
the item as seeded: a write in fixture mode that changes the item leaves its
note as it was. A path is that of the first item of its note on an installation the portal reaches; an
organization's, of the first
organization of its note on any installation, the unreachable one included,
whose organizations' pages show that it did not answer; and every
installation has a row.

The sessions carry notes, and their names say what they show. The agents,
connectors, workspaces, toolchains and toolchain sources of the Customize
pages, muster's workflows, the clusters of the Platform section, the
organizations and the installations carry notes too, and keep their names,
which tests and checklists use. The agents agent-manager's fixture seeds
something on (an agent whose Flux labels it cannot confirm, one whose labels
turn so 10 seconds after its first read, and one with an approval exception)
are marked in the data set (`FixtureAgent.seeded`), so their notes say so. A
model's note says what its page shows, and for the two of an organization
whose key is missing, where their organization's page shows them. A workflow's note is made of its state and of its source,
category and tags; a cluster's of what its page shows first (the management
cluster, the environment's; creating; deleting; GPU; Azure; through GitOps or
by hand), then its Kubernetes version past its end of life, a Karpenter pool,
a node not ready and a Gateways tab of older bundles, where it has them. A
workflow's runs are no item of the index: every workflow has one of each
outcome, under its Usage tab, and the last runs of `fennel`'s `vetch-aster`,
`rush-nettle` and `burdock-thistle` are a waiting one, a dry run and a
cancelled one. An organization's note follows its state and,
while ready, the person's role in it, and the one whose Flux labels
agent-manager's fixture cannot confirm (`FixtureOrganization.seeded`) says
so; on the unreachable installation every
organization's page shows only that it did not answer, and its note says so.
An installation has no page of its own in fixture mode: its row opens the
page where its state shows, Customize · Connectors for a reachable one,
Organizations for the unreachable one. Its muster's governance mode
(`governance` on the installation, which muster's fixture reports) is no
state a page shows, only the preset the new-connector wizard's Test & Tools
step starts a connector on, so its note leaves it out: `meadow` and
`tarragon` are trusted, `fennel` governed. The models and model hosting carry
notes as well. The model pages read the models from the cluster, so the index
takes a model of an installation whose muster the portal cannot reach too;
model hosting, read through muster, only from the installations it reaches.
An area that adds notes:

1. Adds `FixtureShows` to its record type and sets `shows` in its builder,
   next to the name, from a table keyed by the state it gives the item, as
   `SESSION_STATE_SHOWS` and `SESSION_TURN_SHOWS` do for sessions. A name
   that tests, e2e specs, the layout check or pull requests refer to stays as
   it is.
2. Adds its page to `FIXTURE_INDEX_PAGES` in
   `plugins/gs-common/src/fixtures/fixturesIndex.ts`: a title, the route
   template (none for a group whose rows open different pages) and how an
   item's path is made.
3. Adds the check of its notes to `fixturesIndex.test.ts`, and runs
   `yarn fixtures index`.

The record type requires the note, so an item cannot lack one.
`fixturesIndex.test.ts` fails when the committed index differs from the
generated one (formatted by Prettier), and when the notes of the seeded
sessions of `base`, `many` or `long-names` don't say something distinct: each
is a sentence, sessions of one kind share one note, and in `base` each note
belongs to one session name. It fails too when an agent, connector,
workspace or toolchain of those scenarios has no sentence, or when a note an
item of `base` has on an installation the portal reaches is missing from the
index; when a workflow's or a cluster's
note is not a sentence, when workflows of one kind differ in their notes, and
when the base data set stops showing a state of a workflow or a cluster;
and when an organization's or an installation's note is not a sentence, items
of one kind differ in their notes, a note of the base data set belongs to
more than one kind, or the index leaves one out. A test in muster and one in
gs open each Workflow and Cluster path of the index against the objects their
fixture APIs serve. Likewise for the models and model hosting's
backends, served models, GPU clusters, pools and cache claims, in `empty`
too, and the index lists each of their notes in `base`, and none of an item
Running models has no row for.

### The layout check

The [`layout-check`](../.agents/skills/layout-check/SKILL.md) skill measures
pages of the running fixture mode in a headless Chromium of its own, at
several widths and in the states a spec steps through, and reports overflow,
tables that scroll sideways or squeeze a column, overlapping elements, misaligned rows, squeezed or cut-off text, controls that
move or resize between states and content off its control's centre. It reads
the portal's URL from `.fixtures-server.json`:

```bash
node .agents/skills/layout-check/layout-check.mjs --page /customize/agents
```

### Annotating pages for an agent

Fixture mode shows the [agentation](https://www.agentation.com/) toolbar at
the bottom right. To annotate a page:

1. Start fixture mode (`yarn fixtures start`) and open the page, and the
   dialog or popover if that is what you review.
2. Turn feedback mode on with ⌘⇧F (Ctrl+Shift+F) or the toolbar's button.
   The dialog stays open.
3. Click an element and write what should change; Enter adds it. ⌘⇧F again
   turns feedback mode off, so that clicks reach the page.

Each annotation records the element's CSS path, its React components, its
text and its source file and line. The annotations stay in the browser's
local storage, keyed by the page's path. The toolbar's Copy puts them on the
clipboard as Markdown, to paste into an agent's prompt.

Claude Code reads them through agentation's MCP server instead
(`agentation-mcp`, on `localhost:4747`), with tools such as
`agentation_get_all_pending` and `agentation_watch_annotations`. The repo's
`.mcp.json` declares it as a project MCP server: Claude Code asks once whether
to use it when you start a session in the repo, and then runs it. The toolbar
syncs its annotations to the server when the server answers as the page
loads; reload the page after starting it.

The server is one per machine, on a fixed port: the first Claude Code session
to start it serves every session and every checkout's fixture mode. Each
annotation carries its page's URL, and each checkout's fixture mode has ports
of its own, so filter by URL to read one checkout's annotations. When the
session that started the server exits, the server goes with it, and the other
sessions' agentation tools fail until a new session starts it again:
restarting a session fixes it.

The toolbar loads in development builds with `gs.fixtures: true` only, and a
production build leaves it out
(`packages/app/src/modules/app/AgentationToolbar/`);
`scripts/check-bundle-fixtures.mjs` fails CI if its code reaches one. It
renders into a container react-aria counts as its top layer, as it does its
toasts, so an open react-aria or bui modal neither makes the toolbar inert nor
closes when you click it. The MUI dialogs the portal still has, such as the
MCP sign-in dialog (`McpAuthDialog`), pull the focus back into themselves, so
a note can't be typed while one is open. The layout check leaves the toolbar
out.

The CSS path of an element inside a dialog can name an id react-aria
generates, which changes when the dialog opens again; the source file and the
text find it.

## Adding a fixture mode

The pattern keeps the fixture code out of the production bundle, fixed at build
time rather than by config:

1. The fixture class implements the plugin's API interface, so a change to the
   interface breaks its build.
2. Fixture modules are named `*FixtureApi.ts` or `*Fixtures.ts`, or live in a
   `fixtures/` or `__fixtures__/` directory. Nothing imports them statically
   but tests, stories and other fixture modules: the lint rule
   `giantswarm/no-fixture-imports` (`.eslintrc.js`) fails on such an import
   anywhere else, the `apis` barrel included.
3. The API factory checks `process.env.NODE_ENV !== 'production'` before the
   config flag, in the factory itself, not in a helper. The bundler replaces
   `process.env.NODE_ENV` with a constant, so in a production build the branch
   is dead and dropped, with the `import()` inside it: the fixture chunk is
   never emitted.
4. API factories are synchronous, so the factory returns `lazyApi` from
   `@giantswarm/backstage-plugin-ui-react`, which loads the implementation with
   the dynamic `import()` on its first call. Every member of the API must be a
   required method returning a promise; the type of `lazyApi` refuses
   anything else. The wrapper answers each method name with one stable
   function, and behaves like a plain object otherwise (`String`,
   `JSON.stringify`, `await`, Jest's equality).
5. Add a string that only the fixture code contains, with its source file, to
   `MARKERS` in `scripts/check-bundle-fixtures.mjs`.
6. Document the flag in the plugin's `config.d.ts`, saying it has no effect in
   a production build.

```ts
factory: ({ configApi, discoveryApi, fetchApi }) => {
  if (
    process.env.NODE_ENV !== 'production' &&
    configApi.getOptionalBoolean('example.fixtures')
  ) {
    return lazyApi(async () => {
      const { ExampleFixtureApi } = await import('./apis/ExampleFixtureApi');
      return new ExampleFixtureApi();
    });
  }
  return new ExampleApiClient({ discoveryApi, fetchApi });
},
```

A unit test of the factory (`plugins/plans/src/plugin.test.ts`) covers both
sides: with the flag it serves fixture data, and with `NODE_ENV` set to
`production` it returns the real client.

## The checks

The lint rule catches the static import, the usual way fixture code leaks. The
bundle check is the backstop for the rest, such as a factory whose branch the
bundler could not drop: the `node-build` job builds the app for production and
then runs `yarn ci:bundle-fixtures` (`scripts/check-bundle-fixtures.mjs`),
which fails when any built file under `packages/app/dist` contains one of the
markers. It also fails when a marker's source file no longer contains it, so a
reworded fixture cannot disable the check unnoticed. To run it locally:

```bash
NODE_ENV=production yarn workspace app build --config ../../app-config.yaml
yarn ci:bundle-fixtures
```
