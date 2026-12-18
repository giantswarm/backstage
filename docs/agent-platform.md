# Agent Platform

The **Agent Platform shell** is the portal's UI for working with agents. It
serves `/`, `/sessions`, `/usage`, `/profile` and `/customize/**`, and
`/platform/**` where the deployment turns the Platform section on, and is built
from the
`agent-platform` plugin (`@giantswarm/backstage-plugin-agent-platform`), the
`muster` plugin and the app's `agentShell` module
(`packages/app/src/modules/agentShell`). Agents run on kagent; the portal talks
to them as the signed-in person.

What a deployment configures is in
**[Agent Platform configuration](agent-platform-configuration.md)**. The file a
session's Export session saves is described in
**[Session export format](agent-platform-session-export.md)**.

The first part of this page summarises the product. The second part, from
"Overview of the create flow" on, is the implementation reference.

## The shell

`app.portals.agentPlatform`, or a person's `agent-platform-shell` feature flag
where it is off, decides whether the shell appears. Where it is on, the shell
owns its routes and the classic portal keeps its chrome everywhere else.

The rail (`AgentShellNav`, `navItems.ts`) lists up to eight pinned sessions,
then every session waiting for the person, then the most recently active ones,
eight unpinned rows in all (`groupRailSessions`). Activity is the later of a
session's start and its last state change; the rail and the sessions list
order by it with one comparator (`byLastActive`). The waiting count beside
"All sessions" opens the list filtered to those sessions. On a phone it becomes a
bottom bar. A phone held sideways (`PHONE_QUERY`'s second half: a touch screen
under 500px tall) keeps the phone layout for its content but gets a slim rail
on the left instead (`PhonePinState`), collapsed for good, under the logo, holding the
bar's items, so the short side keeps its height. The page runs under the notch
(`viewport-fit=cover`) and is padded off it by the safe-area insets. On a
phone Search is a page (`/find`, `SearchPage`; `/search` is the classic
portal's) with the ⌘K palette's results, in the content space with the nav in
view; a desktop keeps the palette. The **Platform Portal** item appears only where the deployment also
serves the classic portal. The **Notification inbox** (a bell on the rail's
Profile row, and on a phone the Profile item's menu) lists the sessions that
need the person, the MCP servers that wait for their sign-in and what other
portal features send them, with toasts, an unread count in the tab title and
opt-in desktop notifications; see
[The Notification inbox](#the-notification-inbox).

## Sessions and chat

`/` starts a session (`AgentPlatformHome`). The agent implies its installation,
so there is no environment choice; the last-used agent is preselected. The
Slack banner appears only where `agentPlatform.integrations.slack` is on.

The session view (`/sessions/<installation>/<id>`) collapses a
turn's tool calls into one expandable line, takes answers to the agent's
permission requests and questions in a card on the chat bar, and stops a
running turn. Its chip shows how full the context window is, and the session's
cost where it is known (not on a subscription), with the session's model,
tokens and turns behind it. Pins follow the
person across browsers. A lost runtime is explained in place, with a way to a
fresh session on the same agent.

The sessions list (`/sessions`) offers search once a list has
more than eight entries, the rule every list in the shell follows. Sessions are
always the person's own: kagent answers only for the caller.

### The session panel

Pages of other plugins ask an agent about what they show with
`AgentPromptButton` (`agent-platform-react`): "Inspect with AI", or
"Troubleshoot with AI" when something is wrong. In the shell (`useShellScope`)
a click starts an ordinary session with the page's prompt (`useCreateSession`,
entry point `sessionPanel`, titled by the page) and shows it in the session
panel beside the page; a later click starts another session. On classic pages
the button is the legacy AI chat button and opens the AI Assistant's drawer.

Today the shell's cluster page has the button, in its header, with the prompt
of the classic cluster page (`clusterAiPrompt` in the gs plugin). The other
legacy buttons stay as they are until their pages get shell versions.

The panel (`PortalSessionPanel`, behind `SessionPanelGate`) is mounted once by
the app's layout (`AgentShellLayout`), beside the routes rather than in one, so
it stays open, with its session, while the person moves around the portal; it
hides on classic pages and comes back in the shell. It sits inside the shell's
providers, so its times are local and shared components (`InfoHint`,
`FactList`, a `TagsField`) behave as on the shell's pages. `SessionPanelGate`
holds an error boundary: a panel that throws, or whose code fails to load (a
chunk gone after a deploy), is reported as a notice and renders nothing,
leaving the page and the rail as they are.
Neither its code nor the agents load until a button is on screen. It reaches
the buttons through `api:agent-platform/session-panel`: the buttons subscribe
to its availability and render nothing until the panel has an agent.

The agent is `agentPlatform.metaAgents.portalAssistant`, or, where that is
unset or names no agent a session can start with, the installation's default
agent (agent-manager's `defaultAgent`, the home installation's first): see
"Meta-agents" in
[`agent-platform-configuration.md`](agent-platform-configuration.md). Without
either, the buttons hide in the shell.

From 1280px the panel docks at the window's right edge, 420px wide, and the
shell's content region keeps clear of it (`SHELL_SIDE_PANEL_INSET`); narrower,
it covers the screen as a modal dialog, closed by Escape or Close. Closing only
hides it; focus goes back to the button that opened it while that is still on
the page. Only one side panel shows at a time (`useSidePanelSlot`): opening the
create-agent assist hides the session panel, which keeps its session and
comes back when the assist closes, and the other way round, so the page never
loses more than one panel's width. A session that is running stays, with the
agent it started with, while the agent is briefly unavailable; the panel never
starts a session again on its own. The agent is offered only once nothing
that could change the choice can still turn up, and no longer than that
(`usePortalAssistant`, with `pendingInstallations` from `useAgents`): an
`<installation>/<namespace>/<name>` waits for that installation alone; a
`<namespace>/<name>` for every installation, since one answering later may
run it too and make it ambiguous; a default for the installations listed
ahead of it (the home installation's default for none) and for its
agent-manager to name it. An installation whose read failed counts as
answered, with no agent; one that has not answered 10 seconds after it
started loading (timed again each time it does, after a new sign-in for
one) is left out of the decision. Cancel on the public-agent notice closes the panel. The
frame and the conversation are the create-agent assist's (`SessionSidePanel`,
`SessionPanelConversation`).

A click makes the session's first message once, with its own id
(`lib/firstMessages.ts`), which is the A2A `messageId` it is sent with. The
conversation sends it the first time it mounts and never again in that page,
however often it mounts later (a remount above it, a refreshed module), and
kagent takes a repeated `messageId` as the same turn. The create-agent assist
does the same.

Docked, a side panel's left edge resizes it (`PanelResizeHandle`, a focusable
`separator`): drag it, or focus it and press Left or Right (16px, with Shift
64px), Home or End; a double click returns 420px. It keeps between 320px and
half the window, at most 960px; the page's inset follows the width live. The
width is one for both panels and kept per browser (`useSidePanelWidth`,
`localStorage` key `agentPlatform.sidePanelWidth`); a window too narrow for
it shows the widest it allows, and the chosen width returns once the window
is wide enough again. The width never decides whether a panel docks: the
window does, and for the create-agent assist the wizard's frame (room for
420px beside the step's 400px column); docked, the assist shows the width
clamped to what the frame gives, never under 320px. A resize that ends at
the width already shown (End, Left at the limit, a drag past it, where the
window or the wizard's frame clamps the width) is not remembered, so the
wider chosen width returns where there is room; only a width within the
panel's range is a choice. The docked panel sits
under bui's dialog overlay (z-index 990 against 1000), so a dialog opens over
it; while a panel covers the screen as a modal, a bui dialog it opens (the
public-agent notice) is raised above it (`data-session-side-panel-modal` on
`<body>`).

## Customize

`/customize` (`CustomizePage`) has the tabs Agents, Skills, Connectors, Models,
Workflows, Workspaces, Toolchains, Network policies and Credentials. Workspaces and Toolchains appear only where an
installation in scope runs their manager. An environment selector appears when there is more than one
environment.

On a phone `/customize` is a list of the sections instead (`CustomizeHub`):
the name, a one-line description and the count per row. Each opens
its tab as a page of its own, titled with the section and with a
"Customize" back link in place of the tab strip, which showed four of eight
tabs. Desktop keeps the tabs.

### Agents

Favorites follow the person across browsers. A `generalInformation` meta-agent
adds a helper banner. Each agent's Harness, and a Harness filter, appear only
when the agents run on more than one Harness. **Last used by you** shows up
to three agents, each once, walking the person's sessions newest first and
counting a session only when its agent is still on the fleet. An agent that
cannot start a session now stays in it. Like every item of the list, each
opens the agent's page, where **Use this agent** starts a session.

Every agent belongs to the platform or to one organization, its owner, shown
under the label **Owner**: the organization's plain name (`acme`) for its
`org-acme` namespace, and "Platform" for the installation's platform
namespace, the one its agent-manager names in `get_info`
(`namespaces.default`): `kagent` before the installation changes over to the
platform public namespace, `public-agents` after it. Each installation names
its own, so the same namespace can be the platform's on one installation and
another namespace on the next. While an installation's `get_info` is still
read, the agent's page shows a placeholder for the owner and the lists name
no owner, unless the namespace is an organization already known; where it
cannot be read, the owner is the namespace as it is (`namespace kagent`),
never "Platform". Beside "Platform", an info icon (`InfoHint`, a button the keyboard reaches)
says "Available to all organizations" (`OwnerValue`). The agent's page names an
organization by its display name where it has one ("Bramble Heather" for
`bramble-heather`), for an organization's agent and a public one alike
(`ownerDisplayOf`, `publicOwnerName`); the agent lists keep the plain name. (The code and
agent-manager call this the agent's tenant; the UI never does.) The agent's
page names it beside the overview. Where the agents belong to more than one,
the filter bar filters by it (**Owner**, the platform's agents under the
option "Platform"), and the row of an organization's agent names it beside
the agent's name, "Owner: acme", since it says whose agent it is: a row has no
labels, and a bare `acme` would read like the environment among the facts.
The name is the filter option's (`organization platform` for an organization
named `platform`); a long one truncates, taking at most half the name's line.
The name link's tooltip gives the name and the owner in full, wherever the row
is pointed at: the link's hit area covers the row, the owner's text included,
which is also the link's accessible description. A platform agent's row names
none: the platform is the usual owner, so the rows that name one stand out as
an organization's. An agent in another namespace reads `namespace <name>`
there. The facts (model, Harness, skills and connectors, environment) are the
same fixed columns on every row, so they line up from row to row: beside the
name where the name keeps at least 320px (220px in a list that names no
organizations), otherwise on one line under the name and its description, on
every row of the list alike. At phone width they wrap under the name, and the
owner goes under a name too long for its line and wraps there. A row's link
is the agent's name, its hit area stretched over the row, so the star is a
button of its own above it.

The New agent form asks for the owner on Details, from the places agent-manager
lets the person create in (`get_info.namespaces.managed`), as New model asks
for a model's: one **Owner** dropdown of the platform (**Platform**), the
organizations by display name and any other managed namespace that is no
organization (`namespace <name>`), in that order (`agentOwnerChoices`), one
always picked: the platform where it is offered, else the first. An
organization whose display name another owner shares, or that reads
"Platform", has its name after it (`withDistinctLabels`, New model's too). Below it,
where some owner offers Public, **Visibility** (see "Public agents"). The
only place, with no Visibility to choose, is picked and stated in a line
under **More options** ("Owner: **acme**, the only one you may create agents
for on …"), as is the case for the platform alone. A pick of the person's own
stays while another environment offers it; an environment that does not falls
back to Platform, or its first organization. Editing an agent never moves it.
The usage pages, which group by organization, keep the label **Organization**
there, with "None" for the platform's agents.

Continue needs the owner: while agent-manager's `get_info` is read it says
so, and where the read failed it says it could not read it, with **Check
again**; where the person may create nowhere, the field's warning names who
grants access. An agent-manager that answers without a `managed` list says
nothing either way, so no owner is asked for and the create call gets its own
answer. The form takes the answer in one place (`useTenantChoicesSync`,
mounted by every step). Where agent-manager serves organizations, the answer
is the person's organizations (`list_organizations`, the directory's read,
kept a minute). When the form opens, it reads again each answer from before
it opened, on every installation, picked or not, so an organization the
person was just added to is offered, and its models count for the
environments the form offers. A step change reads nothing again: the steps
share one mount. Every step starts `get_info` for the likely
environment (the only one configured, or the home installation) beside the
reads that pick it (`useWarmNewAgentForm`), as the agents list does, so the
owner does not arrive after the environment. Warnings about environments that
are not offered keep the pair in the main form even where both are lines.

**New agent** (`/customize/agents/new`) is a wizard: Details, Skills,
Tools, Review. The Skills step exists only when skill repositories are
configured; every skill is pinned to a commit. An `agentManagement` meta-agent
adds a helper that drafts the instructions in a side chat; the form changes
only when the person accepts. Review is agent-manager's dry run, and **Create
agent** deploys as the person. **Propose as pull request instead** appears
where agent-manager supports it.

The form keeps a draft of what the person entered, so a reload, a sign-in
redirect, the browser's Back or a link followed in the same tab does not lose
it: coming back to the form fills it in again and says so ("Your draft is
back") on the step it reopens on, with **Start over** to begin empty instead;
the note closes once the person moves to another step. The draft is everything
typed and picked on the four steps (name, description, instructions,
environment, owner, model, runtime, default workspace, technical name,
EgressPolicies, egress origins, skills, plugins and tools); the form holds no secret or token, and the
helper's side chat is not part of it. It lives in the browser tab's session
storage, per signed-in person, so another tab or another person on the same
browser never sees it (a draft left by whoever used the tab before is removed
when the form loads), and it goes when the tab is closed. Creating the agent,
opening its pull request, Start over and Discard changes (Close or Cancel)
drop it. Links inside the form open in a new tab and say so, so the form stays
where it is. Editing an agent keeps no draft: it starts from the agent each
time.

An environment that is not offered is explained on the Environment card, with
what it means for the agent being created. One whose muster could not be
checked links to signing in to muster there, in a new tab; **Check again**
reads it anew once the person is back.

On the agent page, Edit, Update all skills to latest and Delete appear only
where agent-manager allows writes; an agent that comes from git gets a pull
request instead of a direct change. Update all skills to latest moves every
git skill of the agent to its repository's newest commit. A skill pinned
behind the catalog's newest commit shows "Update available"; the mark comes
from the skill catalog the page reads anyway.

The facts beside the agent page's overview name its **Runtime** as the create
form does: the Harness's title, **Platform default** once agent-manager's
`get_info` names that Harness as the platform's, and its name and image
beneath, read from the one Harness the agent names while the Overview is
open. A Harness the person cannot read is shown by its name, and an agent
whose runtime is not known (none named, or an inline one of a runtime the
portal does not know) reads **Unknown runtime** and says which.

### Skills

The catalog comes from the configured skill repositories, most-used skills
first. A skill's page is a single column. Its Overview says what the skill is
for and where it lives; the latest commit links to the skill's folder at that
commit on github.com. The Instructions tab renders the SKILL.md body without
raw HTML or remote images, and only when the portal can read the file. The
Used by tab lists the agents as the connector page does, and marks an agent
that pins an older commit.

- **Add skill** and **Edit** open a pull request against the skill's
  repository, authored as the person with their own GitHub account (connected
  once through muster if needed). Nothing changes until it is merged. Both
  write the SKILL.md only, and both work for github.com repositories only; a
  skill from another git repository has a read-only page. Add skill offers
  the catalog's targets: where skill-manager answers, its writable sources
  that scan the whole repository and that the person can read, the pull
  request opened against the source's ref. A `skillCreation`
  meta-agent adds **Create with <agent>** (Edit skill: **Edit with <agent>**),
  which starts a session with that agent about the skill (repository and
  draft, or path, commit and the fields the person changed) for complex,
  nested skills; the agent proposes those as a pull request itself.
- **Evaluate with <agent>** (with a `skillEvaluation` meta-agent) starts a
  session with that agent about the skill's repository, path and commit.
- **Update agents** appears when agents pin an older commit than the newest
  one. It runs Update all skills to latest for each selected agent, which
  re-pins every git skill of that agent, not only this one. An agent from git gets a pull
  request; an agent the person cannot update is listed with the reason.

### Connectors

Connectors are muster's MCP servers, one list at `/customize/connectors`, every
connector at once, by display name (else name, whatever the case); a header
click sorts by Connector, Sign-in, Tools or Status (by urgency: Sign in needed
first, then the other states that need attention, then the healthy ones), a
second click reverses it. A family (`spec.family`) is one row. The
`agent-platform.giantswarm.io/tool-group` label the shipping chart sets on the
MCPServer adds a read-only tag, which the Tags filter and `?tags=` select:

| Label            | Tag              | Servers                                                   |
| ---------------- | ---------------- | --------------------------------------------------------- |
| none             | none             | what the installation or its users registered             |
| `infrastructure` | `infrastructure` | those for the management clusters the platform runs on    |
| `agent-platform` | `agent-platform` | agent-manager, model-manager, cluster-manager, and muster |

Other tags come from the `ui.giantswarm.io/tags` annotation, which the edit
form writes. The retired sub-tab addresses redirect until the end of 2026:
`/customize/connectors/infrastructure` and `/families` to
`?tags=infrastructure`, `/internal` to `?tags=agent-platform`. muster's page
shows its endpoint to copy for MCP clients.

The **Owner** filter, where the list holds connectors of more than one owner,
tells muster's own apart from the organizations': `Platform` for muster, its
families and the MCPServers of muster's namespace and of the platform's
namespace agent-manager names, and for an MCPServer of an
organization's namespace the organization as agent-platform names it (its
display name, the organization's for its public namespace, the namespace
itself where it is no organization's). The options are keyed by namespace,
so two owners that read alike each name their namespace. The address holds
the picks, `?owner=<namespace>` (several comma-separated, `-` for the
platform): a link presets them, a new address picks its own, a pick or a
clear is a new history entry that Back undoes, and switching the
installation drops every owner but the platform. An owner the address picks
that has no connector is still offered, named, at 0. An organization page's
`/organizations/<installation>/<name>/connectors` leads to
`/customize/connectors?installation=<installation>&owner=<namespace>`. muster
takes the names through the `ownerOf` prop of `CustomizeConnectorsPanel`
(agent-platform's `useConnectorOwnerOf`); without it a namespace reads as
itself. The list shows the MCPServers muster serves, never kagent's
RemoteMCPServers of an organization (`list_organization_connectors`), which
only the agent form's Tools step offers.

**Connecting for your session.** A connector's runtime can be healthy while
muster is still connecting it for the person viewing the page. The portal
shows **Connecting**, keeps tools already listed visible, and refreshes the
catalogue every three seconds while muster reports servers in `connecting`.
It stops polling once that field is empty or absent, or the read fails.
Connecting is also a value of the Connectors list's Connection filter.

`connecting` is muster's application data in the JSON text returned by its
`list_tools` and `filter_tools` meta-tools, called through MCP `tools/call`.
The [muster tool contract](https://github.com/giantswarm/muster/blob/v5.69.0/docs/reference/mcp-tools.md)
defines server keys, including `<namespace>/<name>` for servers outside
muster's namespace, and covers the caller's session independently of filters
and pagination. It is not a standard MCP `tools/list` field, an OAuth state,
or an A2A task state. `notifications/tools/list_changed` can prompt another
read, but does not replace checking muster's result. A connection in progress
does not imply a missing OAuth grant; sign-in offers use the separate
`servers_requiring_auth` and auth-status answers.

**Add connector** probes the address, sets the sign-in mode (company login,
each person's own account, none, or AWS request signing) and registers the
server. Connectors managed through GitOps point to their source instead of
being editable.

A connector is named for people by the `ui.giantswarm.io/display-name`
annotation on its MCPServer, as agents, models and harnesses are: in the
Connectors list, its page's title, breadcrumbs and document title, the tool
page's breadcrumb, the connector wizard's edit frame, the command palette, the
agent wizard's Tools step and review, the agent page's tools, the reach line,
the session timeline, Usage → Connectors, the workflow pages, the inbox's MCP
sign-in row and the sign-in dialogs. One rule names it everywhere
(`connectorDisplayNames` in muster-react): a family takes the display name
its annotated members agree on, and members that disagree leave it its own name;
without a display name a connector goes by its family's name
(`spec.family.name`) or its MCPServer's; and connectors that would read the same
(two annotated alike, or one annotated like another's name, case aside) go by
their own names instead, so no two read alike. URLs, `server:` selectors and
tool names keep the technical name, which Technical details on the Details tab
still shows, and searches match both names.

Add connector keeps the name typed into its Name field as that annotation,
through the `displayName` argument of muster's `core_mcpserver_create` and
`_update` (muster v5.43.0 and later). The technical name derives from it as
before ("Stack Overflow" is registered as `stack-overflow`); a name that is the
technical name already (`jira`) sets no annotation. Editing a connector shows
its display name in the Name field and saves a changed one, sending
`displayName` only when it changes (back to the technical name removes the
annotation); the technical name stays fixed. A family member's Name stays
read-only: its members share one display name, which a rename of one would
split. Whether an installation's muster takes the argument is read from each
tool's input schema (`describe_tool`, validate's and create's or update's on
their own): on an older muster, which refuses unknown fields, the wizard
registers without it, the Name field then shows the technical name, and an
edit keeps it read-only, as before. A schema that cannot be read stops the
save with an error rather than dropping the name unsaid. The annotation can also be
set on the MCPServer directly, for example in its GitOps source or with
`kubectl annotate mcpserver <name> -n <namespace> ui.giantswarm.io/display-name="<Display name>"`;
an edit that does not change the name keeps it.

An edit of a connector (_Save changes_, the JSON edit) uses muster's split
writes: the connection (type, URL, sign-in, client, headers, request metadata)
through `core_mcpserver_connect` first, the rest (description, display name,
tags, autoStart, timeout) through `core_mcpserver_update`, tool approval only
through `core_mcpserver_set_approval`. The split is read from
`core_mcpserver_connect`'s input schema; a muster without that tool gets one
`core_mcpserver_update`. A failure after the connect names the fields not
saved. Turning a connector off and on (`core_service_stop`, `_start`) is not a
connector write.

A connector whose tools wait for the person's sign-in says so in the
Connectors list ("Sign in needed", "Sign-in expired", with its Sign in) and on
its Tools tab, which offers the sign-in in place of the hidden tools. A
connector that comes with the portal sign-in (muster's `kind: sso`, token
forwarding or exchange) never asks for one, since there is nothing to sign in
to. While muster still connects it (`sso_pending`) it reads "Connecting" and
counts as not connected, and the sign-in status is re-read every 2 seconds
(`connectingPollInterval`) until the connect settles. One that refused that
sign-in (muster's `sso_attempt_failed` while it is
not connected in this session, `auth_required` or `reauth_required`) reads
"Cannot connect" in the list, its reason in the hint, and its Tools tab says
that the connector cannot connect for the person, that an administrator needs
to add the portal sign-in's audience to its trusted audiences, and muster's
own account of the attempt (the token's issuer and audiences) under
**Details**, to copy. muster keeps that flag per person rather than per
session, so a connector connected in this session ignores it.

A connector's page is `/customize/connectors/<installation>/<connector>`,
`<connector>` being the family's name for a family and the MCPServer's name
for one in muster's namespace. An organization's connector, an MCPServer in
another namespace, is at
`/customize/connectors/<installation>/-/<namespace>/<name>`, since two
organizations may each own a connector of one name. Its address before that,
`…/<installation>/<name>`, redirects to it while no other organization's
connector on the installation has that name, and otherwise lists the
connectors of that name, each linking to its page.

A connector's page opens on its Tools tab, a list of the tools it offers that
each link to the tool's own page,
`/customize/connectors/<installation>/<connector>/tools/<tool>`.
Its header says what the tool does (Reads or Changes things) and the name
muster exposes it as, over three tabs in the workflow page's order:

- **Overview** (the bare address): its description under "What it’s for",
  then the connector that offers it (linked), the name muster exposes it as and
  what its connector declares in the MCP annotations (only reads, can delete
  or overwrite, idempotent, reaches outside systems), and its input schema in
  a folded fold-out.
- **Run it** (`…/run`): a form that runs the tool through muster, with the run
  note beside Run ("Runs as you.", "Nothing is changed."), and the result.
  The run and what is typed into the form live with the page, so switching
  to Overview to read the schema and back keeps both, a run in flight and its
  result too. While a run is in flight, leaving the page (a link, a reload)
  asks first, because the result shows only there.
- **Usage** (`…/usage`): every caller's calls to this one tool over the last
  30 days, laid out as the connector's Usage tab: tool calls, error ratio and
  p95 latency, calls per day by outcome, for a family each instance's figures,
  and a link to the connector's Usage tab. It reads muster-backend's `/usage`
  narrowed with `?tool=`, only while the tab is open. muster's own tools have
  no Usage tab, as muster's own page has none.

Any other address under the tool's redirects to Overview, keeping its query.
`?tool=` takes any name muster may expose, refusing only an empty one, one
longer than 512 characters or one with control characters; the PromQL selector
escapes it. Narrowed to one tool, `/usage` skips the per-tool rollups, whose
only row would repeat the totals.
The connector's Usage tab links each tool to the tool's Usage tab. The tool's
address carries the Tools tab's search and filter (`q`, `effect`) on every tab,
so the breadcrumb back keeps them; the browser's Back also restores how far the
list was paged. Addresses under the old
`/agent-platform/connectors/` and `/agent-platform/mcp-servers/` prefixes
redirect, in one hop, to the same page under `/customize/connectors/`, the
installation moved from `?installation=` into the path.

A connector's Usage tab (`…/usage`, not on muster's own page) shows every
caller's tool calls to it over the last 30 days, from muster's dispatch
metrics narrowed to its MCPServers (a family's instances together): tool
calls, error ratio, p95 latency and how many of its tools were called, calls
per day by outcome, every tool it offers with its calls, errors and p95
(never-called tools included), and for a family each instance's. It links to
Usage → Connectors, whose connector table links back to it. Opened from there
it covers that view's window (`?window=7d` or `90d`, 30 days without one),
and its links keep it: back to Usage → Connectors, on to each tool's Usage
tab (which covers it too) and from there back to the connector's. Details
stays on 30 days, which its label names.

A connector's page ends with a Details tab: sign-in, health, calls over the
last 30 days (the Usage tab's figure) and when it was added, then a Technical
details fold-out with the GitOps
source, the MCPServer and the HelmRelease or Kustomization that applies it,
the configuration (type, URL, timeout, auto start, `spec.meta`), the auth
chain from `spec.auth` and muster's health detail from the status. The
fold-out opens on arrival while muster reports the connector failed. A family
shows one instance's technical details; each instance's own are on its
Instances tab. muster's own page has no Details tab.

#### Tool approval

muster decides per tool whether a call runs (**Allow**), asks a person to
confirm the exact call first (**Ask**) or is hidden and refused (**Disable**,
muster's value `Block`),
from the MCPServer's `spec.approval`: a `rule` for tools without their own
entry (new ones included) and an entry per tool. The portal shows what muster
reports (`approval {setting, source, new, unavailable}` per tool from
`filter_tools`, `approval` on `core_mcpserver_list`) and writes explicit
settings; it decides nothing.

- **Who writes them** (`hooks/useConnectorWriter.ts`, `lib/connectorManager.ts`):
  connector-manager, where muster lists `x_connector-manager_get_connector` and
  its input schema declares `organization` (0.3.0 and later); else muster
  (`core_mcpserver_set_approval`, in its own namespace). connector-manager 0.2.x
  ignores `organization` and is not used. A Platform server (label
  `agent-platform.giantswarm.io/tool-group`) is never sent to connector-manager.
- **The connector's place**: one in muster's namespace or `public-agents` is
  asked about by its name alone; an organization's with `organization`, and
  `public: true` in its public namespace, found by its namespace in
  agent-manager's `list_organizations`, never from the namespace's name. When
  the namespace is none of the person's organizations', its tool settings say
  so and cannot be changed.
- **Rights**: `get_connector`'s `permissions.updateConnector` for that
  connector. `false` disables Edit, _Change tool settings_ and the step's
  controls, naming the right (update on MCP servers in the connector's
  namespace); absent, or without connector-manager, they stay enabled and a
  refused save says the same. The portal does not read muster's
  `connectorAdmin`. A refused write is never sent through the other writer.
- **An organization's connector**: with connector-manager, _Change tool
  settings_ opens the step at `…/-/<namespace>/<connector>/edit/test`, saved
  with `set_connector_approval` at its place; its Edit stays off. Without
  connector-manager its tool settings stay closed.

- **Wizard step 3, Test & Tools** (`…/new/test`, `…/<connector>/edit/test`):
  headed _Tool permissions_ while it shows the tool settings, on any installation,
  else _Test the connection_ (connecting or waiting for a sign-in included);
  the heading is decided once that is known and does not change in between.
  A person who may change the connector gets presets (_Recommended_: read-only tools Allow, the rest Ask, rule Ask; _Allow all_;
  _Ask all_) as a `SegmentedToggleGroup` that applies a preset only on a press,
  the rule for new tools and `Allow · Ask · Disable` per tool, each a
  `SegmentedRadioGroup` (ui-react); everyone else sees badges. Every listed
  tool shows at once. The portal labels muster's `Block` _Disable_ everywhere;
  the stored value stays `Block`. The rule takes _Disable_ (hides tools added
  later) where
  `core_mcpserver_set_approval`'s `approval.rule` enum does. _Done_ saves every
  tool explicitly (`{name, approval: {rule, tools}}`, with the connector's
  place through connector-manager), nothing on an unchanged reviewed
  connector.
- **Reviewed or not**: only settings with tools' own entries are reviewed; they
  open as saved, tools without an entry marked _New_, blocked tools as rows of
  their own. Otherwise the step opens on the preset the governance mode picks:
  _Allow all_ on a platform known to be trusted, _Recommended_ when governed or
  unknown (with a note; never _Allow all_ on a guess). A create's preset is
  stored as its rule alone, so such a connector opens on that preset (Ask →
  _Recommended_, Allow → _Allow all_) expanded against the listed tools; a
  stored `Block` rule is kept, never loosened.
- **Governance mode**: `governance` on `core_mcpserver_list` (muster-backend's
  `/servers`), read by `governanceModeOf`
  (`plugins/muster/src/lib/governanceMode.ts`), else `/server-info`; an older
  muster reports none (unknown).
- **Create**: `core_mcpserver_create` carries the mode's `preset` where its
  input schema declares one.
- **Stale saves**: _Done_ re-reads the settings (`core_mcpserver_list`, or
  connector-manager's `get_connector`) first; if another admin changed them it
  writes nothing, shows the current settings under the person's changes and
  asks to press _Done_ again. The save sends muster's `expectedGeneration`
  where supported. For connector-manager it sends the etag from that read as
  `etag` if the tool's input schema lists it, falling back to `ifMatch` only
  if declared. Both
  `conflict` and `precondition_failed` show the same warning.
- **Degraded**: without a `core_mcpserver_set_approval` taking `approval` the
  step is read-only. With `source: unavailable` it says muster reports every
  tool as Ask and _Done_ saves nothing. With `approval.unavailable` (muster's
  reason: no shared storage, no browser sign-in, no public URL) a warning names
  the reason; calls to tools that ask are refused until it is fixed.
- **Tools tab**: each tool's setting badge, its source ("Set for this tool",
  "Connector's rule"), _New_, an _Approval_ filter and blocked tools (from
  `spec.approval`). _Allowed for: agent (by person)_ lists agents that may skip
  an Ask, from agent-manager's `list_approval_grants` with the server key and no
  namespace; unreadable namespaces or a failed read say agents may be allowed
  without being named, never "nobody". A connector not reviewed says once what
  every tool does meanwhile (_Allow — not reviewed_, _Ask — not reviewed_), with
  _Review tool settings_ unless connector-manager says the person may not
  change it, or a pointer to `spec.approval` in Git for GitOps connectors.

#### An agent's tool approval

Where agent-manager takes approval settings (its `create_agent` schema declares
`tools`), an agent's tools carry settings too (`lib/agentApproval.ts`); hidden
for an older agent-manager or muster, or a chart without `approvalSettings`.
muster decides; the portal composes the list, reads muster's report and writes
through agent-manager.

- **Tools step, _How it asks_** (`AgentApprovalSettings`): options for the list's
  default, each whole connector (`server:` entries) and each tool, showing what
  applies now (`filter_tools` with `agentTools`, `useAgentApprovalReport`).
  _Allow_ over a connector's _Ask_ is disabled only for an agent applied from
  Git; whether the person may grant it is agent-manager's answer, in its
  approval preview on the review step (`validate_agent` with `approval`) or,
  without the preview, in the save. The portal does not read muster's
  `connectorAdmin`. A built-in or governance _Ask_ is never liftable. A setting
  on a tool a connector entry covers is written as its own `tool:` entry.
- **Create**: `create_agent` with `tools` and `default` (Ask or Block), never
  `toolset`; exceptions (`Allow` over `Ask`, an allowing default) follow with
  `set_agent_approval`, and a refusal is reported as created without them. No
  pull request for such an agent.
- **Edit**: `update_agent`, `update_agent_access`, then `set_agent_approval`.
  Every save drops the exceptions of connectors the saver is no admin of;
  agent-manager's dry run (`dropped`) says so on the review first. In mode
  `commit` each tool opens its own pull request.
- **Agent page**: Tools tab approval column and summary, Overview one-liner,
  from `get_agent`.
- **`get_agent`**: `tools` stays the kagent bindings; settings come from
  `TOOL_LIST_FIELD` (`toolSettings`) beside `defaultApproval`, `grants` (with
  the `tools` they cover, forwarded to muster), `approvalSettings`,
  `approvalEnforced` and `generation`. `approvalEnforcement: not-enforced`
  warns, `pending` says settings apply after rollout, `unsupported` (older chart
  in the namespace) refuses settings.
- **Stale and partial saves**: every write carries `expectedGeneration`; the
  review re-reads first and writes nothing when list, default, grants or
  generation moved (agent-manager's `conflict` reads the same). Partial saves
  say what landed; `sessionsUpdated: false` or `warnings` keeps the review open.
  With unknown schema support an agent with settings is not saved.

### Credentials

`/customize/credentials` shows one row per installation, namespace, Kubernetes
Secret name and key name. It lists references from the platform and from the
own and public namespaces of organizations where the signed-in person is a
member. Models come from the existing Kubernetes ModelConfig reads. Network
policies are kagent EgressPolicies read through agent-manager's
`list_egress_policies` MCP tool. Connectors has a separate view for sign-in.
Connector key inventory and replacement are tracked in issue #39284.

The list reads resource references without fetching Secret values. Reference
status comes from current ModelConfig `ResolvedRefs` conditions. Egress-only
references are unconfirmed. **Model references found** means the model
controller found the referenced resources. The provider checks the key when
the model is used. Replace credential uses agent-manager's
`replace_organization_credential` tool where the person can update Secrets,
and opens credential-api using MCP URL-mode elicitation. The credential page
shows the consumers and keys involved in the Secret replacement.

When adding an organization model, the **API key** picker offers a new key
or a key used by a model with resolved references for the same provider in
the selected namespace. A new key uses the credential page.

### Network policies

`/customize/netpolicies` (`CustomizeNetworkPoliciesPanel`) lists the network
policies, kagent EgressPolicies: the origins an agent that picks one may
reach besides its own, and the credential header the egress gateway adds to
a request for an origin. `useNetworkPolicies` reads them through
agent-manager's `list_egress_policies` as the person, one call per namespace
(the tool takes one namespace and offers no wider read): on each installation
in scope whose agent-manager serves organizations and announces the
`egressPolicies` capability, the platform's namespace (`get_info`'s
`namespaces.default`) and, for each organization `list_organizations` lists
the person in, its namespace and its public namespace. The reads share their
cache with the New agent form's EgressPolicy picker.

Each row has the policy's **Name**, its **Owner** (Platform or the
organization's display name, with **Public** for the public namespace), its
**Origins**, each with "adds <header>" where the gateway adds a credential,
the **Environment** when more than one installation answered, and **Replace
credential**, one per credential Secret and key, on a policy of an
organization's own or public namespace, to a person who may update its Secrets (the
SelfSubjectAccessReview `useModelKeyAccess` asks), except while the
organization is Pending erase or Erasing. It asks for the new value as a
model's Replace key does. The **Owner** filter works as the Connectors
list's: `?owner=<namespace>` (several comma-separated, `-` for the platform),
a pick a new history entry, shown only where there is more than one owner.
Switching the Environment to All keeps the owners picked; switching to one
installation keeps those that are there. The Environment control describes
kagent's installations, as on Models. A Replace open when the organization
turns Pending erase or Erasing closes.

Organization admins can add and edit policies in private and public
organization namespaces. The form sends the entire origin list and keeps
each existing header, prefix, Secret name and key unless the admin changes
them. Editing is available on installations where agent-manager checks the
original list against the target and refuses stale edits. A new credential
is entered on the credential-api page. Changes to a GitOps-managed
organization open a pull request, and the form shows its link.

A namespace whose read failed is named in a warning with Check again, and
the rest is listed. An installation whose agent-manager lacks the
`egressPolicies` capability says it does not support network policies; one
whose agent-manager could not be read says so; one whose organizations could
not be read says that of the organizations, while its platform policies are
listed. Where nothing could be read (muster's list of environments, or every
installation), "Could not read the network policies" says why, names the
installations without the capability, and offers Check again. "No network
policies" shows only when every read answered.

#### Blocked outgoing connections

`/customize/netpolicies/blocked` (`BlockedConnectionsPage`) lists the
destinations the egress gateway refused to agents, to help decide what to
allow. It reads `agentgateway_atenet_egress_refusals_total` from Mimir as the
signed-in person (`useEgressBlocks`), one range query per kagent installation
in scope whose Mimir is on, for everything that query can read there. The
person's token is all Mimir checks, so the scope is every agent namespace on
the installation, not only the person's own.

The counter is read per gateway pod (`sum by (pod, …)`) and each series' rises
are added up by `readEgressRefusals`, the reader the session page uses, so a
pod that restarts (its counter starts again at zero) is not counted twice.
The range query reads `last_over_time(…[<step>])` at points a step apart,
ending now, so every sample up to now is seen whatever Mimir's lookback; an
instant query reads each series' count at the window's start
(`last_over_time(…[1d] @ <start>)`), so only its rises after count even when
the start has no sample. A series with no sample in the day before the window
counts whole, as one born in it. Last seen is dated by a second range query
a minute a step over the coarse step before each series' newest rise
(`lastRisePoints`, `fineRanges`, four at a time per installation): it is the
fine point before the rise less a minute, so never later than the refusal and
at most about two minutes earlier, in every window. The read is cached per window and step,
and a new window shows loading until it answers; a read that fails is named
with Check again. **Time range** is 24 hours, 7 days (the default, left out
of the address) or 30 days (`?window=24h|7d|30d`); the gateway's series bound
and Mimir's retention set what older data there is.

One row per destination and installation, most attempts first: the
**Destination** (the origin as an egress setting writes it, `scheme://host:port`
for raw TCP, "Unnamed host" with its scheme where the gateway folded the host
into `host="other"`), the **Environment**, **Attempts** in the window,
**Agents** (named from the person's own sessions, "Not known" when none of
theirs met it), **Sessions** (every session actor that met it), **Last
seen** and **Can be allowed** ("Yes" for HTTP(S), "No, not HTTP" for raw
TCP, "Host not named" for a folded host). Attempts, Sessions and Last seen
sort high to low, newest first, on their first click; the other columns A
to Z. A row links to its destination page; there is no expandable row.

`/customize/netpolicies/blocked/:installation/:scheme/:host/:port`
(`BlockedDestinationPage`, `-` for a folded host and its port) reads its one
installation, kagent's sessions there that are the person's own, and, best
effort, which agent every session there runs (`GET
/kagent/session-agents`: `ListSessions` with `all_creators`, which kagent
allows only to a person its authorizer grants `get` on the
`SessionAllCreators` pseudo-resource, a SubjectAccessReview in
`kubernetes` mode; the backend returns no more than each session's id and
agent). It lists the agents of the sessions, by display name
(`ui.giantswarm.io/display-name`, through `useSessionAgentIndex`), each with
the remedy the session page's alert gives (`useEgressRemedy`, read only
here and only where `remedyNeedsAgent`), and the sessions: the person's own
by title, linked; someone else's, where its agent is one the person can
list, by its session id, its agent and "Not yours", not linked. The rest are
counted with their namespaces ("1 other session in … was refused it 4 times. It isn't yours, so it isn't
named."; without "other", in that one sentence, where no session is named), as are
attempts from an actor the gateway folded (`ate_actor_name="other"`). Where
kagent refuses `all_creators`, the read fails or the installation does not
answer, every session that is not the person's is counted that way, with no
alert. "Not yours" and "isn't yours" are said only where the person's own list
was read whole (`listSessionsIfComplete`); where it failed or was cut short,
a session is shown by its id and agent without saying whose it is, and the
rest are counted as "… and aren't named". A failed fine read for Last seen
keeps the coarse date, a lower bound, and never marks the installation
unread; an installation is either read (it has data of the window, even
where a later refetch failed) or failed, never neither.

The installations read are kagent's that the backend reports reachable, in
scope, with metrics on; which ones run kagent is backend config the
frontend only sees through that list. One it reports unreachable is named
"Could not read the blocked connections on <installation>: Its agents are
not reachable from this portal.", never counted as none, and a failed list
says "Could not read which environments run agents" with Check again. The
notice on Network policies (`BlockedConnectionsNotice`) is a neutral row
linking to the list, the same `EntryCard` as Model hosting on Customize ›
Models, not an alert. It counts only what was read: "… on meadow and fennel in the last 30
days. Could not check tarragon for blocked connections.", only the second
sentence where the read ones refused nothing, and nothing where nothing
could be read.

Where no installation in scope has metrics, the list shows only the alert
naming them; a destination's page on an installation without metrics, or one
whose agents the portal cannot reach, says it could not be read, never
"Nothing blocked here".

On `/customize/netpolicies`, `BlockedConnectionsNotice` reads the last 30
days without sessions and, only when something was refused, says how many
destinations and links to the list for 30 days. A read that fails is named
with Check again on the list; on the notice it shows nothing.

### Models

Models are kagent ModelConfigs. Customize › Models lists every one in scope,
by model: its owner (the platform, an organization, or a namespace that is no
organization), its provider as the form names it, its environment, how many
agents use it and its state, the defaults marked **Default**. It filters by
owner, provider, status and use (In use, Not used). **Add a model** supports
OpenAI-compatible endpoints, Anthropic, Gemini and Ollama; the API key is
optional and write-only. Where the installation runs model-manager, the
**Model hosting** row above the search leads to running models, GPU capacity
and the model cache.

### Toolchains

Toolchains are the toolchain-manager's, over muster as the person, on
installations that run it. The tab (`/customize/toolchains`) lists the
toolchains the sources publish in one table, a row per toolchain per
installation, each with its versions and its newest version's tools, and an
Environment column where more than one installation is in scope. Under it,
**Sources** lists each source repository once, with the environments it is
configured on and its state on each (offered, waiting for approval, or its
toolchains can't be read there), and **Add source**, which asks for the
environment where there are several. A toolchain's page
(`/customize/toolchains/<installation>/<name>`) shows per version its tools,
Harnesses, pinned packages and binaries, egress and Dockerfile. **New
toolchain** (`/customize/toolchains/new`) writes a Dockerfile from picked
Alpine packages, opens it as the person's pull request in a source and follows
its build to the published image.

The New session dialog offers the session's toolchains beside the workspace,
preset to the agent's defaults (its
`agent-platform.giantswarm.io/default-toolchains` annotation); a toolchain
added, removed or set to another version reaches `start_session`.
Once the person changes them, their choice (an explicit none too) stays
while they switch agents, until "Use the agent's defaults" in the picker; an
agent on another installation gets the picks that installation lists, and
a line under the box names the ones it leaves out; they stay in the choice
and apply again where they are listed. Where the installation's toolchains
cannot be read, or it lists none, the agent's defaults apply and the line
says so. A Start pressed while the installation's toolchains are read waits
for them. Before any change, the picker follows each agent's defaults. agent-manager mounts toolchains from one
toolchain repository, so a toolchain from an added source is refused at
start until it does more.

### Workflows

Muster's workflows. The portal does not create, edit or delete them; agents
and Git do. A workflow's page splits into Overview, Run it, Usage (its run
statistics) and Details tabs; its ⋮ menu shows the Workflow CR as YAML and,
where Flux reconciles the workflow, where in Git to change it.

Overview draws the workflow's steps as a flow (a list at phone width), from
the Workflow CR alone. A forEach or parallel step is a group around its steps,
and a forEach inside a forEach is a group inside it, its steps numbered on
(step 1.2.3 is the third step of the loop that is step 1.2). Each loop says
how many items run at once: "up to 8 at once" or "one at a time" from its
`parallelism`, "in order" where the definition sets none, since muster then
runs them one after another. A tool step with `paginate` carries a
"Paginated, up to N pages" marker (`maxPages`, 10 where unset), and a step
with `jq` (a tool step, or a forEach that reshapes its iterations' records) a
"jq transform" marker; a step's details say what both do, and its technical
information shows `maxPages` and the jq program as written, line breaks kept,
in a block that scrolls sideways rather than widening the page. Step fields
the page does not know are left out.

The page header and the Workflows list give a workflow's size from its steps
at every depth: "3 steps" for a plain list, and with loops or parallel groups
the tool steps they hold and the groups, as in "8 tool steps in 2 nested
loops" or "5 tool steps, 1 loop" (some of them outside the loop). The cleanup
steps (`onFailure`) are not counted.

The Workflows list and a workflow's page say what a workflow does in the same
badges a tool has: Reads or Changes things. muster marks a workflow read-only
only when every tool its steps can reach is, so Reads holds for all its steps;
a workflow muster lists without that mark shows Changes things. Without a muster
session, or where muster offers the person no tool for the workflow, no badge is
shown. On a workflow, the badge's
tooltip says so ("Every step only reads." or "At least one step can change
things."), on hover, keyboard focus or a tap; a tool's badge has none.

Run it (`/customize/workflows/<installation>/<name>/run`) runs the
workflow as a tool's page runs a tool: muster exposes each workflow as the
tool `workflow_<name>`, and the tab shows that tool's input form and result,
and remembers the last inputs per installation, shared with the tool's own
page. The note beside Run says "Runs as you." when every step calls a
connector that acts with the person's identity, and "Nothing is changed." for
a workflow muster marks read-only. Connectors the steps call that wait for the
person's sign-in are named above the form, with their Sign in, because muster
refuses the run until then. The tab shows no form without a muster session (it
asks for one), on an installation without an `authProvider` (the portal
refuses runs there, since they would act as muster's shared identity), or
where muster lists no `workflow_<name>` tool for the person. A run, whether it
succeeds or fails, refreshes that workflow's run records: Usage, the last run
on Overview and the Customize list.

While a run is in flight, leaving the tab asks first, because its result shows
only there; muster finishes the run either way. The question covers the
page's tabs, clicks on links to other addresses (breadcrumbs, the rail, links
in the page) and, through the browser's own prompt, a reload or a closed tab.
The browser's Back, the command palette and navigation that code starts are
not held: the app's router has no navigation blocker.

### Workspaces

A workspace is the repositories agent sessions work on, kept by
workspace-manager. Each source is one owner on one provider instance and
selects repositories by name, by language and topic filters, or both. Its
exclusions are repository names, exact and compared without case, never
patterns. They follow workspace-manager's `provider.Select`: an exclusion
drops a repository whatever selects it, a pick by name included, and the
manager keeps an exclusion that names no selected repository (it leaves
nothing out until a filter selects that name).

Creating a workspace takes any name, such as "My workspace", and fills in the
technical name from it (`my-workspace`: lowercase letters, digits and dashes,
at most 40 characters, with `slugify` as on agent and model creation), named in
the field's description. The technical name is the workspace's name in
workspace-manager, which stores no other. A technical name of the person's own
goes under **Advanced options**; from then on the name no longer changes it,
until it is cleared. A name with no Latin letter or digit leaves it empty, and
saving opens Advanced options on it.

The editor (`/customize/workspaces/new`, `…/<installation>/<organization>/<name>/edit`)
shows a source's exclusions under **Exclusions**: each a tag to remove, what
they leave out now, and a field that offers the repositories the source
selects now and takes a typed name too. The field reads that selection
(`preview_workspace` with the source alone, searched as typed) only while its
list is open, and says a typed name is not selected only from a fresh answer
for that search with every match on its page. Unticking a filter match in the
repository table excludes it as well.

The source's count is the draft's own where it can be: without filters, the
picks by name less the excluded ones, each name once. With filters only the
manager knows which matches an exclusion drops, so the count comes from a
preview: the draft's own when the source is its only one, else a preview of
the source alone while the source is open. It says "counting…" until the
answer is in, and "total not known" when the preview fails or cannot run (the
source's provider instance is not connected or not configured), rather than
subtracting exclusions that may match nothing. The "by filter" part is left
out for topics that must all match, since `list_repositories` filters topics
as "any of" and cannot count them. The preview's "n excluded" is the manager's
count of repositories the exclusions left out.

The Workspaces tab has no Sources column: its Repositories column gives the
last synchronization's count, and the sources in full are on the workspace's
page.

## Usage

`/usage` reports over 7, 30 (the default) or 90 days, or over one calendar
month: the Time range select offers this month so far and the two before it
(`?window=2026-10`; the installations keep about three months of metrics). A
past month is its exact UTC days, evaluated at its end, with the change
against the month before; the current month is month-to-date, with no change
shown yet.

- **Overview** — platform health and trends from the LLM gateway.
- **Cost** — spend from the gateway, by organization, agent and model. The
  **By organization** table has one row per organization whose agents the
  gateway recorded calls for, named as the Organization select names it (see
  below), with the namespace under the name where it is an organization's or
  two rows read the same, and Unattributed for calls the gateway placed in no
  namespace; each
  row carries its model calls, tokens, spend and share of spend. An
  organization's row also counts its public namespace (see "Public agents"),
  and reads "Private and public" before the namespace under its name. A row
  opens
  the same page narrowed to that organization. Narrowed to an organization
  with a public namespace, every figure is the organization's two lines
  together, and the **Private and public** table splits its spend into the
  private line (its organization namespace) and the public line (its public
  namespace, with the Public badge): model calls, tokens, spend and each
  line's share of the organization's spend. In a calendar month, Cost
  also shows a **By person** table: spend, tokens and share of spend by the
  gateway's `user` label, the person the runtime ran the turn for (an email),
  with the calls it named nobody for as "No person recorded" (the Claude
  harness sends no person, and an environment may switch the label off).
  Narrowed to an organization with a public namespace, there is one such
  table for each line, **Private line by person** and **Public line by
  person**. One organization, one month, by agent and by person is the
  chargeback view.
- **Connectors** — every caller's tool calls from muster's metrics. Only where
  the muster plugin is registered. Each connector in its table links to that
  connector's Usage tab on the selected installation and window; an instance
  of a family links to the family's, which lists each instance, and a server
  no connector page shows (one since removed) is not linked.
- **Your sessions** — the person's own usage from their kagent sessions,
  limited to kagent's window (`agentPlatform.kagent.sessionUsage.windowDays`,
  30 days by default); wider ranges and the calendar months are disabled
  options there, each saying why, and a month a link names there reads as the
  default 30 days, as it does on Connectors. Its cost is the
  gateway's price for the person's own model calls, in total and per agent —
  every call made as them, in these sessions or not. Where that cannot be read,
  it shows an estimate labelled **Est. cost**, and its tooltip says why.

Overview and Cost cover everyone's traffic and need the installation's metrics
(see the configuration page); without them, Overview and Cost say so and still
show the person's own session figures.

**Organization.** The scope bar's Organization select, shown on Overview and
Cost from two organizations on, narrows every gateway figure to one
organization's agents, by the namespace they run in (the gateway's
`agent_namespace` label), and its public namespace's: the organization is the
cost centre of both. It travels in the URL as `?organization=<namespace>`
and is left out for every organization. Its options are the namespaces the
gateway recorded calls for in the window, so a removed organization keeps its
spend, plus the namespaces the roster's agents run in; a deep link to any other
namespace is kept as the selection. A removed organization's namespace stays an
option, after the current ones, with **Removed: this namespace no longer
exists** under it: the cluster no longer has it, as kube-state-metrics'
`kube_namespace_created` of the last hour reports the namespaces, and nothing
else names it as current (the platform's namespace, an organization or public
namespace the installation's `list_organizations` names, a namespace an agent
of the roster runs in). A selection the window has no calls of is judged the
same way. Where that read fails before its first answer, reports nothing, or
names neither an offered nor a current namespace (another cluster's), no
option is marked. The options wait for it,
as for the organizations, so none is marked after it showed. An option reads as every Organization
label in the portal does (`tenantOf`; the Cost and Overview captions, the By
organization rows and the sessions list's Organization filter alike): the
organization's name, `None` for the platform, a Giant Swarm organization's
name for its `org-<name>` namespace (`the marian organization` in a caption),
and any other namespace as it is. Where two read the same (`org-team-x` and
`team-x`), the namespace is under the name, or beside it in the sessions
filter; the URL keeps the namespace.
The select keeps one width and cuts a long name short with an ellipsis, so it
never widens the header's row of controls: the whole name is in a tooltip on
hover and keyboard focus while it is cut short, and in the open list, which
wraps a name too wide for the screen. Error rate, Rate limited and the
unpriced-models warning cannot follow the scope, because their metrics carry
no organization: narrowed, they say they are every organization's. The Cost
caption says whose spend the page shows and for whom: every organization's, for everyone who can read the
environment's metrics. The portal adds no access check of its own: who may
read an installation's metrics is the observability platform's decision
(agent-permissions plan, D8 T1).

Each installation's metrics start on a different day. When the selected range
reaches back further than the records, Overview, Cost and Connectors say since
when calls were recorded and how many of the range's days that covers;
otherwise they say nothing. Cost shows the change against the previous range
only when the records reach back before it.

## Platform

`/platform` (`PlatformPage` in the app's `agentShell` module) lists what the
portal reads of the platform, behind `gs.features.platformSection.enabled`
(off by default; see [Agent Platform configuration](agent-platform-configuration.md#the-platform-section-gsfeaturesplatformsection)).
Without it there is no route and no rail item. It has two tabs, Clusters
and Environments. Clusters (`/platform/clusters`, the bare path redirects there), is
`PlatformClustersPanel` from the gs plugin: every Cluster API cluster of every
environment the person can read and has not switched off, read by the classic
list's `ClustersDataProvider`. Search, then Environment, Organization, Status
and Release dropdowns, a column picker at the end of the filter bar (Name
always; Status, Environment, Organization, Release, Workers and Created by
default; Provider, Region, Account, Service priority and Cluster app on
request, kept per browser), and headers that sort. Release carries the
Kubernetes minor version, marked EOL past its end of life
(`gs.kubernetesVersions`). Environments whose clusters could not be read are named in the
shared `UnreachableInstallationsAlert` once every environment has answered,
with Try again, and Sign in again where a sign-in expired. With no cluster to
show, a failure is the list's answer (a danger card with Try again), as are a
failed read of the environments themselves and an ended session: the page
says "No clusters yet" only once every environment answered without a
failure. A column whose related read failed on an environment (control
planes, provider clusters, identities) shows a dash that names the failure on
hover and focus. Each row opens
its cluster's page: its name is the link (one tab stop per row), and a click
anywhere else on the row opens it too. Back from a cluster's page, by the
browser or a link, the list is as it was left (search, filters, sort, and
paged to the row opened) without reading the clusters again. At phone width the list stacks: name and state, then
environment, organization and release. An address with
`?environment=<installation>` (an environment's page links there) opens the
list with that environment picked in the Environment dropdown, and the
parameter is taken off the address. The classic `/clusters` and
`/installations` pages are unchanged.

Environments (`/platform/environments`, `PlatformEnvironmentsPanel` from the
gs plugin) lists every installation of `gs.installations`, in its order, as
one `EntryCard` each (the shared entry row of ui-react): its name, then a line
with its provider in customer words (`capa` is AWS, `capz` Azure, `capv`
vSphere, `cloud-director` Cloud Director), its region, the management cluster's
Kubernetes version and whether the Agent Platform is available there. It
never reads the catalog: the catalog's installations list every customer.
An installation the person cannot reach is listed too, its failed reads
named in the Installations page's short words ("Timed out", "Access
forbidden", "Not signed in", …), the error's text on hover. The row opens the
environment's page, `/platform/environments/<installation>`
(`PlatformEnvironmentPage`, at the app's `platformEnvironmentRouteRef`): one
`FactList` of Provider, Region, Base domain, Kubernetes version, Agent
Platform, Grafana (`https://grafana.<installation>.<baseDomain>`, where a base
domain is configured) and Clusters (the Clusters tab narrowed to the
environment). A value the configuration does not give is a dash saying "Not
configured in this portal"; an installation the portal does not know says
"Environment not found", with a way back.

- The Kubernetes version is the Installations page's read
  (`useManagementClusterVersions`, `GET /api/gs/installations/versions` with
  the browser as fallback), as the person, without the release: customers
  cannot read the management cluster's `Cluster` in `org-giantswarm`, so the
  browser does not list it (`withRelease: false`).
- The Agent Platform's status is agent-manager's presence in the
  installation's muster, as the person (`useMusterServerAvailability`, the
  read the agent pages decide by): Available where muster lists it, Not
  available where it answered without it or where the installation inventory
  says the installation runs no muster, Not available from this portal where
  the portal reaches muster only under a shared identity or has no muster
  plugin, and Couldn't check with the reason where the read failed. It does
  not read giantswarm-platform-manager, which needs the person's GitHub access
  to Giant Swarm's repositories.
- Left out on purpose: the pipeline (Giant Swarm's rollout order, which means
  nothing a customer can act on), the release, the customer, the contact
  team, the custom CA, the escalation matrix, the staff-only links and every
  capability action of the classic installation page.

**Create cluster** sits in the list's header, by the classic Clusters page's
rule: where an environment's muster registers a cluster-manager that offers
`create_cluster`, and disabled, saying why, where cluster-manager is listed
only on environments whose muster has no per-user sign-in. It opens
`/platform/clusters/new` (`CreateClusterPage` from the cluster-manager plugin,
at the app's `platformNewClusterRouteRef`), a wizard built like New agent:
Details, the classic dialog's form with its installation picker labelled
Environment, shown even for one and with nothing preselected, and Review
(`/platform/clusters/new/review`): a sentence on the cluster, the objects it
creates one per row (a green check for a create, a marker of its own for any
other action), both modes' dry runs with their notes and the pull request's
files, and the manifests as one YAML document folded under Technical
details. The form names the providers (AWS, EKS, Azure, …, from
`providerLabels.ts`) and offers only the releases `create_cluster` creates and only the providers with at least one of them (`offeredProviders`; where none is left, a warning says why in `list_releases`' notes), with a link to the chosen release's notes in giantswarm/releases (`releaseNotesUrl`). While `list_releases` is read, a loading line stands in for Provider and Release; a failed read says so with Try again; before an environment is chosen, both are disabled.
A Deploy lands on the new cluster's page, which says it is being created,
without Try again; a Commit stays on the review with the pull request and Back to
clusters. Where neither dry run passed, the review says it could not create
the cluster and the notes say why. Deploy and Commit write what the review
checked, whatever the form says since; while one runs, the review cannot be
left for Details, and going back to Details afterwards starts another
cluster. cluster-manager's reads are never kept in a persisted query cache.
The classic dialog and this page share the form (`useCreateClusterForm`); the
dialog keeps its Installation label, preselected, and its manifests in the
open, one file each.

A cluster's page, `/platform/clusters/<installation>/<namespace>/<name>`
(`PlatformClusterPage` from the gs plugin, at the app's
`platformClusterRouteRef`), reads the cluster as the classic cluster page does
(`ClusterProvider`). Its header has the state under the name, a sentence on
its type, organization and environment, and a ⋯ menu with Copy login command
(where a command can be built) and View manifest. Beside the content, the tool
links of `gs.clusterDetails.resources` as tiles, then the facts: Environment
(linked to the management cluster's page for a workload cluster),
Organization, Provider with its region, Account (in groups of four, linked to
the AWS console), Workers and Created. The facts column belongs to Overview;
the other tabs take the page's width.

It has five tabs so far, Overview, Node pools, Gateways where the
installation has Mimir, RBAC for a management cluster and, for Giant Swarm
staff (`useCurrentUser`), SSH access; any other tab redirects to Overview,
and so does Gateways without Mimir (`mimirEnabled: false`), RBAC for a
workload cluster and SSH access for a person known not to be staff. While the
cluster is read, the strip has no RBAC tab and nothing redirects: RBAC
appears once the read says the cluster is a management one
(`isManagementCluster`). Gateways appears the same way once the
installations' configuration says there is Mimir (`useMimirAvailable`). While whether the person is staff is being
read, SSH access shows its loading state; where it could not be read (no
installation token), the tab stays. Overview (the bare path) is a column of panels:

- Release: the cluster's release, linked to its release notes (the GitHub
  release of giantswarm/releases tagged `<provider>/v<version>`), the
  Kubernetes version with its end of life (`gs.kubernetesVersions`), and the
  newest active release of the cluster's provider where it is newer, read from
  the installation's Release resources.
- Labels and annotations: what `gs.friendlyLabels` and `gs.friendlyAnnotations`
  name, as key and value chips in their configured colours, and the
  cluster's description. Left out when there is none.
- GitOps delivery, for a cluster whose App or HelmRelease a Flux Kustomization
  applies: the Kustomization, its last apply and revision, and the repository
  and branch it reads.
- Work with the cluster: the classic access section's `kubectl gs login`
  command where the installation's base domain is known, and for Giant Swarm
  staff (`gs.adminGroups`) the `tsh kube login` command with the one-time tsh
  setup. Left out when there is neither.
- Technical details, a fold-out: namespace, name, cluster app, API endpoint,
  control plane, what installs the cluster, and every label and annotation.

Node pools (`/node-pools`, its count on the tab) reads the pools as the
classic cluster page does: an AWS cluster's MachinePools with the
AWSMachinePool (an Auto Scaling group, "Machine pool") or
KarpenterMachinePool ("Karpenter") each points at, and an Azure cluster's
MachineDeployments with their AzureMachineTemplates ("Machine pool"). Other
providers get "Node pools of <provider> clusters aren't shown here yet." The
table has a row per pool: the name, a button that selects the pool, with its
kind; nodes ready ("6 of 6", or "6 ready" for Karpenter); the machines (the
instance type or VM size with its CPU and memory, or "Mixed" with the
capacity types Karpenter may pick); the zones (a Karpenter pool's zone
requirement, "Any except C" for a `NotIn` one, else "Any"); scaling ("Between
3 and 10 nodes" from an Auto Scaling group or the cluster-autoscaler's
annotations on an Azure MachineDeployment, "3 nodes" for a fixed size, or "As
needed, up to 48 CPU · 192 GiB" from the Karpenter limits); and its age. A
pool short of nodes has an amber dot. The tab's count shows once the pools
are read, and not where a read failed. Narrower, Zones
and Created move under the machines and the kind; at phone width the rows
stack.

The selected pool is `?name=<pool>`, as on the classic page, so a reload or a
shared link shows the same pool; an unknown name selects none. Without a
selection, the table and a hint. With one, for a machine pool, "Nodes in
<pool>": its nodes from Mimir (`useMimirNodePoolNodes`), each with ready
(the conditions as hover text where it is not), machine, zone, CPU and memory
requests and running pods as bars with their values (the figures against
allocatable as hover text), and age. A Karpenter pool has no node table.
Then "Technical details of <pool>", open: for a machine pool its instance
shape, scaling and resources; for a Karpenter pool what runs now, the
provisioning envelope, lifecycle and disruption, and the node template (the
classic page's cards, with Karpenter's metrics from Mimir).

Gateways (`/gateways`) shows what the classic Gateways tab shows, from the
same Mimir metrics and helpers (`useMimirGatewayTopology`,
`useMimirGatewayPolicies`), one Gateway at a time. A table has a row per
Gateway, failing ones first: the name, a button that selects it, with its
namespace; one status ("Programmed", or the failing condition named, "Not
programmed", with its reason under it); and how many listeners, routes
(with how many fail) and policies it has. The selected Gateway is
`?gateway=<namespace>/<name>`, the first by default and for a name the
cluster does not have. Under the table, the selected Gateway's name, its
namespace and class, then three tables: its listeners (name, protocol and
port, hostname, attached routes); its HTTP routes, a row per route and
parent on this Gateway (the route with its namespace and the policies that
target it as chips, hostnames linked, backends with a split's weight, the
listener, one status: "Accepted", or "Not accepted" or "Refs not resolved"
with the reason); and its Envoy Gateway policies (the policy, its kind, what
it applies to, its status on this Gateway). A policy belongs to a Gateway
when an ancestor in its status is that Gateway or it targets the Gateway or
one of its routes. What no Gateway takes, a route attached through a
ListenerSet (no metric names a ListenerSet's Gateway), a route without a
parent, a policy whose targets are selected by labels or don't exist, is
listed in a last section, "Not attached to a gateway", only when there is
any. The classic tab's notices say what older bundles don't export. A
finder above the table, "Find a gateway by hostname, route or policy",
matches a case-insensitive substring of a Gateway's name, its routes' names,
namespaces, hostnames and backends, and its policies' names: it lists only
the Gateways it finds something on, each with a line saying what
("Hostname: … (route …)"), keeps the selected Gateway while it finds something on it and selects the first otherwise, and marks the matching route and policy rows, those of the last section too, in every layout. With no match, the table says so and nothing shows below it but the last section. Route counts count a route once per Gateway, however many of its parents are on it; a policy count the portal could not read shows as "—". Every cell is at the top of
its row; narrower, columns move under the name of each row; at phone width
the rows stack.

RBAC (`/rbac`) is the classic cluster page's RBAC tab in the shell's style:
who can do what in the management cluster, read from the installation's
RoleBindings and ClusterRoleBindings and grouped by subject with the classic
tab's `utils` (`buildRbacSubjectRows`). Under a sentence on what it shows,
"Access grants (n subjects)" and a "Show system subjects (n)" switch, off at
first (a system subject has a `system:` name or a `kube-` namespace), then a
table with a row per subject: the subject (a service account with its
namespace), a button that opens the row to its bindings ("RoleBinding X in
namespace Y grants ClusterRole Z"); its kind; its roles as chips; and where
they apply ("Cluster-wide" and the namespaces), every cell at the top of
its row. A search field above it (as on the clusters list, held while the
tab is open) finds subjects by a case-insensitive substring of what their
rows show (the subject with its namespace, kind, roles, scope) or of their
bindings' names and namespaces, among the subjects the switch shows; a
subject found only through a binding opens, with what was found marked.
Where only system subjects the switch hides match, the empty state says how
many and offers to show them. Narrower, the kind moves
under the subject; at phone width the rows stack, with the roles and, opened,
the bindings under each. Nothing to list, a failed read (reading role
bindings needs cluster-wide read access) and only system subjects each say
so.

SSH access (`/ssh-access`) is the classic cluster page's SSH access tab in
the shell's style: a sentence on choosing a node, then the Teleport commands
for the control plane nodes, the worker nodes and, as an example, a specific
node, each in a code block with a copy button, and a link to the cluster's
nodes in Teleport's resources UI. The commands come from the classic tab's
`utils`.

A cluster being deleted says so and follows the deletion. An environment the
portal does not know, a cluster the environment does not have, an environment
the portal cannot reach and a failed read (with its cause and Try again) each
get their own state, with a link back to the list. Where the Cluster resource
does not exist but its App or HelmRelease does, the page shows the installer's
status, as the classic page does: being created, failed to install, or being
deleted with the installer still finalizing. Only a failed install offers
Try again; the other two follow by themselves.

## Software

`/software` (`SoftwarePage` in the app's `agentShell` module) lists the apps the portal reads, behind `gs.features.softwareSection.enabled` (off by default; see [Agent Platform configuration](agent-platform-configuration.md#the-software-section-gsfeaturessoftwaresection)). Without it there is no route and no rail item; the item sits right below Platform (in the Profile menu on a phone). It has two tabs, Apps (`/software/apps`, the bare path redirects there) and Catalog (`/software/catalog`).

Apps is `SoftwareAppsPanel` from the gs plugin: the workloads the classic Deployments list (`/deployments`) shows, from the same sources, read by its `DeploymentsDataProvider` over every environment the person can read and has not switched off: Apps (`application.giantswarm.io`), Flux HelmReleases with the OCIRepositories their charts come from, the Deployments, StatefulSets and DaemonSets Mimir reports (merged into their App or HelmRelease where one installs them), and the catalog's components for the Component column. Search, then the classic list's filters as dropdowns: Environment (the classic installation picker), Cluster, Cluster type, Namespace, Kind, Status, Version, Component and Label. A column picker at the end of the filter bar (Name always; Status, Environment, Cluster, Namespace, Kind, Version and Updated by default, the classic list's but Component, so they fit a laptop's width; Component, Cluster type, Chart, Source and Replicas on request, kept per browser), and headers that sort. Status is the classic list's: Successful, Pending, Failed, and Suspended for a workload scaled to zero. Sorted by Status, what needs a look comes first: Failed, Pending, Suspended, then Successful (descending reverses it), ties by name, a row without a state last. Where an upgrade did not go through, Version adds the version tried under the current one ("Attempted 3.10.0"). The page is full width (`ShellPage`'s `width="full"`): no maximum, the gutters kept, so on a wide screen the filter bar and the table use the room (the dropdowns share the row, the search grows to 480px). Past 50 apps the list has pages, under it: the range and total ("51–100 of 412"), the page of how many, and first, previous, next and last page buttons (ui-react's `Pager`). The page is kept in the address as `?page=<n>`, so a reload or a shared link opens it, and a new search, filter or sort goes back to the first page. Rows do not open a page yet.

Catalog is `SoftwareCatalogPanel` from the gs plugin: the software catalog the classic `/catalog` shows, read through the catalog API as the signed-in person. The catalog backend filters, searches, sorts and pages it (`queryEntities` with an offset, 50 entities a page), so a catalog of thousands of entities never comes to the browser whole. It opens on Components, as the classic page does. Search matches the name, the title and a user's display name, as the classic search does. The classic page's filters are dropdowns: Kind, Type, Owner, Lifecycle, Tags and Namespace. Each dropdown's values and counts come from `getEntityFacets`, counted under the other dropdowns' picks. The counts are left out while a search is typed, because the catalog cannot count under a search. Columns: Name (the entity's name, its title under it) always; Kind (left out while one kind is picked), Type, Owner, Lifecycle and Description by default; Tags and Namespace on request, kept per browser. Every column but Description and Tags sorts, on the server, ties by name. The whole view is kept in the address, so a reload or a shared link opens it: `?q=` the search, a parameter per dropdown (`?tags=go&tags=helm`; `?kind=all` for every kind, no `kind` for Components), `?sort=<column>` with `&order=desc`, and `?page=`. A new search, filter or sort goes back to the first page. A failed read is an error with Try again; dropdown values that could not be read are a warning above the list, which is still shown; an empty catalog says so. The starred and "owned by me" filters of the classic page are not there yet. Rows do not open a page yet.
