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

Where skill-manager answers, the catalog leaves out the private repositories
the person cannot read. The Skills tab and the wizard's Skills step then say
that some are hidden, never which. If the person has not connected the Git host
yet, **Connect** opens skill-manager's sign-in for it and lists what it shows.
An agent fetches a private skill itself: from github.com with the
installation's credential, from any other host only with a credential of its
own, which the wizard warns about and cannot set.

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
`?tags=infrastructure`, `/internal` to `?tags=agent-platform&platform=show`.
muster's page shows its endpoint to copy for MCP clients.

muster and the `agent-platform` group are hidden at first: the menu beside
**Add connector** shows or hides them (`?platform=show`). While hidden they
are out of the filters, their tag included, and out of the counts, so
`?tags=agent-platform` alone lists nothing; their pages and links are
unchanged.

An agent's Overview says whether it can use the platform's tools: **On**
where `preset:agent-platform` (or `preset:full`) is selected without a Block
and no other entry sets a Block, **Off** where the preset is Blocked and no
other entry sets anything but a Block, or nothing selects a platform tool;
both only where agent-manager enforces the agent's settings on the selection
it renders, and new sessions run the agent's current revision.
Anything between says nothing: which tools stay depends on what the portal
does not resolve (which servers and tools an entry names, another preset's
members, a server's tools), and the Tools tab shows each tool. On an agent
chart 4.x agent, removing `preset:agent-platform` in the editor saves it with
a Block: the chart adds the preset to every list that does not name it.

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

Where connector-manager runs (see _Who writes them_ below), every connector
write goes through it as the person, at the connector's owner, never
through muster: the wizard's create with `create_connector` (the spec and the
governance mode's preset) at the _Owner_ the person picks, its edit and the
JSON edit with `update_connector` (the spec fields only, with the `etag` the
edit started from, so a change made since is refused, never overwritten);
tool settings with `set_connector_approval`; _Turn off_ and _Turn on_ with
`suspend_connector` (`suspended` false resumes), _Reconnect_ with
`restart_connector`, _Remove_ with `delete_connector`. Each write is sent once
and declares URL elicitation (MCP 2025-11-25): where muster asks the person to
approve it, the approval opens in the consent dialog and the write is sent
again with the answer. A connector whose `kustomization` (the Flux
Kustomization that applies it from git) connector-manager reports is turned
off, on or removed in mode `commit`: the dialog shows the pull request's link,
the page stays until it merges, it has no _Reconnect_, and the write reports no
analytics event. connector-manager takes no display name, tags or typed client
secret, so the wizard does not offer them there. A Platform server is not
written there: its Edit, tool settings and actions are off and say its settings
come from the platform's configuration. A refusal shows connector-manager's
own text.

Elsewhere an edit of a connector (_Save changes_, the JSON edit) uses muster's
split writes: the connection (type, URL, sign-in, client, headers, request
metadata) through `core_mcpserver_connect` first, the rest (description,
display name, tags, autoStart, timeout) through `core_mcpserver_update`, tool
approval only through `core_mcpserver_set_approval`. The split is read from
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

- **Who writes them** (`hooks/useConnectorWriter.ts`, `lib/connectorManager.ts`,
  `apis/ConnectorManagerClient.ts`, a method per connector-manager tool, as
  the agent-platform plugin's manager clients):
  connector-manager, where muster lists `x_connector-manager_get_connector` and
  its input schema declares `organization` (0.3.0 and later); else muster
  (`core_mcpserver_set_approval`, in its own namespace). connector-manager 0.2.x
  ignores `organization` and is not used. The writer is picked per
  installation, never after a refusal. A Platform server (label
  `agent-platform.giantswarm.io/tool-group`) is never sent to connector-manager;
  where connector-manager runs, nothing writes it from the portal.
- **The connector's owner**: one in muster's namespace or `public-agents` is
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
- **An organization's connector**: with connector-manager, Edit opens the
  wizard at `…/-/<namespace>/<connector>/edit[/sign-in|/test]` and saves at its
  owner, the tool settings with `set_connector_approval`. Without
  connector-manager its Edit and tool settings stay closed.
- **Owner and Visibility** (wizard step 1, a new connector, where
  connector-manager runs), as New agent and New model ask for them
  (`OwnerChoice`, `VisibilityField` and `withDistinctLabels` in ui-react): one
  **Owner** dropdown of the platform (**Platform**) and the organizations by
  display name from `list_organizations`, then, for an organization,
  **Visibility**: _Organization_ (its own connectors) or _Public_ (its public
  namespace). An owner or a visibility where `list_connectors` answers
  `permissions.createConnectors` false is not offered; one owner is always
  picked. connector-manager takes the pick as `organization` and `public`.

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
  owner through connector-manager), nothing on an unchanged reviewed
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
  `approvalEnforced`, `generation` and `etag`. `approvalEnforcement: not-enforced`
  warns, `pending` says settings apply after rollout, `unsupported` (older chart
  in the namespace) refuses settings.
- **Stale and partial saves**: every write carries the agent's `etag` as read
  (`agentPreconditionOf`), or `expectedGeneration` from an agent-manager that
  reports no `etag` (before giantswarm/agent-manager#705), never both; each
  chained write (`update_agent_access`, `set_agent_approval`) carries the one
  the write before returned, and is not sent when that answer names neither
  (a read then could already be someone else's save); in mode `commit` every
  proposal carries the read's, as a pull request leaves the release as it
  was. _Change Harness_ carries the version the detail page read when it
  opened, and _Update skills_ (one agent or many from a skill) the version
  of each agent it read; a stale one says the agent changed since it was
  opened, in the same words for a stale `etag` and a stale
  `expectedGeneration` (`agentWriteRefusalMessage`). Previews carry the
  read's version only where `validate_agent` declares it (agent-manager 4.x
  takes it on writes, not on the preview); a preview answering it stale as a
  violation (`valid: false`, no values) is the same conflict. The review
  re-reads first and writes nothing when
  list, default, grants, generation or etag moved (agent-manager's `conflict`
  for a stale `etag` or `expectedGeneration` reads the same). Partial saves
  say what landed; a proposal refused after earlier pull requests of the same
  change opened (`PartialProposalError`; any other failure, a sign-in
  included, carries them too: `openedBefore`) keeps those pull requests in
  sight, held by the wizard across its steps (`proposal`),
  locks the button against proposing them twice, says nothing changed live,
  and still asks before Close or Cancel discards the unproposed rest, as it
  does while a proposal is still on its way. Only answers naming a pull
  request count: one with no commit, or a commit Git already held, leaves the
  refusal as it is and the proposal to retry. `sessionsUpdated: false` or `warnings` keeps
  the review open.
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

Apps is `SoftwareAppsPanel` from the gs plugin: the workloads the classic Deployments list (`/deployments`) shows, from the same sources, read by its `DeploymentsDataProvider` over every environment the person can read and has not switched off: Apps (`application.giantswarm.io`), Flux HelmReleases with the OCIRepositories their charts come from, the Deployments, StatefulSets and DaemonSets Mimir reports (merged into their App or HelmRelease where one installs them), and the catalog's components for the Component column. Search, then the classic list's filters as dropdowns: Environment (the classic installation picker), Cluster, Cluster type, Namespace, Kind, Status, Version, Component and Label. A column picker at the end of the filter bar (Name always; Status, Environment, Cluster, Namespace, Kind, Version and Updated by default, the classic list's but Component, so they fit a laptop's width; Component, Cluster type, Chart, Source and Replicas on request, kept per browser), and headers that sort. Status is the classic list's: Successful, Pending, Failed, and Suspended for a workload scaled to zero. Sorted by Status, what needs a look comes first: Failed, Pending, Suspended, then Successful (descending reverses it), ties by name, a row without a state last. Where an upgrade did not go through, Version adds the version tried under the current one ("Attempted 3.10.0"). The page is full width (`ShellPage`'s `width="full"`): no maximum, the gutters kept, so on a wide screen the filter bar and the table use the room (the dropdowns share the row, the search grows to 480px). Past 50 apps the list has pages, under it: the range and total ("51–100 of 412"), the page of how many, and first, previous, next and last page buttons (ui-react's `Pager`). The page is kept in the address as `?page=<n>`, so a reload or a shared link opens it, and a new search, filter or sort goes back to the first page. Each row opens its app's page (the name is a link; clicking elsewhere in the row opens it too).

Catalog is `SoftwareCatalogPanel` from the gs plugin: the software catalog the classic `/catalog` shows, read through the catalog API as the signed-in person. The catalog backend filters, searches, sorts and pages it (`queryEntities` with an offset, 50 entities a page), so a catalog of thousands of entities never comes to the browser whole. It opens on Components, as the classic page does. Search matches the name, the title and a user's display name, as the classic search does. The classic page's filters are dropdowns: Kind, Type, Owner, Lifecycle, Tags and Namespace. Each dropdown's values and counts come from `getEntityFacets`, counted under the other dropdowns' picks. The counts are left out while a search is typed, because the catalog cannot count under a search. Columns: Name (the entity's name, its title under it) always; Kind (left out while one kind is picked), Type, Owner, Lifecycle and Description by default; Tags and Namespace on request, kept per browser. Owner names the owner whole (`group:default/team-a`), the reference the catalog resolved, which is what it sorts by. Tags are badges on one line, as many as fit and then "+N", whose tooltip names the rest. Every column but Description and Tags sorts, on the server, by that one field. The catalog keeps its own order among equal values, and leaves an entity without a value for that field out of the sorted list (Users and Groups have no owner). The whole view is kept in the address, so a reload or a shared link opens it: `?q=` the search, a parameter per dropdown (`?tags=go&tags=helm`; `?kind=all` for every kind, no `kind` for Components), `?sort=<column>` with `&order=desc`, and `?page=`. A new search, filter or sort goes back to the first page. A failed read is an error in the list's place with Try again and, while a search or filter is in force, Clear search and filters: the search, the dropdowns and the column picker stay, so a view the catalog failed on can be changed in the page. Dropdowns keep their last values while a pick's counts are read, so the filter bar does not change shape. Dropdown values that could not be read are a warning above the list, which is still shown; an empty catalog says so. The starred and "owned by me" filters of the classic page are not there yet. Each row opens its entity's page (the name is a link; clicking elsewhere in the row opens it too), and an owner opens the owner's.

Environments whose Apps or HelmReleases could not be read are named in the shared `UnreachableInstallationsAlert` once every environment has answered, with Try again, and Sign in again where a sign-in expired. Environments whose OCIRepositories could not be read are named in a warning of their own: their apps are listed, but those installed from an OCI chart without their chart, replicas and component. With no app to show, a failure is the list's answer, as are a failed read of the environments themselves and an ended session: the page says "No apps yet" only once every environment answered without a failure. At phone width the list stacks: name and state, then environment, cluster and version. The classic `/deployments` page is unchanged.

### An app's page

`/software/apps/<inst>/<kind>/<ns>/<name>` is an App's or a HelmRelease's page, `/software/apps/<inst>/<kind>/<cluster>/<ns>/<name>` a workload's that only Mimir reports (a Deployment, StatefulSet or DaemonSet no App or HelmRelease installs: its name is only unique on its cluster). The page is gs's `SoftwareAppRoute`, which the app's `SoftwarePage` mounts under the list; an unknown kind opens the list. It reads its one app by itself, the App or HelmRelease from its environment or the workload from Mimir, and reads it again every 30 seconds while the tab is visible, metrics and diagnostics included. It does not wait for the list. An App's or a HelmRelease's workloads are the ones gs's `attributeWorkloads` gives it, the rule the Apps list uses too, so a workload is in one row only and its app's page counts it: among the Apps and HelmReleases of the workload's environment that install into its cluster and namespace, the HelmRelease helm-controller's labels name (`helm.toolkit.fluxcd.io/name` and `/namespace`), else the release of its `app.kubernetes.io/instance` label, else (without either label, as kube-state-metrics reports none by default, or with an instance label naming none of them) the longest release name it is named after (`<release>` or `<release>-…`) or the chart it is named after exactly; so release `checkout` does not take the Deployment of a release `checkout-worker`, and a Deployment named after its chart goes to the release of another name that installs it (Technical details then says the workloads were told by name). Where the page cannot list the environment's Apps or HelmReleases (a 403 for a person who may read one release but not list them), it counts only the workloads named exactly after the release or chart, not `<release>-…`, and Status says the workloads may be incomplete, with the error. The classic Deployments list keeps its own matching. An App's release is its name, less the workload cluster's ID before or after it, as app-operator names it (not `spec.name`, its chart); a HelmRelease's release is `spec.releaseName`, else `<targetNamespace>-<name>`, shortened as Flux shortens it, or the name Flux recorded. The pods counted are those workloads' own: the ones `kube_pod_owner` names as owned by them (by a Deployment's ReplicaSets, `<deployment>-<hash>`), joined in the query so it does not grow with the pods, else, where that series is missing, the names their controllers give them, with Kubernetes' cut of a generated name to 58 characters (a Deployment's template hash is cut short from a name of about 47); so `checkout` does not count the pods of `checkout-worker`. Flux's conditions read by their polarity: `Stalled` and `Remediated` (any status) are failures, with their message in a red alert, `Reconciling` is progress, `Drifted` a warning; a HelmRelease with a `Remediated` condition is Failed, as helm-controller counts it. These rules, the workload matching and the pod selection are the Software section's only: the classic Deployments list, the cluster page's apps and the catalog tab read statuses, match workloads and query pods as they always have (`getStatus` without `SOFTWARE_STATUS_OPTIONS`, `mergeWorkloads`, `resourceUsageQueries` and `workloadDiagnosticsQueries`). Where the environment serves the App or HelmRelease API only in versions the portal does not read, the page says so instead of saying the app is not there.

The header names the app, with its status (the list's), a line saying what it is and where it runs ("App from giantswarm-catalog, on the management cluster of meadow."), **Inspect with AI** (or **Troubleshoot with AI** where it failed or replicas are missing), which opens the agent side panel with a first message naming the app, its kind, environment, cluster, namespace and source, and, for an App or a HelmRelease, ⋮ › **View manifest**. Its tabs are Overview and, where the environment has Mimir, Routes (below):

- Status: the state; an App's release status and reason, or each condition of a HelmRelease; the ready replicas, from Mimir; the containers waiting or terminated with a reason, and restarts.
- Version and source: the version and the one last attempted, the chart, its source, and an OCIRepository's auto-upgrade.
- Resources, where the environment has Mimir: the CPU and memory its pods used over the last five minutes, each a meter (ui-react's `UsageMeter`) to the scale of the limit, with a tick at the request: "120m of 500m requested (24%) · limit 1". Past the request the bar turns to the warning colour, at the limit to the danger colour; without a request or a limit only the numbers show ("…, no request set").
- Labels and annotations: the friendly labels as chips.
- GitOps delivery, for an App or a HelmRelease that Flux applies: the Kustomization, when it last applied, and its repository (the Platform cluster page's panel).
- Technical details, folded: the resource's names, labels and annotations, or the workload's.

The side column has the tool links of `gs.deploymentDetails.resources`, then the environment (its management cluster's page), the cluster (its page in Platform, where that section is on; a management cluster has the cluster list's management icon after its name, labelled "Management cluster"), the namespace, the kind, the component (its title, else its name, a link to its page in the Catalog tab, below), and the creation and update dates. A workload alone has the panels its metrics fill; what is not known of it (chart, source, delivery) is left out. A part that could not be read says so where it is, in a warning with what could not be read and where, the reason, and **Copy error** (ui-react's `CopyableErrorAlert`): the chart's OCIRepository in Version and source, the metrics in Status and Resources, the software catalog in the side column, the GitOps source in GitOps delivery (on the Platform cluster page too). Its values show a dash, without a tooltip. A failure the app itself reports shows the same way, as a danger alert with **Copy error** where the Status panel shows it: a HelmRelease condition that is `False` (its message), a failed App release (its reason), and the containers its pods' metrics report waiting or terminated for a severe reason (one line each, with the pod). An address that names nothing says so ("No App gone in meadow"), with **Back to apps**; when the read fails, the page says which environment did not answer, with **Try again**. A workload later installed by an App or a HelmRelease has a new address, and the old one shows the same not-found state: the page checks the environment's Apps and HelmReleases with the list's rule.

### An app's routes

`…/<name>/routes` is the app's Routes tab (gs's `SoftwareAppRoutes`), the classic deployment page's "Hostnames and certificates" in the shell's look, from the same Mimir reads (`useMimirHttpRouteHostnames`): the hostnames of the Gateway API HTTPRoutes in the namespace the app runs in on its cluster, a row each, read again every 30 seconds. Every kind of app has it, App, HelmRelease and a workload alone; an environment without Mimir has no Routes tab, and the address opens Overview (while that is read, the address stays, without the tab), as the Platform cluster page's Gateways tab. A route is the app's when one of its rules sends traffic to a Service of the app (`useSoftwareAppRoutes`): the routes' backends come from `gatewayapi_httproute_rule_backend_info` (the Gateways tab's series), and the Services in the namespace are told apart by the Software section's name rule (`servicesOfApp`, which calls `attributeWorkloads`): among the Apps and HelmReleases that install into the namespace (each also under the names of the workloads it installs, as Overview counts them, for a chart that names them otherwise) and the workloads there none of them installs, the longest release, workload or chart name a Service is named after (`<name>` or `<name>-…`) claims it; so `checkout` gets its Service `checkout` and `checkout-worker` its own, though both run in `shop`. A route in another namespace, or one whose Service is in another namespace, is not listed. Where the cluster exports no route backends (older bundles), or the backends, the cluster's workloads or the environment's Apps and HelmReleases could not be read (a 403 on the list, say: then the Overview's "Could not read the other apps" warning), the tab lists every route of the namespace as the classic card does, and the line above the table says why (with the read error, where there is one). While the backends are read, the line claims neither. A Certificate cert-manager has not issued yet (an expiry of 0) reads "Being issued", not expired. Each hostname is a link to `https://<hostname>/` that opens in a new tab (a wildcard is not linked); its certificate is the one cert-manager issues for the Gateway listener its route attaches to (`gateway-<gateway>-<listener>`, found as the classic card finds it), with its state and expiry in words ("Ready · expires in 62 days", "Expires in 5 days", "Expired 2 days ago"), a status dot, and the Certificate and its issuer under it; the route, with its resource group and version where the metrics name them. A certificate that expired or expires within 14 days is also a warning above the table (danger when expired), naming the hostnames it serves. Narrower, the route goes under the hostname, and on a phone the rows stack. States: a pending table while the hostnames are read, a skeleton in a certificate's cell while the certificates are; "No routes in namespace … on …"; the hostnames read failing, a warning with the error and **Copy error** (ui-react's `CopyableErrorAlert`) in the table's place; the certificates' reads failing, the same warning above the table and a dash for each certificate. A failed re-read keeps what the last read found, with "Could not re-read …" above the table (for the hostnames, the certificates, the workloads and the other apps): the routes stay matched as last read, and only a read that never answered falls back to the namespace. A hostname's certificate is resolved from the app's own routes alone (`useMimirHttpRouteHostnames`' `routes`), so another route with the same hostname lends it none. The cluster not known (an App without a cluster label) says the routes cannot be read.

Where the tab is, the Overview's Status panel has a Routes line once the routes are read: "4 hostnames" (a link to the tab), and the certificates that expired or expire within 14 days ("1 certificate expires in 5 days"). Where the routes are every route of the namespace, it reads "In namespace shop: 4 hostnames". It is left out while the routes are read and where the app has none; where they could not be read, it says so, muted, with a link to the tab, which has the error. Its reads run beside the Overview's and hold none of them up. The classic card is unchanged: the hook only adds `certificatesLoading` and `certificatesError` for this tab, and its queries are pinned by a test.

### An entity's page

`/software/catalog/<kind>/<ns>/<name>` is a catalog entity's page, for every kind, the namespace always in the path and the kind lowercase. The page is gs's `SoftwareCatalogEntityRoute`, which the app's `SoftwarePage` mounts under the list: an uppercase kind is written in lowercase, an address without a namespace or a name opens the list of its kind. It reads its entity with `getEntityByRef`, and the entities it relates to with one `getEntitiesByRefs`, as the signed-in person. The classic `/catalog` pages are unchanged.

The header names the entity (its title, or a user's display name), its kind as a badge, its lifecycle where it is not production (deprecated as a warning), and its description. Its actions: **Deploy** on an entity whose chart can be deployed (see "Deploying an app" below), **Use template** on a template, which opens the classic scaffolder's form; **Inspect with AI**, or **Troubleshoot with AI** where the catalog reports errors for it, which opens the agent side panel with a first message naming the entity, its kind, type, owner, lifecycle, system and source, and the errors. The ⋮ menu: **View entity YAML**, **Copy entity reference**, **View source** and **Edit** where the entity has a source location and an edit URL, and **Open in classic catalog**. The catalog's errors for the entity are a danger alert above the tabs, with **Copy error**.

Overview, the bare path, has a panel per relation of the kind, each a table of the related entities that links to their pages:

- Component: Provided APIs, Consumed APIs, and Subcomponents where it has any.
- API: Providers and Consumers.
- System: Components, APIs and Resources.
- Domain: Systems and Subdomains.
- Resource: Depended on by, and Depends on where it depends on anything.
- Group: Members, Subgroups, and Ownership. User: Groups and Ownership. Ownership counts what the group or user owns directly, per kind, each count a link to the Catalog list filtered by kind and owner.
- Template: its steps.

Then Technical details, folded: the reference, the API version, the UID, labels and annotations. The side column has the entity's links as tool tiles, then its facts: name (where it has a title), kind, type, owner, lifecycle, system, the component or domain it is part of, a group's parent, a user's groups, an email, the namespace, the tags (each a link to the list filtered by it) and the repository. Deployments (an entity tagged `helmchart`, as on the classic page) lists where the entity's charts run: the rows of the Apps list (the same provider, read once above the Software routes, the same columns, filters, sorting, pages and status dots, each row a link to its app's page) whose chart is one the `giantswarm.io/helmcharts` annotation names, matched by the chart's name as the classic tab matches it. A workload only Mimir reports has no chart; it is matched by its name or its `app.kubernetes.io/name` label, the rule that gives it its Component, and the tab names that chart in its Chart column and filter. An App or a HelmRelease whose chart could not be read (an OCIRepository that could not be) matches no chart, and the warning that names those environments says so. Component is not offered, as it would name the entity on every row; an entity of several charts gets a Chart column and a Chart filter. The tab counts its rows as the Apps tab does, and leaves the count out where the apps could not be read, or where none was found while an environment did not answer or its OCIRepositories could not be read. A chart nothing runs says Not deployed; where an environment did not answer or its OCI charts could not be read, the warning naming it comes first and the card says "Not found in what could be read"; where no environment answered, Could not read your apps. An entity tagged `helmchart` that names no chart says so. Its columns are kept apart from the Apps list's, per browser. Dependencies (a component's, but a customer's or a template's) lists the components and resources it depends on and what depends on it, with a link to the GitHub dependency graph where the entity names its repository. Definition (an API's) draws the definition as api-docs does (OpenAPI, AsyncAPI, GraphQL, gRPC), with the text as written beside it. Graph (a system's) is the catalog-graph plugin's relations graph, one level deep, whose entities open their pages. As on the classic tab, the wheel zooms it and a drag moves it once it was pressed (a line above it says so), so until then the wheel scrolls the page. The app supplies those two tabs, so the gs plugin imports neither plugin.

A reference to an entity the catalog does not hold is named, with "(not in the catalog)", without a link. Where the related entities cannot be read, each panel says so with the reason and names them without links. An address that names nothing says so ("No component gone in namespace default"), with **Back to catalog**; a failed read says which entity could not be read, with **Try again**. Not there yet: the other Helm chart tabs (Versions, Readme), the CI tabs, and the favourites star.

### Deploying an app

An entity tagged `helmchart-deployable` whose `giantswarm.io/helmcharts` annotation names a chart has **Deploy** in its page's header, before its other actions: the app's `catalogEntityContent` draws it through the gs page's `renderActions`, cluster-manager's `DeployAppButton`. It shows while the environments are asked, where any of the entity's charts is deployed, where the person is not signed in to an environment's cluster-manager yet, and where an environment could not be read (its muster, `get_info` or the chart, for any reason but the allow list); it goes only once every environment answered that it deploys none of them. An installation whose muster the portal can never reach counts as unread, so in a portal with one Deploy always shows. An environment deploys a chart where its muster registers a cluster-manager that lists `deploy_app` and `list_chart_versions` (0.41+) in `get_info`, and `list_chart_versions` reads the chart. cluster-manager does not publish its registry allow list, so the read is the test: a refusal that names the allow list leaves the environment out. Both reads need the person's sign-in to cluster-manager, so an environment that asks for it may deploy the chart: the flow's Version step offers the sign-in at its top (the connector's sign-in alert, one per environment), and once signed in the environment is asked again. The classic catalog's Deploy card and the scaffolder templates are unchanged.

Deploy opens `/software/apps/deploy?entity=<ref>` (`DeployAppPage` from the cluster-manager plugin, at the app's `softwareDeployAppRouteRef`; the static segment outranks an environment named `deploy` on the app pages), a wizard built like New cluster with four steps, the entity in the query string:

- **Version** (the bare path): the chart, a picker only where the entity names several, the first one found to be deployed somewhere preselected, once, so an environment that answers later changes nothing the person sees, and one no environment deploys off, with the reason; another chart starts afresh, with the version, the name, the namespace and the registry credentials of the one before cleared, so credentials never go to another registry; the version, the stable ones newest first with the newest stable one preselected, and the release candidates with **Include pre-releases**; **Automatic upgrades**, none (the version pinned), patch, minor or major, sent as `deploy_app`'s `upgradePolicy` from the version; and under Advanced a version range of the person's own (`upgradePolicy: custom`, which replaces the version and the policy) and a tag filter (`semverFilter`), which goes only with upgrades, as cluster-manager refuses it with a pinned version. The portal does not check the filter as an expression: Flux reads it as Go's RE2, and the dry run says so where it is none.
- **Cluster** (`/cluster`): the environments that could not be read, in a warning with their reasons and **Try again** (on Version instead while no environment deploys the chart); the environment, preselected and without a picker where all have answered and only one deploys the chart; the workload cluster, from `list_clusters` less the environment's own, cleared with every change of environment; the name, `<cluster>-<chart>` preselected as cluster-manager names it, a DNS label of at most 53 characters; the namespace in the cluster, the chart's name preselected; and, collapsed, **Registry credentials** for a chart from a private registry, which go to `deploy_app` as `registryUsername` and `registryPassword` and into a Secret, never shown again. The portal cannot tell a private chart, so the section is always there.
- **Configuration** (`/configuration`): the values as YAML in a code editor, on top of the chart's defaults, checked as YAML 1.1 here (a mapping, or empty or comments only for none; text that is no YAML and YAML that is no mapping are told apart) and sent as the text the person wrote: cluster-manager parses it as Helm does, so `0644`, `no` and a `<<` merge keep their meaning. The parts of the step:
  - **Tabs over the editor.** **Values** is the person's YAML, whose undo history and cursor stay while another tab shows; **Defaults** (`get_chart_default_values`) and **Schema** (`get_chart_values_schema`, with the chart files it references below it) are read-only, for the chart and version chosen, read from the chosen environment. The reads are keyed by environment, chart and version, so a late answer for another one is never shown. A chart without the file says so, and a failed read offers **Try again**. With a range and no version listed, nothing is read, and the step says that no version is known. With a range, the files are those of the version the Version step shows, and the step says the review checks the version installed first.
  - **The check as the person types.** After a short pause, the values and the secret values are merged over the chart's defaults as Helm merges them, and checked against the schema (`lib/valuesSchema.ts`, Ajv): "Valid against the schema of 2.4.0.", or each value that does not match, by its path. It informs and never blocks Review: the dry run checks the same and decides. The values are read as Helm reads YAML (`lib/helmYaml.ts`), so a date stays text and `0644` is a number. Relative `$ref`s are resolved inside the schema and the `refs` cluster-manager sent, never from a URL or a file. Where nothing can be checked (no schema, a schema that does not compile such as one with a `$ref` out of the chart, a failed read, an error while checking, aliases or `$ref`s that would write out to more than 100,000 values or 1,000,000 parts of the schema and so freeze the page: `lib/expandedSize.ts`), the step says why and the person goes on. A reported mismatch is always one of cluster-manager's too. Each file of the schema is read by its own draft, as cluster-manager's validator (`jsonschema` v6) reads it, and written as 2020-12 before Ajv sees it (`lib/chartSchema.ts`): a keyword that came with a later draft is ignored (`const` in draft-04, `if` in draft-06), as is all but `const` beside a `$ref` up to draft-07, a format from 2019-09 on or one the validator does not know (`url`), and what only Ajv knows (`nullable`, `$async`). Patterns are matched by `re2js`, a port of Go's engine, in linear time, so that a chart's pattern cannot freeze the page, and the rules Ajv does not check the same way (formats such as `email` and `uri`, `unevaluatedItems`, `$dynamicRef` and `$recursiveRef`) are left out (`lib/checkableSchema.ts`). The validator loads with this step, not with the Software section. The step then says "No mismatch with the schema of 2.4.0 found. Some of its rules are only checked by the review." An anchor that refers to itself counts as invalid YAML: the text stays, and the field says why. The schema also completes keys in the editor, without its patterns, which the editor would match with JavaScript's own engine.
  - **Secret values (optional)**, folded: YAML sent as written as `secretValues`, which cluster-manager keeps in a Secret next to the deployment, encrypted in a pull request; a value set under Values as well is taken from there. Once a review's manifests were built with them, the page does not show them any more: the section says they are set, with **Clear secret values**. A problem names a secret value's path or its line, never the value. A value both parts set counts as the one under Values, which wins; a mapping both set counts as secret, since either may be wrong; a missing key is named in either. An unknown key that only the secret values set is not named, and a path ends before such a key (`/tokens/…`) unless the schema names it: a chart may take tokens as keys. Where no alternative of an `anyOf` or `oneOf` matches, one line says so. cluster-manager's review names only the path for all that the secret values reach into, so it can say less than the step. They are kept in memory only, out of the URL, telemetry and the browser's storage.
  - **What a change on Version or Cluster does.** Another version, environment or cluster keeps the values and the secret values; another version checks them against its own schema. Another chart starts without values (the first chart's come back with it) and clears the secret values, as it clears the registry credentials.
- **Review** (`/review`): Review runs both modes' dry runs through `check_app_deployment`, which muster runs without asking (a read-only tool, Allow in cluster-manager's chart); where cluster-manager lists no check tool, through `deploy_app` with `dryRun`, which muster then asks for as for the write: those run one after the other, Commit's first, and the person decides each request in turn on the Configuration step, or on Review where a sign-in there asks the checks again. A declined check stops there: no other mode is asked, the step it was asked on says nothing was checked or written, with **Check again**. A change to the form, or leaving the step, while they run drops their answers and cancels the approvals they wait for, so the review and the write are always of the form as it stands. It shows a sentence on the deployment, its cluster and environment, and the version Flux installs, the objects it writes one per row, a note where the chart ships no values schema and on where the secret values and the registry credentials go (Deploy writes a Secret, Commit's pull request carries it encrypted), of the mode chosen as the manifests are, both modes with their notes, the pull request's files, and the manifests folded under Technical details, Secrets without values. Commit is preselected where its dry run passed.

`deploy_app` is Ask in cluster-manager's chart, and muster applies that to a person's own calls too: Deploy and Commit send it with `urlElicitation` and the page's `approvalPage` (muster-react's `useToolCallApproval`), so muster's approval request shows on the review as **Approve this action** (`ToolCallApproval`), with what muster shows for approval folded, instead of in a new tab. Where the portal cannot read the request (`getApproval` failed or was refused), the consent dialog opens muster's own approval page in a window instead and waits there, as for every page a call asks for: muster answers with the same link until the request is decided. While a write waits for its approval or runs, the flow is locked on Review: no step links, Close and Cancel off (`WizardFrame`'s `isLocked`), and the browser's Back leads back to Review, so the outcome always shows there. The one way out is before the approval: **Back** withdraws the request, and nothing is written. The shell's own navigation is not held: it withdraws a request that waits, an approved write goes on, and its end pulls nobody back. An answer is tied to its request's link, so a late one never settles the next request. Every card is worded from the request's own arguments: one with `dryRun` is a check that writes nothing, any other the write in the mode it names. Approve decides it through `decideApproval` and the call goes on; Decline, Cancel or Back leaves it unwritten, and the review says nothing was written, or nothing more on a Continue: the client ends such a call in `MusterInputNotAcceptedError`, whatever muster answers the retry with (its declined result, or the request's link again), and the page reads that error, not muster's words. A Deploy applied whole lands on the release's page, `/software/apps/<inst>/helmrelease/<org-namespace>/<name>`, which shows it reconciling; a Commit stays on the review with the pull request and **Back to the app**; a Deploy that stopped partway offers Continue, with the mode fixed until it is finished. A write reports `Software.appDeployed` with its mode (`docs/telemetry.md`).

An address without an entity, or one the catalog does not hold, says there is no app to deploy; an entity with no chart to deploy, or none of whose charts any environment deploys (every one answered, and none asks for a sign-in), says so with the reason. A step whose earlier steps are incomplete sends the person to the first of them, and Review without its dry runs goes back to Configuration.

Differences from cluster-manager's design document for app deployments: the read and delete tools take the cluster and the name, not a deployment ID; the schema comes unbundled and the portal resolves its `$ref`s, and one with a `$ref` out of the chart is answered with `compiles: false` and the reason, not refused; the upgrade policies include `custom` for a range of the person's own, and a filter or pre-releases with a pinned version are refused; a deployment made the legacy way is adopted on edit (from slice 4).

## Profile and settings

`/profile` shows who is signed in and the environments the portal
talks to. Other settings stay in the classic settings.

Its Environments section lists every configured installation as a toggle
chip, all at once, named with its pipeline in the chip's accessible name and
tooltip. A chip that is off switches the environment off app-wide: the access
probe skips it and no page reads from it. **All on** and **All off** set every
chip, and the notice after **All off** offers **Undo** until an environment is
turned on again, here or elsewhere. The dot on a chip that is on shows the
access probe's state, with the same labels and colours as the classic
sidebar's Cluster access widget: Healthy, Degraded, Session expired (with
**Sign in again**) or Connecting…, plus Not checked for an installation without
the token broker that the person is not signed in to. Degraded and expired
environments are listed under the chips with the probe's reason. A chip that
is off shows a grey dot, since it is not checked, and the summary counts
states among the chips that are on. The section shares its state with the
classic widget: the switched-off set in the browser's `localStorage`
(`gs-muted-installations`) and the probe's results, so both always agree.

---

## Overview of the create flow

A wizard (`AgentWizardFrame`, bui). The portal composes nothing: the review is
agent-manager's dry run and the deploy is agent-manager's `create_agent`, both
called through the installation's muster as the signed-in person.

1. **Details** — `/customize/agents/new` (`NewAgentPage`). Environment and
   Owner sit together, Environment first: in the main form when either is a
   choice, else both are lines under **More options**. A
   single-installation portal names its environment in a line first under
   More options, whatever Owner does; with several usable, its dropdown preselects the home installation
   (`gs.authProvider`'s), else the first usable one; a sole usable
   environment is a line. **More options** holds the model, the runtime, the
   technical name and extra egress origins.
   `CreateAgentAssist` appears when an `agentManagement` meta-agent resolves.
2. **Skills** — `/customize/agents/new/skills` (`NewAgentSkillsPage`); see
   "Skill discovery".
3. **Tools** — `/customize/agents/new/tools` (`NewAgentToolsPage`): the
   selectors that bound which gateway tools the agent can use. See "The
   sign-in tool".
4. **Review** — `/customize/agents/new/review` (`NewAgentReviewPage`):
   `validate_agent`, **Create agent** through `create_agent`, a pull-request
   variant where agent-manager reports the `commit` capability, and an "Install
   manually instead" fallback from the same values.

Only step 1 validates (name, slug, installation, model); later steps redirect
back to it when those are missing, so a deep link cannot strand the person.

Without skill repositories the Skills step is skipped, and a deep link to it
redirects onward. Where skill-manager answers, `hasRepositories` is whether its
`list_skills` lists any source, and stays true until it has answered;
elsewhere it comes from `agentPlatform.skills.repositories` alone.

Editing (`/customize/agents/<installation>/<namespace>/<name>/edit`) is the
same wizard, prefilled, ending in an `update_agent` dry run (see "Editing an
agent").

Form state lives in `NewAgentFormProvider`; the Agents router mounts it with
`persistDraft`, which keeps the create flow's state as a draft through
`useSessionDraft` (ui-react): `sessionStorage` under
`gs-draft:agent-platform-new-agent:<userEntityRef>`, written on every change
while the form is dirty and removed once it is not (compared serialized, so an
unchanged value is not written again). The create steps render inside
`NewAgentStep`, which shows a loading indicator until the draft has been looked
for (`isDraftLoaded`), so a reload on a later step stays there instead of being
redirected to step 1 by an empty form. The draft leaves out `tenantChoices`
(agent-manager's answer); `NewAgentStep` reads them again on every step and
waits for them when a restored draft names a tenant, so the tenant check holds
after a reload on Skills, Tools or Review too. `AgentWizardFrame` shows
`DraftRestoredAlert` on the step the form reopens on and closes it on another
step, and passes `discardDraft` to `WizardFrame`'s `onDiscard`. Bump `DRAFT_VERSION`
when the kept shape changes, and an older draft is dropped instead of
restored. The edit wizard's own provider keeps none. Installations and their models load
once in `ModelConfigsProvider`; `useAgentManagerAvailability` decides which
installations offer creation (see "Feature detection").

### The sign-in tool

An agent starts a connector's sign-in only through muster's `core_auth_login`,
and muster refuses that tool when the toolset does not name it. A toolset with a
connector that needs a sign-in but without that tool leaves the agent unable to
ask (giantswarm/giantswarm#38774). So the Tools step adds
`tool:core_auth_login` whenever the selection holds a `server:` selector, or a
tool, of a connector muster signs in to per session or per person
(`lib/signInTool.ts`, `useSignInTool`). That is a CR with `spec.auth.type: oauth`
and neither `forwardToken` nor `tokenExchange` (`ServerInfo.signInTool`). An
SSO connector muster connects with the caller's own token gets nothing, because
muster refuses `core_auth_login` for it. A sigv4 connector gets nothing either,
because it signs as muster.

- The tool is not added when the selection names it already, or holds
  `preset:read-only` or `preset:full`, which include it (muster annotates it
  read-only). For an installation's own preset, muster decides: `filter_tools`
  within that preset for `core_auth_login` alone.
- The Selected rail and the summary bar list it under "Added for sign-in",
  with the reason ("Lets the agent start the sign-in to Grafana Cloud"). It goes
  again with the last connector that needed it.
- Taking it out by hand (its entry, or the selector itself) is kept for the
  draft (`signInToolDeclined`). Replacing the selection otherwise (a copied
  toolset, an access level, the grid) is not a removal. While a connector
  still needs it, a warning says the agent won't be able to sign in, with a way
  to add it back. The removal lapses once no connector needs the tool. At the
  inline cap there is no room for it, and the step says so.
- The selection in the form stays the person's own. The review, the dry run
  and the write use the selection plus the added tool, and Create, Propose and
  Save wait until the connectors' sign-in modes (and a preset's coverage) are
  read.
- An edited agent's selection starts without the tool (`formStateOfAgent`), so
  the step decides afresh: an agent that lacks it gets it, and one whose last
  connector needing it is gone loses it. The review lists Tools among the
  changes with the reason ("Adds …", "Removes …: no connector in the toolset
  needs it any more"). Where the tool stands in the saved list does not count
  as a change, and opening the editor alone is not one: Close and Cancel do not
  ask.

### Model selection

The wizard and agent overview name a model by its display name when set,
otherwise by its model ID, falling back to the resource name. A person's own
ChatGPT login keeps the label "ChatGPT (your subscription)". Provider
information remains in the model details even when the model ID is already
the label. Picker choices with duplicate labels also show their
configuration names.

`ModelConfigPicker` reads the selected owner's models using model-manager's
`list_models` where it supports models for agents. The picker preselects the
namespace's default when one is set. Older installations and namespaces managed
outside an organization still use the Kubernetes inventory for choices and
agent-manager's `list_model_configs` for the default and credential status.
`useEnvironmentField` offers installations known to have at least one
`ModelConfig`, resolved incrementally.

`ModelConfigsProvider` keeps the fleet-wide query cheap:

- **Only kagent installations are queried**
  (`useInstallationInventory().installationsWith('kagent')`, narrowed by the
  installation scope). The home installation is queried first, the others once
  it has answered; the query waits while the inventory probes.
- **API-version discovery is skipped** (`enableDiscovery: false`): the code
  types against `v1alpha3` (the kagent API v2 line) only, so discovery would add
  two round-trips per cluster.
- **Failures are surfaced.** Installations that fail (unreachable, or `403`:
  listing across all namespaces is admin-only) become
  `unreachableInstallations` and a warning, so an empty result is told apart
  from a failed one.
- **A refused cluster-wide list is read namespace by namespace**
  (`useNamespacedFallback`, which the agents list's reads use too):
  `get_info`'s `namespaces.default`, the platform's namespace (where
  `get_info` names none, the kagent components' namespace `kagent` instead,
  which is never taken for the platform's), and `namespaces.managed`, the
  namespaces of the Agents the controller lists for the person, and the
  namespaces of the person's organizations as `list_organizations` names them.
  The last source is the one that names a new organization, or one the person
  was just added to: agent-manager keeps its `managed` list for a few seconds
  and the portal its `get_info` for a minute, and the organization holds no
  Agent yet. A namespace that refuses the list is skipped.

### Model management (the Models tab)

The Models list (`CustomizeModelsPanel`, Customize → Models at
`/customize/models`) lists the fleet's ModelConfigs through
`ModelConfigsProvider` and lets an admin create, edit and delete them. Status
combines the `Accepted` and `ResolvedRefs` conditions, named by the one that
failed: Not accepted (`Accepted` is False: kagent rejects the settings),
Incomplete (`ResolvedRefs` is False: it accepts them but cannot find what they
refer to, such as the key Secret) or Pending; a ModelConfig has no workload,
so accepted settings with resolved references read as Configured. Both the
Models table and Customize use that label. The status hint for a model with
a key Secret says: "Settings accepted and the key Secret was found. The key
itself has not been tested." Models without a key Secret instead say:
"Settings accepted. Provider access has not been tested." A linked served
model keeps its own serving readiness, including Ready.

[kagent v1.0.0](https://github.com/kagent-dev/kagent/blob/v1.0.0/go/core/internal/translator/modelconfig.go#L88)
checks whether the Secret and its named key entry exist. It does not check
whether the value is non-empty, valid or authorized by the provider. A future
access check for static keys would make a real provider request and could
not verify credentials supplied per session.

Installations on kagent 0.10.4 do not report `ResolvedRefs`. Missing-reference
diagnostics, including Incomplete and the model picker's not-ready warning
for a missing key, require the kagent upgrade; changing the label does not
add that diagnostic capability.

One model's page (`ModelDetailPage`) is at
`/customize/models/<installation>/<namespace>/<name>`, routed by the Models
tab's router (`ModelsRouter`); the old
`/agent-platform/models/<installation>/<namespace>/<name>` redirects there. It
splits into Overview (the serving status, the facts, then
a Technical details fold-out with the owning Helm release, the resource and
the conditions with their reason and message), Usage (`…/usage`: the gateway's
30-day figures and spend per day) and Used by (`…/used-by`, counted in the
tab: the agents that use it with their spend on it). The former `…/details`
address lands on Overview. The facts include the model's context window from
`agentPlatform.models.contextWindows`, the window a session's context
indicator uses; when the table names no window for the model, or only one
whose value is not a number of tokens, an info note under the facts says so
and whom to ask to set it. The note waits for the signed-in config, and a
model without a model id gets none. A model agents cannot use
yet says why at the top of Overview in plain words (`modelProblem`): what is
wrong and what to do, from the reason kagent gives on the failed condition (a
missing or incomplete key, an endpoint address it cannot find, settings it
rejects, an unsupported provider, with a fallback per condition), offering
Edit where the person may edit and naming whom to ask otherwise. Reasons,
condition names and the controller's messages stay in Technical details,
which open on arrival; the alert's Show conditions reopens them and scrolls
them into view.

**Replace key** sits in the page's actions menu, above Delete, for an
organization's model that names a key Secret, in its organization namespace
or its public namespace (`modelOrganizationOf`). It shows where the person's
SelfSubjectAccessReviews in that namespace allow creating ModelConfigs and
updating Secrets (`useModelKeyAccess`): the organization's admins. On
Pending erase and while Erasing it stays in the menu, disabled, with the
reason. Its
dialog (`ReplaceCredentialDialog`) asks for a new key with model-manager's
`replace_model_key` where the installation has it (model-manager 2.2.0 and
later), which gives the model a Secret of its own and leaves other models on
the former one. Elsewhere it uses agent-manager's
`replace_organization_credential`, which writes the model's key Secret only.
Both take `public: true` for the public namespace. The person enters the
key on credential-api's page, in a new window, and the dialog closes once it
is saved. In mode commit the dialog shows the pull request instead. Edit
model's "Enter a new key" switch asks for a new key: after
the model's changes are saved, or, for a changed endpoint, before them: the
endpoint is saved together with the key. In mode commit, a model model-manager wrote
takes its new key only once the pull request of its other changes is merged and
applied: both change the same file. A changed endpoint of
a model with a key needs model-manager 2.2.0-rc.34 or later. The
organization page has no Models tab: an organization's models are on
Customize › Models, filtered by Owner, and its former address
(`/organizations/<installation>/<name>/models`) lands on Members. Above its
tabs, the organization's admins see an alert when it has no model yet (with
New model) or none marked as the default (with Customize › Models)
(`OrganizationModelsAlert`); it says nothing while the organization's
changes are off.

New model offers, under Owner, the platform and each organization whose
namespace agent-manager manages and where the cluster lets the person create
ModelConfigs (`useModelNamespaces`), by display name, and apart from it
**Visibility** (`ModelOwnerField`, `modelOwnerChoices`): **Organization**,
the organization's own agents (its organization namespace), or **Public**,
its public agents, which everyone on the environment uses (its public
namespace, as `list_organizations` names it, under the same review). The
field is New agent's too (`VisibilityField`), in each form's words.
Visibility shows where some owner offers Public, disabled with "Only an
organization’s model can be public." for the platform; where an
organization offers the person only one, the other radio is disabled and the field says why. A public model
goes out with `organization` and `public: true`, and its key, the
organization's own, is entered on credential-api's page. Edit model shows
the owner and visibility read-only (`ModelOwnerSummary`): a model does not
move between owners or namespaces; a new one is added there instead.

The model form (`NewModelPage`, `ModelConfigFormFields`, `EditModelPage`) collects only model metadata. OpenAI, Anthropic, Gemini, Ollama and the native AnthropicVertexAI and GeminiVertexAI providers are editable. Vertex models take a Google project and location; LLM gateway metering, rate limits and spend reporting are unavailable for their direct Google calls. Other unsupported providers remain read-only.

**An organization's model has its settings.** New model and Edit model show a Settings section for an organization's model: the token limit of an answer (providers whose ModelConfig block has `maxTokens`: Anthropic, AnthropicVertexAI, AzureOpenAI, Mistral, OpenAI) and prompt caching with its cache time, 5 minutes or 1 hour (Anthropic, Bedrock), as agent-manager's `internal/agents/model_settings.go` lists them. A new Anthropic model starts with caching on for 5 minutes, agent-manager's default. A create sends the settings of its provider; an edit sends only the settings and the display name that changed, so an omitted one keeps its stored value, and a cleared token limit or display name is sent as `0` or `""`, which removes it. The portal shows and sends them only where the `set_organization_model` schema lists `maxTokens`, `promptCaching` and `cacheTTL` (agent-manager 3.1.0 and later); elsewhere the fields stay hidden and no argument is added, except that model-manager is sent the caching defaults of a new Anthropic model, which agent-manager applies itself. A refusal that names a setting (`invalid_request`, from the API server's strict dry run) shows under that setting, or, for a setting the provider lacks, in the page's alert.

**Every model write goes through a manager.** New model and Edit model use model-manager's `create_model` and `update_model` where the tool's schema lists every argument the save sends, and agent-manager's `set_organization_model` elsewhere. Agent-manager also saves a changed TLS verification, which model-manager has no input for, and every pull request of these two forms except the edit of a model model-manager wrote: each manager edits only the files in its own directory of the repository. An edit that model-manager cannot make to a model it wrote is refused, since agent-manager refuses such a model. Where no model carries the default mark, the new one becomes the default, by a second call to `set_default_model`, unless someone chose a default while the key was entered; when that call fails, the page says that the model was added and how to make it the default. For an edit by pull request model-manager may first ask the person to connect GitHub, on its own page. A stored key is never sent to a new address: a changed endpoint of a model with a key goes with its new key in `replace_model_key` (`baseUrl`), in one write once the key is entered, and the save is refused before any write where model-manager cannot do that or the TLS verification changes too. Set as default, Delete and Replace key on a model's page do not follow this routing. The first two use model-manager's `set_default_model` and `delete_model`, by pull request too, where the tool's schema takes `name` and `organization` (model-manager 2.2.0 and later); up to 2.1, `delete_model` deletes downloaded weights, so the name alone never decides. The portal first checks that model-manager resolves the model's own namespace. Replace key uses `replace_model_key` under the same check. Older installations use agent-manager's `set_organization_model`, `replace_organization_credential` and `delete_organization_object`. All run as the person. The portal checks the manager tool schema and refuses an incompatible version. It never creates, patches or deletes model credential Secrets through its Kubernetes client. A new model's write through agent-manager sends `create: true`, so a model of that name made since the form's list read is refused with `already_exists` instead of changed; the page then says the name is taken. Every agent-manager release with the model fields the schema check requires (3.1.0 and later) takes `create`; the portal still sends it only where the tool schema lists it, so a release without it is never sent an argument it would refuse. Installation writes require cluster-admin authorization; organization writes require the organization admin role. Helm and Flux ownership guards still apply. Deleting a model retains its credential Secret. `useSaveModel` holds the rules of a save; each manager is a `ModelWriter` (`apis/modelWriters`) that says which writes it takes, and the first that takes one makes it. Whether a name is taken, and whether a key can be used again, is read from the ModelConfigs in the cluster.

**Keys are entered on credential-api's page.** A new model, Replace key on a model's page, Edit model's new key, Set as default through agent-manager on a model without its key, and Replace credential on Customize › Network policies call `create_model` or `replace_model_key` (model-manager), or `set_organization_model` or `replace_organization_credential` (agent-manager), with MCP URL elicitation declared (`urlElicitation` of `MusterCallOptions`). The manager answers a write that needs a key with a URL elicitation for credential-api's page (through muster); after the person consents, the portal opens the page in a new window and waits. The credential service may ask the person to sign in. When agent-manager asks for the same page again because the key is not saved yet, the portal offers to continue, open the page again, or cancel. The call answers once the key is saved: agent-manager with the finished write (`ResourceResult`), model-manager with the model or, in GitOps mode, the pull request. The portal never sees a value, and keys never enter the model form, MCP arguments, browser storage or analytics. When the person cancels or declines the page, the portal still sends that answer (agent-manager then writes nothing) and ends the write, which it shows as an informational cancellation. An agent-manager write that still answers `pending` also gets an informational notice. In GitOps mode the portal shows the pull request once it opens, and the change takes effect after merge and Flux reconciliation. A replacement through agent-manager writes only the referenced Secret; one through model-manager writes a new Secret and points the model at it.

When a new GitOps model needs a key, Backstage asks agent-manager to check the proposed write before opening the credential window. If the repository treats the model filename as a Secret, the error appears under the technical name.

The provider is fixed during editing. Changing the model ID preserves its credential. Keyless OpenAI-compatible endpoints and Ollama do not receive placeholder Secrets. Set as default uses the same manager tool in either scope and preserves keyless models. The Models routes read the organization directory to resolve ownership and target the correct scope.

**A refused portal session** (`PortalSessionEndedError`, `lib/portalSession.ts`).
The portal's backend refuses a session token it cannot verify, for example
after a restart of a portal without a database, whose signing keys live in
memory: a 401 whose body names Backstage's `AuthenticationError`, before any
plugin route runs. `AgentManagerClient` (through muster-backend, where muster's
`MusterUnauthorizedError` keeps the body's `errorName`) turns it into an
error that says, in plain words, that the session ended and to reload the
page to sign in again; nothing was sent. New and Edit model and the model
page show it with a Sign in again button (`PortalSessionEndedAlert`); the
organization page's dialogs say it in words only
(giantswarm/backstage#3492). The kagent routes (`KagentApiClient`), the model-manager,
cluster-manager, toolchain-manager and workspace-manager clients, the served
model try and the tool catalogue reads through muster do the same
(giantswarm/backstage#3506). The Sessions page and rail, the session chat (a
read, a send, an answer, a Stop), the agent's sessions, toolchains, workspaces,
served models, GPU node pools, the Tools step, Serve model and Pull model, the
workspace editor and the Toolchains tab show `PortalSessionEndedAlert`; a page
that gathers reads of many sources asks the query cache whether one of them was
refused that way (`usePortalSessionEnded`) and shows the alert one time (the
workspace editor above its form, which it keeps). Such a read is not retried.
A refused load or pull says it in words only (giantswarm/backstage#3565). The
agent-platform backend never answers Backstage's `AuthenticationError` itself:
an installation's refusal of the person's token (kagent, its gateway, Mimir)
and a missing installation token, on the kagent, try and credential routes,
are `InstallationAuthenticationError`, a 401 that keeps its own message. The status and the error's name decide, never the text.

For a Helm-rendered model, Technical details name the release from the
CR's `helm.toolkit.fluxcd.io/*` labels and `meta.helm.sh/*` annotations. Where
a Flux HelmRelease rendered it, the page reads that HelmRelease with the
person's token and shows its chart, applied version and Ready state, linked to
the gs deployment page (`deploymentDetailsExternalRouteRef`) when gs is
enabled. A release Helm installed without Flux has no resource to read, so
only its name shows.

**Delete refuses while referenced.** The mutation lists the namespace's
`Agent`s fresh and refuses while any references the model. A failed read also
refuses, because deleting a referenced model breaks every agent on it.

### Organizations

An organization is one `Organization` (`security.giantswarm.io`,
cluster-scoped) with the Agent Platform on, identified by its name alone:
its page is `/organizations/<installation>/<name>`. The Organizations page
lists what agent-manager's `list_organizations` answers, each organization
one time. agent-platform-operator keeps the organization's namespace and
reports it in the object's status; the portal reads it from agent-manager's
answers and never computes it.

The page has one tab, Members (the index, `ORGANIZATION_PAGE_TABS`). The
organization's muster connectors are on the Connectors list, filtered by
their owner, where `…/connectors` leads; its network policies are on
Customize › Network policies, filtered by owner. The former `…/egress`
address lands on Members, as any unknown tab does.

**Create organization** (in the page header, where the person may create an
`Organization` on an installation) asks for the name, a display name and
the admins: identity provider groups and people, one per line, both
optional. agent-manager writes the object with its admins in `spec.admins`
and does not wait for the operator, so the new organization's page opens at
once and says that it is not ready until the operator reports its
namespace. The list marks such an organization "not ready yet"; its page
reads it again every 10 seconds, for five minutes at most, until it is.

Where the installation's agent-manager opens pull requests for organizations
(`get_info` reports `commit` and `organizations`), the dialog also asks how
to create it: **with a pull request** in the installation's repository
(`create_organization` with `mode: commit`), or **directly**. The pull
request is shown first and selected (`ORGANIZATION_CREATE_MODES` in
`lib/organizations.ts` holds the order). The choice stays, and the dialog
says so: agent-manager changes an organization created with a pull request
with pull requests from then on, also its models, members and connectors,
and one created directly directly. After a pull request the dialog shows it
and opens no page: the organization is created once the pull request is
merged and Flux applies it, and only then does the Organizations page list
it. Until `get_info` answers, the dialog creates nothing. A refusal, also the one of an
installation where agent-manager has no organizations repository, shows in
agent-manager's words.

**Admins.** The admins are the `Organization`'s `spec.admins`; the operator
binds them to `agent-platform:admin` in `organization-admins`. The Members
tab lists the other members first, by role (Agent platform editor, Agent
platform user), without the admins that come from `spec.admins`, and
shows those in an Admins section at the bottom, to everyone who reads the
organization (from the member list where the person does not manage it).
The person who manages it edits them in place: Add group and Add person
open a field for one admin, which Cancel, Escape and a successful add
close. Each add, and each Remove
once confirmed (with a warning for their own entry and for the last
admin), sends both kinds whole to `update_organization` (`adminGroups` and
`adminUsers`). For an organization applied from git that opens a pull
request, and the section takes no other change until the admins
agent-manager reports differ, so a second pull request cannot undo the
first. An organization whose Flux labels agent-manager cannot confirm
(`gitOpsUnconfirmed`: the Kustomization they name is gone, has no inventory
yet, nobody may read it, or the read failed; agent-manager 4.3 and later)
is changed the same way, since Flux may apply it and agent-manager refuses
a live write: its admins, and its content (models, connectors, egress
policies, members, credentials), go by pull request
(`isAppliedFromGit`). The note above the admins says so in plain words,
with agent-manager's reason open under "What agent-manager reports". An
older agent-manager sends no such field, and nothing changes there. Add
member, under the table,
opens a form that offers the editor and user roles only: admins change in
the Admins section alone. Every field that takes a group or a person
explains that it starts with the Dex connector's name and a colon; the
portal does not check it.

**Delete** asks for the organization's name, and lists what the delete
erases as `get_organization` answers it, the organization namespace and
organization-operator's `org-<name>` namespace included where it runs. An
organization applied from git (`gitops`), or one whose labels
agent-manager cannot confirm (`gitOpsUnconfirmed`), is deleted by a pull
request instead (`organizationDeleteMode`), without the typed name; for the
second the dialog says why, with agent-manager's reason.

**The tools take the organization's name.** agent-manager's tools address
an organization by its name (`organization`), never by its namespace:
the member tools and `list_organization_connectors` take it alone, the
model tools (`set_organization_model`, `replace_organization_credential`,
`delete_organization_object`) take it or none for the installation's
models, and the agent tools (`get_agent`, `create_agent`, `start_session`
and the others) take it for an organization's agent and `namespace` for the
installation's own platform namespace. `AgentManagerClient` sends it: the
organization page passes the name it shows, and a call that starts from a
namespace (an agent or a model read from the cluster) finds the
organization in the cached `list_organizations`. A model write in a
namespace that is neither the installation's models' nor a listed
organization's is refused before the call. The answers carry
`organization`; the namespace is a detail. agent-manager answers an
organization it cannot use in its own words: not found, the Agent Platform
not enabled for it, or not ready yet. A new organization's page asks for
none of its content until the operator reports its namespace. The
Kubernetes proxy still takes the namespace.

### Public agents

Every organization has a public namespace beside its organization namespace,
where its admins share agents with every person on the installation
(giantswarm/giantswarm#39343). The portal names a public namespace's
organization only from agent-manager's answers, never from the namespace's
name: `publicNamespace` of `list_organizations` for the person's own
organizations, and `list_agents` with `public: true` and no `organization`
for every other one. That listing names only the public namespaces that hold
an agent or an MCP server, so an empty one shows nowhere. The organization
directory (`OrganizationDirectoryProvider`) reads both and answers
`publicOwnerOf` and `publicAgentsOf`, apart from its `directory` of
organization namespaces: a tool that takes an organization from `directory`
acts on the organization namespace.

- **The agent lists.** The namespaced read of Agents also reads the public
  namespaces `list_agents` names, and the public agents join the rows
  (`withPublicAgents`): one row for each agent, from the read, and from
  `list_agents`' summary only where the read cannot speak for the agent
  (`publicAgentsToJoin`): the installation's read has not answered or
  failed, it did not answer in the agent's namespace (a namespace that
  refused the person's list), or agent-manager says the agent's release has
  rendered no Agent (`exists: false`: a first install still running, or one
  that failed, which the row shows as Not ready with the release's message).
  A release being uninstalled makes no row, and an agent the read held and
  then lost while the list is open makes none from the listing it was lost
  under: the list reads the listing again at once, and only a listing that
  answered after the loss names it again. So a cached summary never brings
  back an agent deleted while the list is open. The list also reads the
  listing again every minute while it names public agents, as it reads the
  Agents, so a row from a summary follows a failed install or a deletion
  made elsewhere. Such a row names its
  organization as its owner ("Owner: <organization>", also where the list
  has one owner) and carries the **Public** badge. What the badge means,
  that the organization shares the agent with everyone and that it may use
  the organization's credentials, is the name's tooltip and the link's
  description. The agent's page names the organization with the badge and
  an info icon that says the same; the name links to the organization's
  page only where the person's organizations list it. Where the person may
  not change a public agent, the page's alert (and the edit page's) names
  that organization's admins as the ones who do, never the platform team:
  only they write in its public namespace.
- **The tools.** `AgentManagerClient` sends every agent tool on a public
  namespace, `start_session` included, with `organization` and
  `public: true`, never with `namespace`, which agent-manager refuses. Where
  `list_agents` cannot be read, no namespace is public: the call goes with
  the namespace, and agent-manager refuses it with the organization's name.
- **The notice.** Before a person's first session on a public agent of an
  organization they are not a member of, `useCreateSession` asks first
  (`PublicAgentNotice`, which the organization directory hosts): the
  organization, the agent's tools as they resolve for the person (its
  toolset as its row carries it, else as `get_agent` answers it), and that
  the agent acts as them, with their rights. **Start session** starts it;
  **Cancel** starts nothing and keeps the prompt. A member
  (`list_organizations`' `member`) and a person with a session of the agent
  on the installation get no notice. The decision reads the answers that
  place the start, not a page's snapshot, and the start goes where it was
  decided. Where the agent's place or the person's membership cannot be
  read, nothing starts and the reason shows; where the sessions cannot be
  read, the notice shows; where the page cannot show it, nothing starts.
  While this is decided the start counts as under way, and a second press of
  the same submission answers the first.
- **The toolset picker.** The Tools step offers muster's own servers, the
  servers of the agent's own namespace, and the servers of every public
  namespace `list_agents` names (`connectorsForTenant`), the agent's own
  organization's among them. A toolset names such a server as
  `server:<public namespace>/<name>`. Its card names its organization
  ("Owner: <organization>") with the Public badge, whose info icon says
  that the organization shares the connector with everyone and that it may
  use the organization's credentials; it is not marked as the
  organization's own, which stays for the agent's own organization
  namespace. A change of the agent's owner keeps it, with the tools picked
  one by one from it (`tool:x_<public namespace>_…`, its Read-only), and so
  does a change between the **Organization** and **Public** visibilities on
  the same environment; another environment drops both (`selectionForTenant`). The
  form records the public namespaces of the tools picked one by one once the
  organization directory names them (`publicToolNamespaces`, kept in the
  draft), so another environment drops them also where the directory cannot
  say at that moment that their namespace is public: it still reads the
  environment left, that read failed, or the installation inventory cannot
  read it. Where
  the person may not list MCPServers cluster-wide, `useMusterServers` lists
  them in each public namespace the listing names; a namespace whose list is
  refused or fails adds nothing and shows no error. The agent page's
  Toolset names the organization and the badge beside such a selector.
- **Tool names in rows.** Under a connector, the Tools step's catalogue and
  every resolved list (`ToolsetResolutionList`: the step's resolved list and
  _How it asks_, the review, the agent's Tools tab) name a tool within its
  connector, without the `x_<server>_` prefix (`localToolName`): by the
  prefixes of the connector's MCPServers, or for a server no MCPServer
  describes by muster's key for it, never by guessing where a name's server
  part ends. The full name is in a tooltip on the row's checkbox, link or
  name, on hover and on keyboard focus, and is its accessible description;
  the search matches it. Two tools of one connector that would read the same
  keep their full names (`shownToolNames`). The rows sort by the name they
  show. Selectors (`tool:x_…`) and the platform tools keep the full name.
- **The New agent form.** Under Owner, **Visibility** offers
  **Organization** (preselected) and **Public**, as New model does
  (`VisibilityField`), where some organization offers the person its public
  namespace: one `list_organizations` names as a member, with a
  `publicNamespace` that `get_info` lists among the person's `managed`
  namespaces (an access review as the person), and whose changes are not
  off (Pending erase, Erasing). Today these are the organization's admins.
  For an organization that does not, Public is disabled with "You may not
  create public agents for <organization>."; for the platform the field is
  disabled with "Only an organization’s agent can be public.". Public is
  picked only where the public namespace is known to hold a model
  (`list_models`, or `list_model_configs` on older installations): with none
  yet it is disabled with that reason and
  a link to New model to add a public model first; while the models are
  read, or where the read failed, it is disabled with that reason. A
  visibility chosen stays over a change of owner where the new owner offers
  it. The form holds the pick (`publicAgent`, kept in the draft) and offers
  that place alone; Organization offers the person's organizations again.
  A draft that holds a public place the person may no longer create in
  says so, with **Choose another owner**. Moving between Organization and
  Public keeps the Owner and Visibility fields and the focus where they are.
  Review names the Owner, and the Visibility where Details asked for it. The create goes out with `organization` and `public: true`,
  live or by pull request.
- **The agent's page.** Its actions menu offers **Make public…** on an
  agent of an organization namespace and **Limit to <organization>…**
  (its display name) on a public one (`useAgentMoveOffer`, the words from
  `agentMoveWords`), where the person's
  SelfSubjectAccessReviews allow creating HelmReleases in the target and
  deleting them in the source (`usePublicNamespaceAccess`, today the
  organization's admins), the agent's other writes are offered, and the
  organization's changes are not off. Not for an agent being removed, nor
  while `get_agent` has not said who owns it. The move calls `move_agent` (`to:
public` or `private`). Its dialog (`MoveAgentDialog`) shows the move's dry
  run first: one sentence on who can use the agent then (everyone on the
  installation, or only the organization's members), that its page moves
  to a new address, the person's own sessions that end, that every other
  person's end too (counted where kagent lets the person list them, a
  platform admin), the connectors the tool list names outside the public
  namespaces, and agent-manager's notes. Its title and confirm use the
  menu's words (**Make public**, **Limit to <organization>**); the confirm
  moves it and opens the agent's page at its new address, since its
  namespace changed; **Cancel** moves nothing. An agent applied from git
  moves by pull request, which the dialog shows. A refused dry run offers
  no confirm.
  - **The model of a moved agent.** The two namespaces of an organization
    have models of their own, often named differently. Where the target has
    no model of the agent's name, agent-manager 4.2.0-rc.28 and later
    (giantswarm/agent-manager#569) switch the agent to the target's default
    model and name the switch in the dry run's `modelChange` (`from`, `to`,
    `reason`). The dialog shows it before the person confirms ("Its model
    changes from claude-sonnet to claude-haiku", and why, in plain words)
    and leaves agent-manager's note that repeats it out of the notes. After
    a live move the toast names the model the agent now runs on; after a
    move by pull request the dialog says it runs on that model once the
    pull request is merged. A target with no default model (none, or
    several marked as the default, or no model at all) refuses the move:
    the dialog says so in plain words with the agent's model and what to do
    under Customize › Models (`moveModelRefusal`, pinned to agent-manager's
    wording; any other wording shows as agent-manager says it), and offers
    no confirm. An older agent-manager sends no `modelChange` and
    refuses a model the target lacks in its own words: the dialog shows
    those, as before.
- **The organization's page.** Its agents are on Customize › Agents and
  its models on Customize › Models, each with the Owner filter; the page
  has no Agents or Models tab, and their former addresses
  (`/organizations/<installation>/<organization>/agents` and `/models`)
  open Members.
  - **Public models.** They are on Customize › Models. New model offers
    the public namespace as an Owner to whom the cluster lets create
    ModelConfigs there, and the model's page offers Replace key in its
    actions menu where they may also update Secrets there (see "Model
    management"): the organization's model and credential flow with
    `public: true` on `set_organization_model` and
    `replace_organization_credential`; the key is entered on the credential
    form. The client also finds a public namespace's organization in
    `list_organizations` for a model write that names the namespace alone.
    The model's page shows the Public badge and offers **Edit**, **Set as
    default** and **Delete** where the person's access review and agent-manager's dry run
    allow them, as for a model of the organization namespace: the page's
    checks (`modelOrganizationOf`, which `modelConfigEditOwner`,
    `isListenerRouted` and `isEditOwnerUndecided` read) take a namespace for
    a public one only where `list_organizations` names it as the
    `publicNamespace` of one of the person's organizations, never by its
    name, and every write goes out with `organization` and `public: true`
    (`modelPlaceArguments`).
  - A public write in mode commit that agent-manager refuses because the
    organization's content path has no kustomization file (an organization
    created directly has none) shows that in plain words, with the folder
    and the repository (`contentNotKustomized`), on the create, the model
    and the move alike.
- **Usage.** The organization is the cost centre of its public namespace
  too: its spend has a private and a public line, each by person in a
  calendar month (see "Usage"). The Usage page charges a public namespace to
  its organization only where the installation's `list_organizations` names
  it as the organization's `publicNamespace` (`publicNamespacesOf` in
  `lib/usageOrganization.ts`): the By organization row and the Organization
  select fold it into the organization, and the organization's narrowed
  queries match both namespaces
  (`agent_namespace=~"<namespace>|<public namespace>"`). Overview and Cost,
  narrowed or not, and the select's
  options wait for that listing, so an organization's figures never show
  first without its public line and then change. Any
  other public namespace, one of an organization the person is not a
  member of (`list_agents` names its organization, but not its organization
  namespace) or one no listing names, stays a namespace of its own, by its
  name. Who sees what does not change: the page shows every organization's
  spend to everyone who can read the environment's metrics, as before.

### The serving layer (Model hosting)

**Model hosting** (Customize → Models → Model hosting) shows what is served, or
downloaded and ready to serve, on installations with a serving layer. It merges
_serving sources_ in `ServingProvider` (`lib/serving.ts`: `ServedModel`,
`ServingCapabilities`, `ServingSourceSnapshot`, `findServedModel`,
`mergeServingSnapshots`):

- **KServe CRs** (`useKServeServingSource`): `LLMInferenceService`s
  (`serving.kserve.io/v1alpha2`), nodes and workload pods
  (`app.kubernetes.io/part-of=llminferenceservice`,
  `app.kubernetes.io/name=<object>`), read with the person's RBAC on
  installations serving `serving.kserve.io`. Read-only, plus the GPU capacity
  panel. The installation's model-serving discovery ConfigMap supplies the
  accelerator resource name and the models Gateway.
- **model-manager** (`useModelManagerServingSource`): on installations whose
  muster lists [model-manager](https://github.com/giantswarm/model-manager),
  read through its `x_model-manager_*` tools as the person
  (`ModelManagerApiClient`). model-manager fronts a serving backend (Ollama on a
  laptop agentlab, KServe on a GPU install) and reports **capability flags**
  (`list_backends`).

**Everything beyond the table follows the capability flags, never the backend
name.** `pull` adds _Pull model_ and the downloads list (with `search`, _Import
from Hugging Face_ instead); `load`, `unload`, `delete` and `wire` fill the row
menu; `nodeInventory` renders the GPU capacity panel. An Ollama backend without
a GPU panel, presets or fit check is therefore ordinary state. Optional columns
(Size, Memory, Features, Node, GPUs) appear only when rows carry the data.
Header actions are in `ModelHostingActions`, headline figures in
`ModelHostingKpis`. Each create flow is a page of its own
(`HostingFlowRoutes`): `serve`, `import`, `pull`, `add-backend` and
`capacity/add-pool` under `/customize/models/hosting`.
Serve model reads its seed (`installation`, `backend`, `cluster`, `pool`,
`model`) from the query.

**One actions menu per row** (`ServedModelActions`), following the
capabilities and the row's state. **Stop serving** goes through model-manager
where it operates the row (which also removes the ModelConfig it created), and
otherwise deletes the CR with the person's RBAC (ModelConfigs stay). _Remove
model config_ is withheld for a ModelConfig model-manager only recognises
(`modelConfig.managed: false`): it never deletes what it did not create.

**KServe through model-manager** (`backend: kserve`): the inventory is the
per-node download cache plus the LLMInferenceServices. A cached model nobody
serves is an `available` row named after its Hugging Face repository. A served
one is named after its LLMInferenceService and takes its readiness and serve
timeline. Where the person can also read the CR, the two rows are folded into
one (`mergeServingSnapshots`, by namespace and name, never by host, since every
routed model answers on the models Gateway's one host). The GPU panel adds each
node's memory budget and model cache (`list_nodes`).

**Import from Hugging Face** (`search` + `pull`; `ImportModelPage`) searches
the hub (`search_models`) and checks fit for a preset and node (`check_fit`:
weights from the hub's file tree plus the preset's overhead against the node's
memory budget). A model that does not fit cannot be submitted; a gated one
needs the installation's hub token. The download is a pre-warm `pull` with
`preset` and `node`. Serving it afterwards uses the same preset, whose name is
the LLMInferenceService's and the cache directory's, so the weights are found.

**Readiness** is backend-neutral: `ready`, `available` (downloaded, not in
memory; Ollama loads it on the first request), `notReady`, `pending`. A model
without the `tools` feature is flagged, because agents cannot use it.

**APIs a served model answers** (KServe, model-manager 1.1.0 or newer): a Ready
model reports the interfaces its server registered (Chat completions,
Responses, Messages, count_tokens, Embeddings, from vLLM's route list) and the
runtime version. With the platform's LLM endpoint (model-manager 1.2.0 or
newer) a model also reports its **public name**, the `model` a client sends,
and the endpoint URL; the ModelConfig reaches the model there. At Ready the
timeline offers one `curl` per interface with the right auth: the person's Dex
token on the models Gateway, an LLM-endpoint API key outside the cluster, none
in-cluster (`lib/servedModelApi.ts`).

**Pulling** starts a job (`pull_model`) that the downloads panel polls every
2 s (`list_jobs`) until it reports the outcome and the ModelConfig it wired.
Jobs live in model-manager's memory. A second pull of the same reference joins
the running job.

**ModelConfig linkage** uses one matcher (`findServedModel`), most exact first:

1. the ModelConfig the backend created for the model (`modelConfig`);
2. the endpoint hostname plus the ModelConfig's `model` id (an Ollama host
   serves every tag on one hostname; agentlab's `qwen35-local` resolves to
   `qwen3.5:9b` this way);
3. the endpoint path (`/<namespace>/<name>` on the models Gateway);
4. the single served model on that host.

A Gateway path naming no listed object, or a workload hostname nobody serves,
reads as a missing LLMInferenceService (`resolveClientServing`).

**Mixed installations.** Sources are merged: a model both list is one row,
capabilities are OR-ed per flag, GPU nodes are one row per node, and
model-manager decides the backend label. agentlab, with KServe CRDs next to a
model-manager, is exactly this case.

**How the portal reaches model-manager.** There is no model-manager URL, REST
client or proxy route. Every call is one `x_model-manager_<tool>` call through
`musterApi.callTool()` with the person's token for the installation's muster;
model-manager forwards the Dex token, so writes land as the person. An
installation has model-manager when its muster lists the `model-manager`
MCPServer (`core_mcpserver_list`, `useModelManagerInstallations`); no portal
config names it. Serving is `load_model` as the person: model-manager composes
the `LLMInferenceService` from the preset onto the platform's
`LLMInferenceServiceConfig`s and wires the ModelConfig. Refusals arrive as
`"<code>: <message>"` and map in `lib/modelManagerBackends.ts`:

| Code            | Error                     | Meaning                          |
| --------------- | ------------------------- | -------------------------------- |
| `not_found`     | `NotFoundError`           | —                                |
| `unsupported`   | `ForbiddenError`          | The capability was never offered |
| `conflict`      | `ConflictError`           | Name the backend                 |
| `does_not_fit`  | `PreconditionFailedError` | A verdict, not a fault           |
| `backend_error` | `ServiceUnavailableError` | —                                |

muster's "not connected" answers become `ModelManagerNotConnectedError`, shown
as an error rather than a connect flow.

**A read that needs the person's sign-in to a connector.** GPU node pools and
the model cache are read through cluster-manager with the person's own grant.
When muster-backend answers such a read `401` with the reason
`server_sign_in_required` (see the muster-backend README), the card says
"Sign in to cluster-manager to see GPU node pools" (or "… the model cache";
the Add GPU node pool page's cluster list "… to list the clusters on
<environment>") with the connector's Sign in, per environment, instead of an
error. The sign-in is muster's usual flow (`ServerSignIn`); once it lands every
`['muster', …]` query is read again, so the card fills in without a reload.
Other pages that read through a connector use the same pieces from the muster
plugin: `splitConnectorSignIns` on their per-installation failures and
`ConnectorSignInAlert` for each connector it returns (`onSignedIn` re-reads
queries outside the `muster` prefix).

A connector that comes with the portal sign-in (SSO) has nothing to sign in
to: the alert then reads "Could not connect to <connector>" and fills in once
muster connects it.

The muster client refreshes the forwarded installation token once less than a
quarter of its lifetime is left and sends the refreshed token with every call
to that installation while it lasts (a refresh that came back no better is not
asked again for 30 s). It never sends a token past its `exp`. A `401` for a
missing, expired or rejected token is refreshed and sent once more. No query
retries a muster `401` or a gone portal session with backoff
(`shouldRetryMusterQuery`, which agent-platform's query client builds on, reads
through the `cause` the cluster-manager, model-manager, agent-manager and
workspace-manager errors keep); a token mint that failed otherwise is retried.
The Workspaces tab offers the workspace-manager sign-in from the same `401`
reason.

**Try it** is the one model call the portal's backend makes itself
(`POST /served-models/try`, `tryRouter.ts`), because the browser cannot post to
the models Gateway cross-origin. It sends two chat completions to the endpoint
model-manager reports, for the ModelConfig's `spec.model`: one without a token
and one with the person's installation token
(`backstage-served-model-authorization`). The route accepts only endpoints
under the installation's `gs.installations.<name>.baseDomain` and sends the
token nowhere else.

### Skill discovery

Where the installation's muster lists skill-manager, the portal lists and
reads skills only through it, as the signed-in person: `x_skill-manager_list_skills`
(skills and plugins, with each plugin's `format`), `get_skill` and
`get_skill_file` (`SkillManagerClient`, `useSkillSource`). skill-manager's
sources are then the only skill list; a private repository the person's GitHub
login cannot read lists nothing and carries the reason, which the skills step
shows. The wizard and the agent pages read the agent's installation, the other
pages the home installation.

Where skill-manager is not deployed (deprecated): skills come from
`agentPlatform.skills.repositories`: github.com through the
REST API, any other http(s) host through a depth-1 git clone
(`discoverAgentSkillsFromGit.ts`). A skill is any directory containing a
`SKILL.md`; its frontmatter `name` and `description` drive the picker. Listings
come from an in-memory cache (`SkillDiscoveryCache`), served stale when the
upstream fails, and carry `readAt`, `stale` and `truncated`.

Discovery runs in gs-backend (`GET /agent-skills?repoUrl=…`,
`src/agentSkills/discoverAgentSkills.ts`), authenticated with the GitHub
integration (public repositories also work anonymously). `useSkillCatalog`
aggregates all repositories, and one failing repository does not fail the rest.

The read routes (`/agent-skills`, `/agent-skills/content`,
`/agent-skills/content/file`) answer only for configured repositories and
return 400 for any other, because they read with the portal's own GitHub
token. On a cache miss, a read at a commit goes through `UpstreamReadGuard`
(`src/agentSkills/upstreamReadGuard.ts`): it remembers a 404, 409 or 422 for
five minutes, shares concurrent reads of one key, and runs at most two clones
and four GitHub reads at once. Up to 32 more wait per pool; past that the route
answers 503.

Skill selection is its own step because repositories get large (one internal
repository holds 100+ skills):

- **Grouped by repository, then subfolder** (`src/lib/skillGrouping.ts`): the
  skill's own directory and structural `skills` segments are dropped, so
  `plugins/gs-base/skills/registries` groups under `gs-base`. Root-level skills
  render without subgroups. No per-repository configuration.
- **Search keeps the grouping** (`matchesQuery` from `ui-react`, token-boundary
  prefix matching, AND semantics). Expansion is controlled and re-seeded when
  the query or the matching set changes: a search opens every matching
  repository; without a query only a catalogue up to `AUTO_EXPAND_MAX` opens.
  bui's `defaultExpandedKeys` applies only on mount, so without this a collapsed
  repository would hide its matches.
- **A selected count and the review summary** name the selection, because a
  query can hide every selected card.

`NewAgentPage` calls `useSkillCatalog()` to start discovery during step 1 and to
decide whether step 2 exists.

**Skills are pinned at discovery time.** The route resolves the ref to its head
commit (`GET /repos/{owner}/{repo}/commits/{ref}`, `sha` media type) and reads
the tree and every `SKILL.md` at that commit, so the listing is one snapshot
and every skill carries its `commit`.

A selected skill becomes a chart 1.x `skills[]` entry,
`{ name, path: <skill dir>, git: { url: repo, commit } }` (`lib/agentSpec.ts`,
`skillEntryOf`). The portal sends the commit, never a branch, so what the
person picked runs until they update it. Root-level skills omit `path`; agents
without skills omit `skills`. There is no per-skill credential.

**Plugins.** The Skills step lists the plugins of the same repositories below
the skills (`PluginCards`), Claude Code plugins and Agent Plugins packages as
two groups, one row per plugin, with a search over the plugins' names and
their skills' names and descriptions that opens every plugin with a matching
skill. A plugin becomes a `plugins[]` entry pinned like a skill,
`{ path, git: { url, commit }, skills? }` (`lib/plugins.ts`, `pluginEntryOf`).

- A Claude Code plugin (`.claude-plugin/plugin.json` only) has one checkbox and
  no selection: it loads whole, with its commands, hooks and subagents, on the
  `claude` Harness only. Its row folds out its skills without checkboxes, read
  from the skill catalogue.
- An Agent Plugins package (a root `plugin.json`) loads only the skills named in
  `skills`, on every Harness. A directory with both manifests is one, `claude`
  included, because kagent reads the root manifest first. Its row folds out its
  skills as cards to pick, and its checkbox picks every skill it lists at the
  commit shown (mixed while only some are), pinning the package to that
  commit, an edited agent's too. agent-manager takes no marker for the whole
  package (giantswarm/giantswarm#39190), so the entry names each skill, and a
  skill added to the package later is not included until it is picked.
- An edited agent's entry without `skills` for a package pinned to an older
  commit (picked while the directory was a Claude Code plugin there, where it
  loads whole) shows the package checked and its skills checked and disabled.
  Clearing the checkbox removes the entry; skills picked afterwards are pinned
  to the latest commit. The same entry at the commit shown loads nothing, and
  its row says so. Picked names the package no longer lists are named under
  the row and left out of its count. A Claude Code row whose pinned entry
  names skills says the agent loads only those.

**Private skill repositories.** Discovery reads GitHub's `private` flag of
each repository (`GET /agent-skills` answers `private`), and the Skills step
marks a private repository and its skills. agent-manager gives every agent
with a git skill the installation's credential Secret (key `token`, in the
agent's namespace; `get_info.skillsGitAuthSecretName`, kept filled with a
GitHub App token when `get_info.skillsGitAuthMint` reports it) unless the agent
names its own `gitAuthSecretName`, so the wizard asks for nothing: with a
private skill picked, the Skills step and the review name the credential the
agent fetches it with, and warn without blocking when the installation has
none or its token failed to refresh (`PrivateSkillsNote`, `lib/privateSkills.ts`).
On any other Git host the credential is the installation's for that host in the
agent's namespace (`get_info.skillsGitHosts`, whose `state` and `message` say
when its token is rejected), else the agent's own, which the wizard cannot set.
Edit and Update skills send no `gitAuthSecretName`, so the agent keeps its
credential. On the agent's page, a `ResolvedRefs=False` naming a Secret of the
agent's skill `credentialRef`s reads as the credential Secret missing (the
agent recovers once it exists; `Agent.getFailure().missingSecret`), apart from
`Ready=False ActorTemplatePending`, the boot not finished, which points at the
worker's boot log (where a wrong token's refusal shows).

### Adding, editing and evaluating a skill

Skills change only through pull requests. `AddSkillPage`
(`/customize/skills/new`) and `EditSkillPage`
(`/customize/skills/<owner>/<repo>[/<dir>]/edit`) call gs-backend's
`POST /agent-skills/pull-request` with the person's GitHub token
(`useProposeSkill`). The route accepts github.com repositories only, and
`canProposeSkillTo` (`lib/skills.ts`) mirrors that check in the UI.

- **Add** creates the branch `add-skill/<name>` and puts `<name>/SKILL.md`. The
  commit and the pull request are both `feat: add skill <name>`, so a squash
  merge follows conventional commits either way. It answers 409 when the skill
  name exists.
- **Edit** (`kind: 'update'`) creates `update-skill/<directory as a slug>` (the
  repository name for a root-level skill) and rewrites `<dir>/SKILL.md` with the
  file's blob sha, keeping frontmatter keys the form does not show. The commit
  and the pull request are both `fix: update skill <name>`. It answers 409 when
  the default branch's file changed since the pinned commit, 404 when the file
  is gone, and 422 when nothing changed.

Either way, 409 also means the branch exists. The edit form is prefilled from
`GET /agent-skills/content` at the pinned commit: through the contents API for
github.com, and from discovery's clone otherwise, which answers 409 once the
branch has moved on.

**Evaluate with <agent>** starts a session with
`metaAgents.skillEvaluation` (`useMetaAgentHandoff('skillEvaluation',
'skillDetail')`) and opens it (see "Starting a session"). The first message names the skill, repository, path, commit and branch, and
asks for a report and a pull request with improvements.

### The runtime is a Harness

The runtime picker (`HarnessPicker`, `lib/harnesses.ts`) lists the
`harnesses.api.kagent.dev` of the chosen model's namespace, read with the
person's RBAC. A card's title is the Harness's `ui.giantswarm.io/display-name`,
else its runtime family (`spec.kagent`, `spec.claude`, `spec.codex` or
`spec.byo`), with name and image beneath. The pick is the Harness name, which
an Agent sets as `spec.harnessRef.name` and agent-manager takes as `harness`.

The platform Harness (`get_info`'s `harness.name`) is listed first and is the
default; picking it leaves `harness` out of the request. Any other pick is sent
to `validate_agent` and `create_agent`. A single Harness shows read-only, none
shows no section, and a failed read shows a warning. Changing the installation,
or picking a model in another namespace, drops the pick. The Harness is fixed
at create; the edit page shows it read-only. The field's words (`RUNTIME_LABEL`,
`PLATFORM_DEFAULT_LABEL`, `harnessTitle`) live in `lib/harnesses.ts`, and its
card (`HarnessSummary`) is the one Change Harness and the agent page's facts
show. The review steps and the Details step's More options summary name the
platform Harness by the same title and mark (`platformRuntimeLine`), or by the
mark alone until its Harness is read.

### Extra egress origins

An agent reaches its model, MCP servers, skill and plugin sources and telemetry
without configuration; everything else is closed. **Extra egress origins** (on
create and edit) lists further HTTP(S) origins, one per line, carried by
agent-manager as `egress` and rendered as `Agent.spec.egress`
(kagent-dev/kagent#3019). Examples: `https://github.com:443`,
`https://*.githubusercontent.com`. `*` matches exactly one host label and needs
two labels under it; nothing opens every host. `lib/egress.ts` applies the
CRD's rules client-side: an http(s) origin with a lowercase host and optional
port, no path, at most 270 characters each, at most 64 entries, no duplicates.

**Not on a coding Harness.** An agent on one (every runtime but `kagent`)
reaches the platform's list for its Harness only, and agent-manager refuses any
other origin (`guardCoding`), so the form shows a read-only Network access line
in place of the field, as the EgressPolicy picker is hidden there.
`useFormHarnessRuntime` decides both, reading the runtime where the runtime
field does (`useRuntimeChoices`), the platform Harness included. While the
runtime is unknown the field stays, and is checked and sent; once it is known
to be a coding one the form stops checking it (`egressSetByPlatform`) and, on
create, drops typed origins and picked EgressPolicies and says once what it
removed (never kept in the draft). The platform's list itself is not shown
yet: agent-manager does not report it (proposed as `get_info.harnessEgress`);
`platformEgressOf` in `lib/harnesses.ts` is where it goes, and the line lists
what it returns.

### The review page is agent-manager's dry run

The review page turns the form into agent-manager's create contract
(`lib/agentSpec.ts` → `AgentSpec`: `namespace` = the ModelConfig's, `name` =
the slug, `displayName`, `description`, `systemMessage`, `modelConfig`,
`harness` when not the platform Harness, `iconUrl` from the avatar rule,
`skills` pinned to commits, `toolset` from the Tools step — `tools` and
`default` instead where agent-manager takes approval settings —, `egress` when set)
and validates it (`useValidateAgent` → `x_agent-manager_validate_agent`). The
answer is rendered verbatim:

- **`manifests.helmRelease`** and **`manifests.ociRepository`** — the Flux
  objects a create applies. The `OCIRepository` tracks the chart's **`1.x`**
  range (`DefaultChartSemver`), so an agent never moves to 2.0.
- **`errors[]`** — schema violations and failed preconditions (an unknown
  ModelConfig, an unpinnable skill, a malformed selector). **Create agent** is
  withheld while any is present; `notes` are shown as information. The
  refusal (`ValidationRefusal`: "This agent cannot be created", "This change
  cannot be saved" on edit, "This agent cannot be moved to {runtime}" in
  Change Harness) leads with what to do and folds agent-manager's words under
  Technical details. An egress origin refused on a coding Harness is
  recognised by its wording (`codingEgressRefusal`) and named ("Claude Code
  agents can only reach addresses the platform allows. Remove …"); any other
  refusal gets a generic lead, until violations carry codes
  (giantswarm/agent-manager#144).
- **`manifests.values`** — the composed values, offered as the manual
  fallback's `values.yaml` with a `helm install` command from `get_info`'s chart
  (`ociUrl`, `latestVersion`).

A full toolset adds a "Full gateway access" warning.

The Tools step allows Continue while Muster checks the selection. Local
validation errors and an explicit toolset refusal block Continue. The preview
request times out after five seconds; a failed check offers a retry and allows
Continue. Agent-manager validates the toolset again on save.

`get_info` (`useAgentManagerInfo`) supplies the chart's OCI URL and range, the
newest version, the platform Harness's name, the muster MCP URL (`muster.url`),
the Flux ServiceAccount and the capability flags. The portal has no chart
knowledge of its own; an empty system prompt is sent as absent, so the chart's
default applies.

### The seam: agent-manager over muster, as the person

agent-manager speaks MCP only. muster registers it as the MCPServer
`agent-manager` and exposes its tools as `x_agent-manager_<tool>`; the portal
calls them with `musterApi.callTool(name, args, installation)`
(`apis/AgentManagerClient.ts`), sending the person's token for that muster (the
main-login token at home, the brokered one elsewhere). agent-manager therefore
writes with the person's credentials: `managedFields` name the person, and
their RBAC decides. There is no agent-manager URL or REST client in the portal.

`classifyAgentManagerError` (`lib/agentManager.ts`) tells two failures apart:
agent-manager's refusals (`<code>: <message>`, such as `forbidden`, `conflict`,
`invalid_request`) become an `AgentManagerError` in its words; muster's "not
connected" answers become `AgentManagerNotConnectedError`, and the page offers
`ServerSignIn` for `agent-manager`. Reads use `['muster', 'agent-platform', …]`
keys (`lib/queryKeys.ts`): never persisted, and re-read after sign-in.

### Feature detection

Only installations whose muster lists agent-manager (`core_mcpserver_list`
through `musterApi.listServers`) are offered for creation
(`useAgentManagerAvailability`, `useEnvironmentField`). One with models but no
agent-manager is named with the reason. There is no fallback write path.

### Deploy through agent-manager

**Create agent** calls `create_agent` with the validated spec
(`useCreateAgent`). agent-manager composes the `HelmRelease` (and the
namespace's shared `OCIRepository` when missing), pins the skills, validates the
values against the chart's `values.schema.json` and applies both as the person.
No scaffolder task, `kube:apply` or portal-minted token is involved.

On success the agent's page takes over (`useAgentCreatedHandoff`), and
`AgentCreationProgress` polls `get_agent_status` every 3 s until the agent's
Harness (`status.agent.harness`) has a verdict. The status card derives the
same verdict from `status.harnesses[]`. A `not_found` right after the create is
polled through. `ready` ends the poll. A `failed` verdict is shown but still
re-read every 5 s, the pace the page reads a converging Agent at, because right
after a create kagent can briefly report the agent's own tool server as an
unresolved reference, and that clears to Ready without a reload. A read error
ends the poll as before, and so does a `not_found` after a `failed` verdict:
the agent is gone. agent-manager reporting the transient state as `progressing`
is the proper fix (giantswarm/agent-manager#145). The installation's cached
`kagent.dev` lists are invalidated after the write.

A refused write stays on the review page with agent-manager's message:
`forbidden` (RBAC), `conflict` (existing name, or a GitOps-owned namespace),
`invalid_request`. The portal never passes `force`.

**Commit** (a pull request to the owning GitOps repository instead of an apply)
is `create_agent` with `mode: commit`, offered only when
`get_info.capabilities.commit` is `true`. The result is the pull request URL,
or `auth_required` with a link to connect the repository.

### Shared OCIRepository per namespace

agent-manager names the `OCIRepository` after the chart (`agent`): one
`OCIRepository/agent` per namespace, one `HelmRelease` per agent (named after
the slug). `create_agent` reuses an existing source
(`created.ociRepository: false`), and delete keeps it while another release
references it. Sharing is sound because every agent tracks `1.x`.

### Namespace

The `HelmRelease`, `OCIRepository` and rendered objects land in **the selected
`ModelConfig`'s namespace** (for example the platform's, `get_info`'s
`namespaces.default`): it exists, the platform
Harness watches it, and the agent sits next to its model. agent-manager accepts
only the namespaces it manages (`get_info.namespaces.managed`).

### Flux multi-tenancy ServiceAccount

Giant Swarm management clusters require a `HelmRelease` in a tenant namespace
to name its ServiceAccount. agent-manager takes it from
`flux.helmReleaseServiceAccount` (set by the Agent Platform chart, default
`kagent-flux`) and reports it as `get_info.flux.serviceAccountName`. The portal
keeps no copy.

### What is gone

Before 1.0 the portal composed manifests itself (`composeManifests.ts`,
`useAgentChart`) and applied them through the `agent-deployment` scaffolder
template (`useDeployAgent`). That code and the keys `agentPlatform.chart.*`,
`agentPlatform.fluxServiceAccountName` and `agentPlatform.deployTemplateRef` are
gone. `kube:apply` and `scaffolder-backend-module-gs` remain for other
templates; `agent-deployment` no longer exists in
`giantswarm/backstage-catalogs` main.

## The installation scope

Each view with an Environment selector has an **installation scope**:
`'all'` (the default) or one pinned installation. There are two, siblings that
never read each other's choice: **Customize** (`customize`: every tab and page
under `/customize`, Models included) and **Usage** (`usage`). Each is a module
store in the `gs-react` library (`useInstallationScope`,
`plugins/gs-react/src/apis/installationScope/`) rather than a React context of
one plugin, because the muster views are a different plugin with their own
providers.

- **Opt-in.** A view reads a pin only below a `SharedInstallationScope`,
  which `CustomizePage`, `ModelsRouter` and the legacy-address redirect mount
  for `customize`, and `UsageRouter` for `usage` (a nested mount of the same
  scope shares the outer one). It holds the `?installation=` value, the store
  snapshot and the URL writer. Everywhere
  else `useInstallationScope` answers `'all'`, reads neither the URL nor the
  store (so a pin or a query-string change does not re-render it), and its
  `setScope` does nothing: the shell rail's recent sessions, the notification
  inbox and the command palette (`AgentPlatformProviders`), the Sessions page,
  the start screen and the Bot PRs page read every environment, whatever was
  chosen on Customize or Usage. A new page follows the pin only when it mounts a
  selector and opts in. The cost: with a pin set, the rail still reads agents,
  model configs and sessions from every kagent environment, a token per
  environment, as it does with no pin.

The scope is set by `EnvironmentSelect` (and `UsageScopeBar` on Usage), shown
only with more than one environment. It offers every
installation whose inventory has kagent, muster or KServe, home first, with
its state; a portal with one installation renders no selector. "Not reachable
from this portal" comes from the kagent backend's probe on kagent-backed lists
and from the muster backend's probe on Connectors and Workflows.

- **Sources, in order** (below `SharedInstallationScope`). `?installation=`
  wins while present: the same parameter on both scopes' pages, each read
  only by its own. Otherwise the scope's store, mirrored to localStorage as
  `muster-installation` for Customize (the muster picker's old key) and
  `usage-installation` for Usage. A stored value naming the _home_ installation reads as `'all'`,
  because the old picker wrote its default there for everyone.
  `useInstallationScopeUrlSync` reconciles URL and store; `setScope` writes
  store, localStorage and URL at once. A stale restored pin, and a pin on an
  environment switched off in Cluster access, are forgotten where the shared
  scope is read, the first time a view with a selector renders.
- **Usage reads one installation, never the fleet.** Under `'all'` it reports
  on the home installation and says so; see
  [One installation at a time](#one-installation-at-a-time).
- **Home first.** Under `'all'`, `AgentsDataProvider`, `SessionsDataProvider`
  and `ModelConfigsProvider` query the home installation alone and the others
  once it has answered, so the person's own rows appear before any other token
  is minted. Every list is one flat table; failed installations are named in a
  warning below it. Tables drop their Installation column when rows can come
  from one installation only (`isSoleInstallation`,
  `lib/soleInstallation.ts`) and then sort by name (`useVisibleSort`).
  `sortAgentRows` and `sortSessionRows` put home rows first.
- **Pinning** narrows every tab (`applyInstallationScope`, `ServingProvider`
  included). Connectors and Workflows show the home muster under `'all'` and
  the pinned installation's muster otherwise; `MusterInstanceProvider` reads the
  scope and writes no default back.
- **Naming.** Detail pages carry an `InstallationChip`; the new-session picker
  names installations once agents span more than one (`agentOptionLabel`).
- **Sessions narrow on their own.** The Sessions page has its own
  Environment filter instead (see [The Sessions tab](#the-sessions-tab)).

The tabs share one react-query client, so the inventory is read once per page
load.

## The Sessions tab

`/sessions` lists the person's kagent sessions across the fleet
(`SessionsTable`); a session starts on the shell's start screen (see "Starting
a session"). Renaming and deleting are described below.

The list reads every environment, whatever a Customize page pinned (see
[The installation scope](#the-installation-scope)). Its filter bar
(`sessionFacets`, `SessionsTable/filters.ts`) narrows it by State, Environment,
Organization, Agent and Pinned; Environment is offered once the sessions come
from more than one environment, and stays while it has a pick, so a pick can
be undone after the list drops its Environment column. Like the other filters
it starts at all and is not stored or written to the URL.

### The first-run state

Neither Sessions nor Agents renders an empty table. Sessions shows
`ShellSessionsEmpty` only when the empty answer is final:

- **Nothing could be read** is not an empty history. When no installation
  answered (`useSessions().nothingRead`), the failure is the page's answer: a
  danger card "Could not read your sessions" that names each environment's
  reason, offers Try again and cannot be closed. The shell rail then says
  "Could not read your sessions." with Try again in place of "No sessions
  yet". When another installation answered, even with no sessions, it is the
  closable warning with the same Try again. Try again (`useSessions().retry`)
  reads each reported failure once, without the client's automatic retries,
  and never an installation without kagent. An agent's Sessions tab shows the
  danger card for a failure kagent answered, and a quiet line when kagent is
  not deployed there. This is why the branch tests `unreachableInstallations`,
  not only `rows.length`.
- **Something must have been queried.** At least one scoped installation must
  be outside `notReachableInstallations`. Every installation need not be
  reachable, since a local portal almost always has unreachable ones.
- **Only a person who may create is invited.** The first-run card of an empty
  fleet (`FirstAgentCard`, on Agents and Sessions) offers **Create your first
  agent** unless agent-manager lets the person create on none of the
  environments; then it says who grants access (`useCreatesAgentsNowhere`).
  Where agent-manager serves organizations, that is the organizations the
  person belongs to (`list_organizations`), as the New agent form offers
  them: one where they may create agents is enough. An answer from before the
  card showed is read again, and the card waits for it, so an organization
  the person was just added to counts. Elsewhere it is `get_info`'s
  `namespaces.managed`. An environment whose answer failed, or names no
  `managed` list, says nothing either way and counts as one the person may
  create on.

### Why it needs a backend

kagent **sessions are not Kubernetes resources**. On the kagent API v2 line a
`Session` (one person's conversation with one `Agent`, which names its
`Harness`) lives in the controller's database and is served over **gRPC**:
`SessionService`, the A2A v1 `A2AService` for turns, and `SystemService` for the
caller's identity. Neither the Kubernetes proxy nor the browser can reach that
(gRPC needs a server-side client, and the host is cross-origin).

`agent-platform-backend` speaks native gRPC (connect-node, HTTP/2) to each
controller route and serves JSON and SSE. Identity is **the bearer only**: the
person's per-installation Dex ID token arrives in
`backstage-kagent-authorization` (`Authorization` carries the Backstage
identity, as in `muster-backend`) and becomes the gRPC `authorization`
metadata. The backend never sends an identity header: agentgateway derives the
caller from the token's `email` claim and drops inbound identity headers (plan
decision D4), so such a header would be useless through the gateway and
impersonation without it.

The origin is `https://agentgateway.<baseDomain>`, the connectivity chart's
controller route (`kagent.controllerRoute.hostname`, default
`agentgateway.<domain>`), whose `GRPCRoute` serves the controller's services and
which the chart itself writes as `apiBaseUrl`. It has no path (gRPC matches by
service) and is overridable in
`agentPlatform.kagent.installations`. It is the only route the portal uses to
reach kagent. An `http://` origin is plaintext h2c, for
in-cluster Service URLs only.

### Prerequisite: the connectivity chart's controller route

The backend requires a **kagent API v2 controller behind agentgateway's gRPC
controller route** with its JWT policy on (agent-platform 4.0's connectivity
chart, `kagent.controllerRoute.enabled`). That route is the whole
authentication: a refused token answers 401, and an `apiBaseUrl` that bypasses
it attributes every call to the controller's default user, which the identity
probe reports (see "User scoping").

### Earlier conversations are not here

Conversations were **not migrated** to the API v2 line (plan decision D9), and
the Sessions tab does not say so: a person whose sessions predate the migration
sees only newer ones, or the empty state.

### What the list can and cannot show

A kagent API v2 `Session` carries `id`, `creator`, `agent` (namespace and name),
`state`, `operation`, `failure`, `created_at`, `updated_at`, `name`,
`context_id` and runtime fields, and nothing about cost or outcome. The columns
are therefore Session, Agent, State, Environment and Last active; the
prototype's other columns and its summary band have no data. Environment is
dropped when rows come from one installation.

**Last active** is not `Session.updated_at`, which moves only at creation and on
`CREATING` → `READY`, never on a message. It is the later of the start and the
newest state change from the states summary, so a session the summary does not
evaluate shows its start. The detail page shows only the start, and no
Duration. Read the newest task's time from `ListSessions` once
kagent-dev/kagent#2397 exposes it.

- **Only the caller's sessions exist.** kagent lists with the caller as creator
  and has no cross-user endpoint.
- **Titles are ours.** The controller does not auto-title (see "Titles are ours
  to derive"); a session started elsewhere may have none.

#### Session ids come in two shapes, and neither is ours

The controller assigns ids when agent-manager's `start_session` creates the
Session; sessions started from Slack by klaus-gateway have another shape. An id
is **opaque**: never parse it or assume hex or a UUID. The code only
`encodeURIComponent`s it.

Creates carry a browser `request_id`, and the controller is idempotent on
(creator, request id), so a lost create answer returns the existing session on
retry (see "Create, navigate, then send"). An answer without an id fails
loudly and says to check the list.

### Fleet behaviour

Each installation is an independent kagent, so reachability and auth vary:

1. Candidates are the inventory's kagent installations
   (`inventory.installationsWith('kagent')`) within the scope, home first.
2. `GET /kagent/installations` says which have an endpoint and whether it is
   **reachable from the portal** (`reachable: true | false | 'unknown'`, from a
   cached unauthenticated probe; see the backend README). Session queries wait
   for it, because each doomed request would mint a Dex token first. A `false`
   installation is never queried and is listed as not reachable. If the
   allowlist fails, the inventory's kagent installations are used. It is cached
   under `kagentInstallationsQueryKey()`
   (`['agent-platform', 'kagent', 'installations', 'v2']`, versioned because the
   persisted shape changed, backstage#2264).
3. One react-query per installation; rows are merged and tagged.
4. `isLoading` is true only while no rows exist; later loading shows as a thin
   progress bar.

Failures are classified as **absent** or **unwell**:

- **Silent** — `404`, which the backend returns for every "no kagent here":
  kagent's own 404, an unknown-installation `400`, and connection failures (DNS,
  TLS, refused).
- **Reported** in `UnreachableInstallationsAlert` (`ui-react`) — everything else: kagent
  `5xx` or `429`, timeouts, unreadable bodies. Otherwise a degraded
  installation's sessions would vanish silently.

kagent down for a moment (its gateway answers gRPC `Unavailable`, as while the
controller restarts) reaches the browser as a `500` with
`reason: "unavailable"`. It stays a `5xx`, because the frontend reads a `503` as
"no kagent here" and stays silent. The reason reads "temporarily unavailable" in
the read-failure card, and a write or a send that meets it says "The Agent
Platform is temporarily unavailable. Try again in a moment."
(`isKagentUnavailable` in `lib/readFailure.ts`); the backend's own message,
with the installation and the gateway's words, stays on the error as its
`cause`. A message that could not be sent goes back into the composer, to be
sent again with one press.

An in-band `{error: true}` on a `200`, or a `data` that is not an array, also
throws. A partial read keeps the readable rows and logs a console warning.

**Why `404`, not `5xx`.** `MiddlewareFactory.error()` logs `>= 500` at `error`,
and the root logger forwards `warn` and `error` to Sentry. With kagent on two of
fifteen installations, a `5xx` for "no kagent here" would raise about 26 Sentry
events per page view per user, one issue per installation. `500` is reserved
for the actionable case; logging at `debug` in the client does not help,
because the middleware logs the throw.

### Caching: user-scoped data is never persisted

The plugin persists its query cache to `localStorage` for an hour, which suits
installation state such as Agents and ModelConfigs.

Session rows, the identity probe's subject (an email) and a session's tasks
(the whole conversation) are excluded via
`dehydrateOptions.shouldDehydrateQuery`; otherwise they would outlive sign-out
on a shared workstation and rehydrate for the next user (with
`staleTime: 60_000`, without even a refetch). `session-tasks` is also too big:
a 4-turn session was about 500 KB against the 2 MB persisted budget. The
exclusions also cover `session-states`, `session-usage` and the other keys of
`USER_SCOPED_RESOURCES`. The filter composes with `kubernetes-react`'s
`shouldPersistQuery`, so only successful queries persist.

**No client persists a read through muster.** muster answers as the person, so
`shouldPersistQuery`, which the gs, flux and agent-platform clients all apply,
drops every query whose key starts with `muster` (`['muster', …]`, or a root
such as `muster-connector-names`: `isMusterQueryKey`). The rule goes by the
key, not by a `meta` flag: every query has a key, a flag can be forgotten, and
an entry seeded with `setQueryData` has no `meta`. A new read through muster
keys itself `['muster', …]` like every other one; a test in muster-react and
one in agent-platform check that every `muster*QueryKey` helper does. On
restore, the persister drops stored entries no client writes any more (muster
reads, `persist: false` entries, and what the plugin's own rule rejects:
`shouldRestoreQueryKey`), so the next write removes them from a browser that
an earlier release wrote them to. The model-manager reads
(`['agent-platform', 'model-manager', …]`) go through muster too but describe
the installation, the same for everyone, and stay persisted.

**The blob belongs to one person.** The gs, flux and agent-platform providers
persist through `usePluginQueryPersister`, which stores each user's cache
under `<plugin>-react-query-cache:<user entity ref>`. No identity means no
restore or write. Signing out removes every plugin's persisted cache and
stops further writes from the page (`removePersistedQueryClients`, called by
the identity `AppSignInPage` hands the app). Browser storage failures disable
persistence without preventing sign-out.

**The blob is versioned.** `PersistQueryClientProvider` gets
`buster: AGENT_PLATFORM_CACHE_BUSTER` (`api.kagent.dev/v1alpha3`) and discards a
blob with another buster, so a CR schema change (`kagent.dev/v1alpha3
AgentTemplate` to `api.kagent.dev/v1alpha3 Agent`) starts from an empty cache.
Query keys carry group, version and plural
(`['cluster', <installation>, 'list', 'api.kagent.dev', 'v1alpha3', 'agents']`),
so an old entry is never read as the new shape; the buster stops it being kept.
Shape checks on unversioned entries (`isKagentInstallationList`) stay. Bump the
buster with the next schema change; a change to one query's contents needs a
new query key.

### User scoping

A controller reached without identity in front attributes every caller to
`admin@kagent.dev`, presenting a shared list as the person's own. The
`/kagent/me` probe (`SystemService/GetCurrentUser`, answering
`{sub: <the email agentgateway set>}`) detects this per installation, and the
UI warns. The flag is **tri-state**: `undefined` means unknown, and the UI warns
only on an explicit `false`.

### Version tolerance

kagent ships no OpenAPI spec and the fleet runs mixed versions, so tolerance
lives in the parsing layer (`agent-platform-common`), not in version detection.
**Two wires are read**: the API v2 line's proto3 JSON (`{sessions: […]}`,
`{tasks: […]}` with `TASK_STATE_*` states and oneof parts, `StreamResponse`
frames) and the 0.10 REST envelope. The v1 shapes are parsed by their own
schemas (`kagentA2aV1.ts`, `kagentSessionRecord.ts`) and **normalised into one
internal shape**: `kind`-discriminated parts and events, lower-case hyphenated
states, agent artifacts merged into the history, and the HITL extension's
request rendered as the confirmation call the panel reads. Fixtures were
recorded on the pinned line (`__fixtures__/*.kagent-4a91c273.json`). Rules for
both:

- Permissive zod schemas: unknown fields pass, any field may be absent or
  retyped, and rows validate one at a time.
- Envelope tolerance: `data` absent (Go's `omitempty`, meaning no sessions),
  `data: null` or a bare array. An in-band `{error: true}` on a 200 is
  reported.
- Go zero time (`0001-01-01T00:00:00Z`) and unparseable timestamps are dropped
  and shown as a dash.

Version-matrix fixtures in `agent-platform-common`'s `__fixtures__/` (including
a live v0.9.9 capture and the API v2 recordings) assert identical
normalisation.

`source === 'agent'` (A2A subagent) sessions are excluded, though on API v2
`normalizeSessionRecord` always sets `source: 'user'`.

## The session detail page

`/sessions/<installation>/<id>` shows one session. The
installation is in the path because kagent ids are unique only within one.

### Two reads

| Route                  | RPC                                | Used for                                                        |
| ---------------------- | ---------------------------------- | --------------------------------------------------------------- |
| `…/sessions/:id`       | `SessionService/GetSession`        | the session: title, agent, runtime state, timestamps, existence |
| `…/sessions/:id/tasks` | `A2AService/ListTasks` (all pages) | the conversation, its state, and token usage                    |

Every A2A call is addressed the way the gateway routes: the Agent as `tenant`
(`<namespace>/<name>`) and the session as `contextId` (the controller keeps the
context equal to the session id; `ListTasks` filters by it). No metadata
routes anything. The backend learns a session's Agent from the preceding list,
create or read, and otherwise reads the Session once. User messages are in each
task's `history` and agent output in its `artifacts`; the common package merges
them by the controller's `kagent.dev/timeline-position`.

Timestamps exist per task, so the timeline shows them per turn, not per item.

### Refreshing

Both reads poll (`lib/kagentSessionPolling.ts`):

| Read             | Interval                                                                            |
| ---------------- | ----------------------------------------------------------------------------------- |
| the session      | a flat 60 s                                                                         |
| the conversation | **10 s** while the newest task is in an active A2A state and recent, 60 s otherwise |

The session object does not move while an agent works; it polls only so a
rename or delete elsewhere shows. The conversation's tier is decided from the
data in hand, as `getAgentRefetchInterval` does for agents.

- **There is nothing cheaper to poll.** No conditional read exists, and
  `updated_at` does not move on turns.
- **10 s, not the agents' 5 s**, because a poll moves the whole conversation
  (about 500 KB for four turns), re-parsed through `a2aTaskWireSchema` and
  deep-compared on the main thread.
- **The age bound is 5 minutes, not the agents' 3.** It stops an agent that
  died mid-turn from pinning the fast tier, and it tracks an agent turn, which
  can run minutes.
- **Past the bound the turn is stalled, not idle.** `readTurnProgress`
  (`agent-platform-common`) reports `working` while the newest task's timestamp
  moved inside the bound and `stalled` after; terminal, human-waiting and
  never-run sessions are neither. Stalled renders as its own row (see "Stopping
  a turn") because kagent still holds the task active and refuses a second
  message. The 2026-09-13 incident was this case: a turn cancelled at the
  caller's 30 s deadline left the task `submitted`, and the composer accepted a
  send that would 409.
- `input-required` and `auth-required` start on the fast tier, relax after the
  bound, and re-engage when the newest task's timestamp advances.
- **A terminal session relaxes to 60 s rather than stopping**, because a kagent
  session can still be continued, renamed or deleted elsewhere. 60 s equals the
  query client's `staleTime`.
- Polls fire only while the tab is **visible** (`refetchIntervalInBackground`
  is `false`; the focus manager keys off `document.visibilityState`). Offline,
  `networkMode: 'online'` pauses the queries without errors until the
  connection returns. Both were verified on an internal installation.
- Structural sharing keeps unchanged responses from re-rendering.

**A failed refresh does not replace the page.** react-query keeps `data` and
sets `error` on a failed refetch, and the client does not retry
`ServiceUnavailable`, `Unauthorized` or `Forbidden`. The fatal branch requires
having no session; otherwise a local `Alert` warns (the sessions router mounts
no `ErrorsProvider`). Three cases needed their own answer:

- **The conversation never loaded.** `hasConversation`
  (`tasksQuery.data !== undefined`) keeps the fatal branch while false, so a
  failed first read never claims "no activity". A session that never ran reads
  as `[]` and renders as such.
- **A 200 with no readable session.** `getSessionDetail` resolves `undefined`,
  which react-query rejects, so the query function coerces it to `null`. An
  empty read means "no such session" only before one was read; afterwards it
  means unreadable (for example a proxy or gateway in front answering HTML with
  a 200). A genuine 404 counts at any time.
- **A delete in flight.** An interval tick could 404 between kagent accepting
  the delete and navigation, so the page passes
  `enabled: !isDeleting && !isDeleted` and stops both reads.

### Session states, and why the backend derives them

`GET /api/agent-platform/kagent/session-states?installation=<name>` answers each
of the caller's sessions' state for the rail and the sessions list.

**This is one of two backend routes that interpret kagent rather than forward
it.** A `Session` reports its runtime state (ready, suspended, creating, failed,
deleting) but not what its newest turn is doing (working, waiting for a human,
finished). The backend therefore reads each candidate's tasks, **status only**,
and takes the newest task's state; where the runtime state already answers
(failed, creating, deleting), no task is read. It derives through the same
parser and state map the UI badges from (`agent-platform-common`), so the rail
and the page cannot disagree.

**There is no cross-session endpoint**: `ListTasks` is addressed to one session,
so there is one read per candidate, bounded and cached as below.

The response keeps apart:

- an entry with a `state`;
- an entry with `state: null` (tasks exist, none reported a state: created,
  never run);
- an id in `unreadable` (the read failed, so the state is unknown, not
  terminal);
- a `skipped` count for sessions past the cap or the pass budget. The activity
  window is a scope decision and is not counted, or "cannot tell" would be
  permanent on any account older than a week.

Terminal states come back unfiltered, so "terminal" stays distinct from "not
evaluated".

#### Bounding the fan-out

Before any conversation is read, subagent sessions are dropped
(`isListableSession`), then sessions with `updated_at` older than **7 days**;
the rest is sorted by last activity and capped at **20**. Everything dropped
counts into `skipped`. The window is generous because a session in
`input-required` can wait for days, which is what the WAITING group surfaces;
the cap is the real bound. A session without a usable `updated_at` is kept and
sorted last.

Reads run in a **sliding** pool of 4 (payloads range from 1.6 KB to 481 KB).
Each read gets 5 s (below the client's 10 s) and the pass 8 s (below the
frontend's 10 s poll). A complete pass measured about 500 ms. Each read is
caught individually; the failure count is logged at `debug` with the
installation as metadata, and the route answers **200 even when every read
fails**, to keep expected partial reads out of Sentry.

All bounds are configurable under `agentPlatform.kagent.sessionStates`, never as
query parameters: the fan-out is a cost lever the browser must not widen.

#### Caching

An in-process cache of 15 s, keyed by a **hash of the caller's token**. The TTL
exceeds the frontend's 10 s fast poll, so the fan-out runs at most four times a
minute per user and installation. The entry holds the in-flight promise, so two
tabs share one pass, and a failed pass is evicted. kagent scopes by the token's
subject, so the token is the right key; a rotation or sign-out makes the entry
unaddressable.

**Not `cacheService`**: it is pluggable, and pointed at Redis it would put
per-user chat-derived data in a shared store that outlives sign-out. Entries
hold only a session id, a state and a timestamp.

#### The State column on the sessions list

The Sessions tab and an agent's sessions card show the same summary as a
**State** column, through the `describeSessionState` map the rail and the page
use.

- **Fetched per installation that has a visible row**, under one query key
  per installation, so the lists and the shell's rail share one entry.
- **Polls on the baseline tier (60 s)**, because the list spans the fleet and
  is not read for progress.
- **Four outcomes, never a blank:** a state; `No activity yet`; `Unknown`
  (unreadable, or the installation's summary failed); `Not loaded` (past the
  window or cap, with a tooltip pointing to the session page). Merging the last
  three would let "we could not tell" read as "nothing is waiting".

### What the timeline shows

`lib/kagentTimeline.ts` builds the timeline from task history. Messages render
in full; the agent's internal work folds into work summaries; older turns page
behind "Show earlier activity".

User messages take the fill Send carries, `--bui-bg-solid` with
`--bui-fg-solid` (the shell's primary colour), and are **not** markdown,
because prompts quote logs and `#` lines verbatim. The solid tokens are
deprecated for `--bui-accent-*`, but the installed bui's primary Button still
paints them, and the shell's accent (`#009fff`) fails contrast under white
text; move the bubble when Send moves. Agent prose is GFM
markdown. JSON inside result strings is inlined.

**The reading position is the reader's** (`SessionDetailPage`'s
`hooks/useJumpToBottom`): content from the agent never scrolls the session page —
not a streamed token, a second message in the same turn, tool activity, a new
turn, and not while the reader is at the end either, because a reader at the
end is often still reading the reply above it. Only the person's own actions
scroll:

- **Opening** the session lands at its end, and keeps landing there as late
  layout settles (the dock's measured height, a font, an image decoding)
  until the reader does anything or the conversation changes; what arrives
  after that is the agent's.
- **Sending** a message from the composer scrolls only as far as it takes to
  show the message whole with 100px under it (`REPLY_ROOM_PX`), where the
  Working row and the start of the reply appear, so the conversation before
  stays in view above it. A message taller than the view shows from its start,
  below the compact header. It goes by the message's `messageId`, so a message
  sent again after a failed send is shown too. The sent turn holds that room
  under the message (`SessionTimeline`'s `reservedMessageId`), so the page can
  scroll that far; a reply longer than the room grows below the visible part
  and brings up Jump to bottom. For three seconds after the send
  (`REVEAL_HOLD_MS`), or until the reader scrolls, presses a key or clicks,
  the page keeps the message and its room in view as the layout settles: an
  attached image loading, the composer emptying (it scrolls back, no further
  than where it was), a phone's composer and bottom bar coming back. Only the
  person's side of the turn counts (`PERSON_ITEM_ATTRIBUTE`): the reply never
  moves the page. The reserve goes when a later turn (sent from
  elsewhere) is the newest.
- **The docked composer growing** (a multi-line message, a question card)
  while the end is in view keeps the end in view: the visible part shrank, no
  content arrived. A phone's address bar coming back shrinks it too, and is
  not new content either.

Once content lands below the visible part, **Jump to bottom** appears just
above the composer (`JumpToBottom`): a small round arrow in the shell's
primary colour at the column's right edge, with a dot in the accent blue
that marks something new, the way chat apps offer "back to the latest". It
floats over the conversation's bottom edge without taking room, so showing
it moves nothing. It is the tab stop before the composer, and a
polite live region says "New content below" when it appears. Pressing it
scrolls to the very bottom, smoothly unless `prefers-reduced-motion` is set,
and finishes there if more streamed in meanwhile (only scrolling input — a
wheel, a touch, the scrollbar, a scroll key — stops it on the way); pressed
from the keyboard, the focus moves on to the composer's box, or to the dock's
first control (a question card's answers) while the box is disabled. Reaching the end any way (scrolling,
End, the button) takes the button away; content that arrives after that shows
it again. Content counts as new only when it grows below the visible part by
more than 8px, including what streams in during the reader's own scroll and
what grows inside the sent turn's room, and not when the reader changed it:
disclosures in the conversation (`aria-expanded` — _Show more_, the tool activity rows — and
markdown `<summary>` folds) as they are pressed, and the window getting
narrower or wider. Status rows are not content: the conversation's end is
measured above the Working row, a lost stream's row and a stall
(`SessionTimeline`'s `STATUS_ROW_ATTRIBUTE`), so the button waits for reply
text, a tool call or another item, not for a spinner appearing, changing or
moving. Label,
size, colours and position are constants at the top of
`JumpToBottom/JumpToBottom.tsx`.

The Create agent assist panel's scroll box still sticks to the end
(`hooks/useStickToEnd`, for a scroll box only): while the reader is there it follows the streamed
reply; any scroll up leaves the end and keeps the place, and scrolling back to
within 48px of it, End or sending follows again.

**A long user message is cut to 10 lines** of its own text (`10lh`, so the cut
follows the reader's font size) behind a fade, with _Show more_ centred in the
bubble under the fade, and _Show less_ in the same place at the end of the opened
text, in a row of its own so it never covers a line. It is a button with
`aria-expanded`, tied to the message by `aria-controls`, drawn in the bubble's
foreground (`CollapsibleToggle`'s `onSolid`: the bubble's `--bui-fg-solid` for
the label and focus ring, a wash of it on hover). A continuation's opener
carries the whole earlier conversation, and a pasted log or file can run to
thousands of lines; either would bury the answer under it. A message that fits, or would hide no more than
two lines (a fifth of the cut, `collapseSlack`, the rule `ShowMore` pages by),
is shown whole with no control. The cut is visual only: the whole text stays in
the page for screen readers, selection and copying, and keyboard focus or find
in page reaching past the cut opens the message where the match is. _Show less_
on a message read to its end brings it back into view rather than leaving the
reader in a later turn.

`SessionTimeline` holds which messages are open, keyed by kagent's
`messageId`, so a message stays open when kagent's copy replaces the optimistic
one after sending and when its turn leaves the turn window and comes back with
"Show earlier activity". A reload starts every message cut again. The agent's
messages, tool output and the composer are never cut. The same applies in the
create-agent assist panel, which renders its conversation with
`SessionTimeline`: its opener quotes the system prompt drafted so far, which
can be long.

The pieces (`useCollapsible`, `CollapsibleViewport`, `CollapsibleToggle`) live
in `ui-react` and are the same ones `CollapsibleMarkdown` uses for an agent's
instructions, whose toggle likewise sits centred in its own row under the cut;
the bubble sets `--bui-bg-inherit` to its own fill so the fade
matches it. Tests lay them out with `mockCollapsibleLayout` from
`@giantswarm/backstage-plugin-ui-react/testUtils`.

| Entry                | Where it comes from                                                        |
| -------------------- | -------------------------------------------------------------------------- |
| User / agent message | `role` plus text parts, rendered as markdown                               |
| Reasoning            | a text part flagged `{adk,kagent}_thought` (history before harness 1.1)    |
| Tool call            | a `function_call` data part, with its `function_response` folded in        |
| Delegation           | a `function_call` whose name contains `__NS__`, plus the child's own usage |
| Approval             | ADK's `adk_request_confirmation`, with the user's verdict                  |
| Failed turn          | a task in state `failed`/`rejected`, with the reason from `status.message` |
| Attachment           | a file part, previewed only when its own bytes say it is an allowed image  |

**Calls through Muster are unwrapped** (`unwrapProxiedCall`,
[klaus-gateway#163](https://github.com/giantswarm/klaus-gateway/issues/163)), so
a row names the real tool. A call counts as one of Muster's meta tools
(`readMusterMetaCall`) only when it is known to be Muster's:

- With a kagent toolserver prefix (`<toolserver>.call_tool`), the toolserver
  must be Muster's for the session's agent: `muster`, or the agent's own name,
  which the agent chart gives the RemoteMCPServer that carries Muster (the
  Tools tab's `isGatewayBinding` rule; `musterToolserversOf`). The toolserver
  wraps the payload in one extra `{ arguments: {…} }` level, which comes off
  only when it is the payload's one key.
- Without a prefix, the name alone proves nothing, so the arguments must fit
  Muster's schema for that tool: every key one Muster knows, with its type, and
  the required ones (`name`, `uri`) non-empty.

Another server's `*.call_tool`, or a bare `list_tools` whose arguments don't
fit, keeps the ordinary row, without "via Muster". The same rule counts a
`call_tool` as the tool it called on the Usage page (`reduceSessionUsage`).
Their rows say what the agent did in words and never show the prefix or raw
JSON (`musterCallLine`):

| Meta tool                            | Row                                                            |
| ------------------------------------ | -------------------------------------------------------------- |
| `call_tool`                          | Tool call: connector logo and name, the tool called            |
| `describe_tool`                      | Get tool info: connector logo and name, the tool (`name`)      |
| `filter_tools`                       | Find tools: `pattern`, else `query`, else `description_filter` |
| `list_tools` / `list_core_tools`     | List tools / List core tools                                   |
| `filter_resources`                   | Find resources: `pattern` · `server`                           |
| `get_resource` / `describe_resource` | Get resource / Get resource info: `uri`                        |
| `list_resources`                     | List resources                                                 |
| `filter_prompts`                     | Find prompts: `pattern`                                        |
| `get_prompt` / `describe_prompt`     | Get prompt / Get prompt info: `name`                           |
| `list_prompts`                       | List prompts                                                   |

The connector is named as Customize names it (from the installation's
`MCPServer` CRs, the family for a family member), with its `.status.icon`
through muster-react's `ConnectorLogo`, or its letter. Opening the row shows the
exact tool, the wrapper it ran in (`through muster.call_tool`), the unwrapped
arguments and the result. A `call_tool` payload must be only the wrapper: a
non-empty `name` and no key besides `name` and `arguments`; `describe_tool`,
`get_prompt` and `describe_prompt` need a `name`, the resource reads a `uri`.
Anything else shows the call intact (its name, prefix included, and its raw
arguments) rather than losing arguments. `{ name }` without `arguments` still
unwraps. Tool rows render only in the technical register, inside work
summaries, so they read as in the table, with the tool's exact name less the
`x_<server>_` prefix of the connector the row names beside it ("Tool call:
Cluster Manager create_cluster" for `x_cluster-manager_create_cluster`); a tool
no connector's prefix matches keeps its whole name; the hover title keeps the
whole name, so two servers of one connector family can be told apart. An
approval row is plain:
a meta call reads the same way, with the tool's name in words and without the
connector's prefix ("Tool call: Kubernetes Logs"). The
approval card names a proposed meta call as its row does ("wants to run “Find
tools” for x_github_*") and shows the arguments as Allow sends them, wrapper
included.

The harness's built-ins read the same way, by what they acted on
(`builtinCallLine`); the names and arguments are kagent's ADK's:

| Built-in     | Row                                          |
| ------------ | -------------------------------------------- |
| `load_skill` | Use skill: `name` (or `skill_name`, `skill`) |
| `read_file`  | Read file: `file_path` (or `path`)           |
| `write_file` | Write file: `file_path` (or `path`)          |
| `edit_file`  | Edit file: `file_path` (or `path`)           |

An approval row of a built-in reads the same way ("Approval requested Write
file: notes/records.md"), and the approval card names its target ("wants to
run “Write file” for notes/records.md"), so the person sees which file a write
would change; opening the row or the card still shows every argument. A
built-in call whose arguments name no skill or file, or a proxied tool of the
same name, keeps the ordinary row. The other built-ins (`bash`,
`list_files`, `grep_file`) keep it too.

A collapsed row reads in the text's own font, an ordinary tool's exact name
included, as the meta tools' labels do; only its short argument summary is in
monospace. Opening any tool row leads with the exact tool name in monospace,
above the arguments and the result.

Approvals never fold into work summaries, because they record the user's own
decision. kagent repeats each user message under the **same `messageId`** every
turn, so session-wide dedupe is required; one message can carry prose and
several tool calls, text first.

#### Attachments

A file part renders beside its message and never folds into a work summary.

**The bytes are untrusted and rendered in our origin**, so the declared
`mimeType` is ignored. `readAttachmentPreview` rejects, in order: no payload, a
owner instead of bytes, over 8 MB by length, invalid base64. Only then does
it decode the first 30 bytes to sniff the type and dimensions. Images over 50
megapixels are not previewed. Unpadded, URL-safe and line-wrapped base64 are
normalised. The allowlist is PNG, JPEG, GIF and WebP, and the `data:` URL uses
the **sniffed** type. Decisions are cached on the part object.

**SVG is never previewed**, as defence in depth against a future inline
renderer and SVG's denial-of-service surface; sniffing catches SVG declared as
PNG. A preview opens at natural size in an in-page dialog. Anything else is an
inert chip with name, declared type, size and the reason. There is **no
download link**, and bytes never pass through the markdown renderer.

**A file kagent only linked to is not fetched**, since the host is chosen by
the sender.

No CSP change is needed: `img-src` already has `data:`. Backstage replaces
config arrays, so a deployment overriding `img-src` must re-list `data:`.

**Only the poll renders attachments.** The first stream event of a turn with a
file part (`StreamTurn.carriesFile`) triggers one tasks re-read for that turn.
An image the person sent shows as a thumbnail (see
[Images in a message](#images-in-a-message)); one the agent sent shows at up
to 480 px high.

**Unreadable messages are counted.** `skippedMessages` counts history entries
that failed the schema (artifact and status updates excluded), and the warning
renders even when every entry failed.

#### Workspace setup notices

Before a turn starts, kagent's harness can report on the session's directory
(`Report.TurnNotice()` in kagent's `go/harness/workspace/workspace.go`). The
report arrives as the turn's first `status-update`, an agent message of one
text part, and stays in the task's history, but it is not the agent's reply:
`lib/workspaceNotice.ts` recognises it and the timeline makes it a
`workspace-notice` item, live and from history alike. It renders as an alert
above the agent's name, one summary line per variant, with the per-repository
reasons (git's output) folded under Technical details:

| Notice text starts with                                      | Summary                                            | Severity |
| ------------------------------------------------------------ | -------------------------------------------------- | -------- |
| `Workspace setup failed:`                                    | Workspace setup failed                             | warning  |
| `Workspace setup: this session's directory was set up again` | Workspace setup: directory set up again            | warning  |
| `Workspace setup: these repositories stay at … last sync`    | Workspace setup: _n_ repositories not updated      | warning  |
| `Workspace setup: … they are up to date now:`                | Workspace setup: _n_ repositories up to date again | info     |

One notice can hold several variants, one per line; it is titled by its first
warning, and text it does not recognise is kept and shown as kagent wrote it.
Since it is its own kind, a notice never counts as a reply: not in a
continuation's carried conversation, not as the answer that makes a message
"answered", and not as the Create agent assist's proposal.

kagent does not mark a notice on the wire: no metadata key or extension tells
it from the agent's own status text. `isWorkspaceNotice` therefore recognises
it by the `Workspace setup` prefix, and only on the message that opens the
agent's side of its turn: an agent message of text alone, with nothing from the
agent before it, recorded in history rather than read back from an output
artifact or the completed task's status message. A reply that starts with the
same words later in the turn stays a reply. One case is still misread: a model
reply that is itself the turn's first agent message, is text alone and starts
with `Workspace setup` renders as a notice.

The code also accepts a mark, which kagent does not send today: message
metadata `kagent.dev/notice: workspace-setup` (or the same value under
`kagent.dev/a2a/notice`), read by `readKagentNotice` in agent-platform-common.
A marked message is a notice wherever it sits in its turn. The key is the
example giantswarm/giantswarm#38834 gives, not an agreed contract: if kagent
adds a mark under another key or shape, `readKagentNotice` changes to match.

#### Egress refusals

A connection the egress gateway refused shows on the turn that met it, one
warning per destination ("Outgoing connection to {host} blocked", then "{agent}
is not allowed to reach this address · {time} · {n} attempts"), read from
`agentgateway_atenet_egress_refusals_total` for the Session's actor
(`useSessionEgressRefusals`). The port, scheme and origin are folded under
Technical details.

Once a refusal other than raw TCP shows, `useEgressRemedy` reads the agent;
the remedy is picked by `egressRemedyKind` (giantswarm/giantswarm#38814) in
this order:

| Case                                                        | Remedy                                                     |
| ----------------------------------------------------------- | ---------------------------------------------------------- |
| Raw TCP (any scheme but HTTP(S)), any runtime, for anyone   | No egress setting allows it; use HTTPS if the host has it  |
| Coding Harness, `get_info` reports `toolchains`             | Start a session with a toolchain, or ask the platform team |
| Coding Harness, no toolchains                               | Ask the platform team                                      |
| From Git, HelmRelease outside the agent's namespace         | Changed in Git                                             |
| From Git, agent-manager cannot commit                       | Changed in Git                                             |
| Written live, the person may not update the HelmRelease     | An editor can allow it; links the agent's page             |
| Written live (or by pull request), the person may update it | Add the origin; links the edit page                        |
| The agent or its runtime cannot be read                     | Neutral: ask the platform team; nothing is promised        |

Raw TCP comes first because no one can allow it: kagent's egress declares
HTTP and HTTPS origins only, and agent-manager's `harness.egress.<harness>` is
a list of origins too. Every scheme the gateway labels other than `http`
and `https` counts as raw TCP. Its remedy has no link and needs nothing of the
agent, so a Session whose refusals are all raw TCP reads nothing for it; one
test, `remedyNeedsAgent`, decides both. Where the gateway folded the host, the
remedy is only "No egress setting can allow it." The wording
matches klaus-gateway's Slack notice (giantswarm/klaus-gateway#564); if raw
TCP becomes allowable, both change together.

A coding Harness (every runtime but `kagent`) reaches the platform's list for
it only (agent-manager's `guardCoding`), so it is decided next, from the
fleet's Agent row or the namespace's Harnesses, without `get_agent`. "Outside
agent-manager's directory" is the cheap signal from `get_agent` (`managed:
gitops` and a HelmRelease namespace other than the agent's). While anything
is read (muster's server list included), the warning shows without a remedy;
where agent-manager is not on the installation or `get_info` fails, it gives
the neutral one, and an inline Harness whose runtime the fleet's row did not
read is unknown, never the platform's. Every word of the warning, of a dry
run's refusal and of the form's coding-Harness line lives in
`lib/egressCopy.ts`, for other surfaces that report the same refusal
(klaus-gateway's Slack notice).

### What it cannot show

kagent stores no **tokens/second**, **team**, **trigger**, **linked work
item**, **results** or **evaluation**; do not re-add them speculatively.
Delegation entries are inert, because the child session id is unreliable and
subagent sessions are filtered out.

### The cost and context popover (`SessionContextPopover`)

The chip shows the session's cost where it is known (below), then a divider
and the context window; without a cost, only the context window: a ring and a share when the model's
window is configured, else the raw count ("24.0k ctx"). Without a reading (no
turn yet, or "Not reported" below) it shows the model's name instead, cut with
an ellipsis past 16em ("Context n/a" when the model is not known either), and
its Context used row "Not reported" (with the reason for a turn total). Its
text is set in the normal weight in every state. It is always there, so
the popover stays in reach and the chip does not come and go between turns. The
popover adds the session's model (`spec.model`, when it resolves), its tokens
in and out and its turns.

**It shows a cost only where the cost is real** (`sessionCostOf` in
`lib/sessionCost.ts`): what the session actually costs, or a credible estimate
of it, never a figure the person does not pay. Without one, the chip and the
popover show no cost at all: no "–", no "n/a", no empty slot.

- **Nothing counted, nothing to price.** Before the first usage report (a new
  session, or a first turn on a runtime that reports usage only at its end)
  no cost shows, never `$0.00`.

- **A session on a subscription shows no cost.** A model whose ModelConfig is a
  ChatGPT login (`spec.openAI.baseUrl` is the ChatGPT Codex backend on kagent
  2.0, `spec.openAI.credentialType` is `chatgptOAuth` on 1.x; the person's own
  or the installation's) is paid for by the subscription, not per token. A
  gateway price for its model, or a runtime's API-equivalent figure, is not
  what it costs. While the agent or its ModelConfig is still being read, no
  cost shows either, so the chip does not show one and then drop it.
- **A ModelConfig that could not be read** (or an agent the list could not
  find) leaves a reported cost only: whether it is a subscription is not
  known, and the estimate is not shown.
- **A cost the runtime reports for its turns** (`costUsd`: the claude Harness,
  omp) is shown as the **Reported cost**, and wins over an estimate. Those
  runtimes run on an API key here, and the figure is theirs for this session's
  calls. It counts only when every usage report that counted tokens carried
  one: a session can delegate to an agent on another runtime (ADK) that
  reports none, and a part is no cost of the whole. A reported 0 is a model the
  runtime's own price table does not know, not a free session. Both fall
  through to the estimate.
- **Otherwise an estimate needs the price of the session's own model**: its
  observed $/token on the installation's gateway over the last 7 days
  (`useTokenRates`' `model` tier), applied to the session's tokens in and out,
  shown as **Est. cost**. An agent's or the installation's blended rate (the
  `agent` and `installation` tiers) is another mix of models and is never
  shown, and neither is a model the gateway has not priced. The page asks
  Mimir only for a session whose model is known and not on a subscription.

The popover's cost row carries a one-line basis under it: the model, the
installation and the window of an estimate, the tokens it does not price
(thinking and the like, beyond tokens in and out) and the caveat that an
average can be low for a short session; or that the runtime reported the
figure. In a converted currency it adds that the figure was converted from
USD at the configured rate.
The chip rounds the cost to cents, a price tag's format, for either kind
(`$0.04`, `$1.20`, `$12.35`, `<$0.01` for anything above zero under a cent);
the popover keeps the finer figure (`$0.038`). Costs show in the
installation's configured currency. The usage pages carry the costs over
time.

**Token counts are cumulative billed usage.** Every model call re-sends the
context, so a 4-turn session reached 1.4M prompt tokens across 14 calls. There
is no combined total, because input and output are priced differently.

**Context used is the newest turn's largest model call against a configured
window.** No platform component reports a hosted model's context window, so
the denominator is `agentPlatform.models.contextWindows` (model-name patterns
with `*`, the most specific match wins, served through the signed-in config).
The numerator is `buildTimeline`'s `context`, read by `readUsageReport`:

- ADK writes a usage bag per model call. A call's figure is its reported
  total, else prompt plus output: the output is in the context from then on,
  and both must fit the window.
- A turn's figure is its largest call, never the sum of its calls. Each call
  re-sends the whole context, so the sum over a long turn runs to several
  times the window. The largest call is the newest root-agent call, and a small
  auxiliary or sub-agent call recorded later in the turn cannot undercut it. A
  compaction mid-turn keeps the pre-compaction size until the next turn.
- The newest turn with a figure wins as soon as its first call reports, so the
  indicator moves mid-turn on the API v2 line. Delegated agents' nested usage is
  excluded.
- A task's usage extension (`https://kagent.dev/extensions/usage/v1`) is the
  total of all its calls. It replaces the task's bags in the token counts, and
  a turn that reports nothing else (the claude and codex Harnesses on kagent
  2.0) counts as "Not reported" here.
- On kagent 1.x the claude Harness writes one bag per turn, summed over its
  calls (`numTurns`, with `costUsd`). Only a bag with `numTurns` exactly 1 is one
  call's; any other, a missing or malformed count included, counts as "Not
  reported", and the chip shows the model's name.

No share shows beside a raw count, and a line under the row says why: the
table names no window for the model, or the call was larger than the
configured window (the setting may be too small, or the turn ran on a model the
agent has since left). The share is never capped at 100%.

Some sessions' `adk_usage_metadata` has only `promptTokenCount` and
`candidatesTokenCount`; the total is then derived. A reported total wins,
because it includes separately billed thinking tokens.

### Work summaries and technical detail in place

Each run of consecutive reasoning, tool calls and delegations folds under one
summary (`segmentTurn`, `summarizeWork` in `SessionTimeline/helpers.ts`):
tools counted by name, calls by call, `load_skill` as skills, delegations as
agents; no duration, since kagent records no per-call timing. A single call
folds too (T40). Approvals, questions, messages, attachments and turn endings
never fold. A summary starts folded, also while its run is in progress: the
folded line then turns and counts the steps as they land ("Used 2 tools · 5
steps"), and opening it shows the steps so far, which keep coming. Opened or
closed by the reader, it stays so when the turn ends.

**Technical detail is a fold-out in place, never a view-wide toggle** (PO,
2026-10-10). A row outside a summary reads plainly (`humanizeToolName`) and
folds out its exact call. The pending approval card always shows the exact
arguments Allow would run.

**Tool activity is always there, folded** (PO). There is no switch to hide
it: the folded summary line is quiet enough on its own. A stored
`showToolActivity` value from the switch the page once had is ignored.

**The composer is docked** (T40): `position: sticky` at the end of the
conversation column, offset by `--agent-shell-mobile-bar-height` on phones, and
the column is at least the view's height (`useDockedComposerLayout`).

**On a phone the dock is small.** The box is one line with the context chip
and Send beside it (`ComposerFrame`'s `inline`), and grows to six lines. At
rest the disclaimer sits under it in small type, without the send-key hint. Scrolling back into the conversation, more
than 240px above its end, is reading back (`useReadingBack`): the shell's
bottom bar steps aside (`SHELL_READING_BACK_ATTRIBUTE` on `<html>`,
agent-shell.css) and the box drops its caption but keeps the chip, until the reader is
within 96px of the end again. Only a scroll changes it, never a reply
arriving. The context chip shows only once a turn has reported its context:
it never names the model, which belongs to the agent.

Heading back down a long conversation, on a phone or a desktop (`useHeadingDown`: 600px down
without turning back by more than 24px, more than 96px from the end), the
page offers the same arrow without its dot (`JumpToBottom`'s `quiet`), never
announced. Turning back up or reaching the end takes it away; new content
below adds the dot.

### Pin

The pin toggle uses `usePinnedSessions`, the store the rail and list read.

### The Notification inbox

The shell's inbox (`packages/app/src/modules/agentShell/NotificationInbox`) is
mounted once per shell, around the rail, and shows nothing on classic pages.

- **Bell.** On the rail's Profile row, right of the Profile trigger (above the
  avatar when the rail is collapsed), with a red unread count. It opens an
  overlay of about 400 px beside the rail. On a phone the bottom bar keeps its
  five items: the Profile item carries the count, and its menu starts with
  "Notifications (n)", which opens the overlay as a full-width sheet.
- **Rows.** One per session at most, derived in the browser from the shell's
  own `session-states` read through the row rule
  (`deriveSessionNotificationRow`, agent-platform-common) with the session's
  Notification level and origin: Waiting (any session), Failed and Turn
  finished (portal-started sessions, the latter at All activity only). A row
  shows the agent's Avatar and Display name, the event, the session's name,
  its age, a failure's reason class and a state chip (Waiting, Failed,
  Finished), newest first. Clicking a row opens the session and marks it
  read; its ⋯ menu has "Mute this session". "Mark all read" is one write to
  the seen marks. No text of the conversation enters a row.
- **MCP sign-in row.** One for the person's home installation while any of its
  MCP servers waits for their own sign-in or grant (`auth_required` or
  `reauth_required` in muster's per-user `auth://status`). A server that comes
  with the portal sign-in (`kind: sso`, token forwarding or exchange) never
  waits, not even one that refused that sign-in, because signing in cannot fix
  it: it is out of the row, the unread count, the toast, the desktop
  notification and the sign-in dialog's count, and its connector page says
  what is wrong (see [Connectors](#connectors)). The row reads "2 MCP servers
  need your sign-in", naming the servers by display name, above the session rows (it
  has no time to sort by), with **Sign in**, which marks it read, closes the
  overlay and then opens muster's sign-in dialog over the page (loaded on the
  first sign-in). Muster's `McpSignInProvider` reads the status under the muster
  plugin's query client, every five minutes and when the tab regains focus, and
  quietly: the read never asks for the portal sign-in, stops while the portal
  session is gone (a focus checks again), and the servers' display names are
  read once. A server joins the row only once the status has settled, so a
  fresh portal load, while muster is still connecting the session's servers,
  raises nothing for servers that connect a moment later: not while muster
  reports a server still connecting (`sso_pending`), for at most a minute
  (`SETTLE_WINDOW_MS`), and only when a read at least three seconds after the
  first to report the same servers waiting still does. While a server is
  connecting the status read itself polls every 2 seconds; otherwise, while the
  status is unsettled, it is re-read every five seconds (`SETTLE_REREAD_MS`),
  never while the reads fail or the portal session is gone. A server that stops
  waiting leaves at once. The dialog reads the status once when it opens and
  counts from that read. It lists a provider App (the person's GitHub or
  ChatGPT grant) only while it needs a sign-in, with its Connect, and counts it
  with the servers; an App connected there reads Connected without Disconnect,
  which is on the Profile page's Connections. A sign-in finished in the dialog or on a muster page removes the
  row through the same read. Only the home installation is read, and the dialog
  opens only for it: another installation's muster needs a brokered token, and
  its servers are signed in to where they are used. The row replaces muster's
  corner card and its "Not now": marking the row read is the way to put it
  aside.
- **Read.** A row is unread until its identity is the session's seen mark in the
  notification record. The MCP sign-in row's identity is the installation and
  the set of waiting servers; it is unread while a server waits that the seen
  mark does not name, so a server that starts to wait makes it unread again and
  a sign-in that leaves fewer waiting does not. A server muster then reports
  connected leaves the mark (`replaceSeenMark`, written only while the stored
  mark is still the one read, so a newer mark from another tab or device is
  kept, and tried again a minute after a failed write), so a server signed in to
  and later waiting again (an expired grant) is unread again; a server that
  merely drops out of muster's list stays in it. The session on screen counts as
  seen while the person works in that window (visible and focused); a session
  parked in a background tab, or in a window behind another application, still
  notifies. Opening a row (the MCP row: its Sign in) reports
  `AgentPlatform.notificationOpened`, "Mark all read"
  `AgentPlatform.notificationsMarkedRead`. The unread count prefixes the
  document title through `ShellDocumentTitle` (`useShellDocumentTitleCount`,
  ui-react).
- **Rows from the upstream notifications store.** What other portal features
  send the person through the standard Backstage notifications service
  (`notificationService` in a backend plugin, or a template's
  `notification:send` step) shows as a plain row: a bell icon, the title, the
  description on one line, the age; clicking it follows the link (a link out
  of the portal, protocol-relative ones included, opens in a new tab; a
  same-origin URL loses the app's base path, which the router adds). The
  upstream notifications backend stores them; the shell reads them through the
  upstream `NotificationsClient`, registered by `agentShellNotificationsApi`
  (`modules/agentShell/notificationsApiExtension.ts`) without the upstream
  notifications frontend plugin, whose page and home widget the portal does
  not ship. `useUpstreamRowSource` reads the newest 20 and the newest 50
  unread (a notification sent again for an older scope keeps its first
  `created`, by which the store sorts) when the inbox mounts, again on every
  change the backend announces on the `notifications` signals channel (a
  burst restarts one read), when the overlay opens and when the tab comes
  back into view more than 30 s after the last read. It keeps its own query
  client (`inboxQueryClient`), never persisted: the agent-platform client the
  inbox renders under writes its queries to `localStorage`. These rows keep the
  store's read state: opening one marks it read there, as does the very page
  it links to on screen (its toast followed; a page below it does not count,
  and a toast is still raised there), and "Mark all read" reads the store's
  unread ids and marks those (the store has no call for all of them). A toast
  of a row linking out of the portal opens the overlay instead, since the
  toast's plain link would leave the shell in this tab. A notification sent
  again for the same scope is a new, unread row. A read of the store that
  fails leaves the session rows as they are and shows the plain rows of the
  last read that worked.
- **Sources.** Each source (`InboxRowSource` in `NotificationInbox/types.ts`)
  says how its rows are read: `markRead`, `markAllRead` and `isOnScreen` (the
  page a row is about, which both the toasts and the on-screen marking use).
  The inbox only dispatches. "Mark all read" writes to every source with
  unread rows, waits for all of them and reports
  `AgentPlatform.notificationsMarkedRead` once if any marked something;
  opening a plain row reports `AgentPlatform.notificationOpened` with
  `kind: plain`. When "Mark all read" or a row the person opened could not be
  marked, the overlay says so in a danger alert with Try again (not a toast,
  which the overlay covers), and the rows stay unread; the alert goes once
  they are read, by Try again, a later mark or another tab. Try again marks
  only the rows the alert names, not rows that arrived since, and a "Mark all
  read" that marked part of the rows is not reported again. A row only marked
  because its page is on screen fails quietly and is marked again with the
  next read.
- **Reading.** `useNotifiableSessions` (agent-platform) reads the same query
  keys as the rail's dots: every 10 s while the tab is visible, and on the
  60 s baseline tier while it is hidden. A state for a session the sessions
  list does not know reads that installation's list again, once per session,
  so a session started elsewhere can be named in a background tab too.
- **Interruptions.** The tab's first read is every installation's sessions and
  states; the MCP sign-in row joins when muster answers, quietly unread if that
  is later. Rows unread then are catch-up: one summary toast at most ("2
  sessions need your attention", or "notifications" once a row that is not a
  session's is among them; "Open notifications" opens the overlay) and no
  desktop notification. The tab keeps what it read in `sessionStorage`, so a
  return from a classic page or a reload does not catch up again. A row that
  appears, or changes identity, after that is news when its session was already
  read by the tab or its state changed after the first read; an old wait an
  installation reports late stays quietly unread. News raises a toast in the
  visible tab ("Open session"), none for the session on screen, and more than
  three at once are one toast (the Sessions list on its Waiting filter when they
  all wait). Every inbox toast is a brief heads-up, not something to dismiss:
  it goes on its own after 6 s (`INBOX_TOAST_TIMEOUT_MS`, what most of the
  portal's toasts take; a failed turn's too), held while the pointer rests on
  it, and sooner once its row goes or is read, or its page is opened. One
  raised while the window is visible but not focused counts its 6 s from when
  the window has the focus again. The bell keeps the row.
  The MCP sign-in row is news when a server starts to wait; fewer servers
  waiting only narrows it and raises nothing. Its toast's **Sign in**
  (`#mcp-sign-in`) opens it in place like its button, and so does its desktop
  notification; in the address, `#mcp-sign-in` waits for the sign-in status.
  Toasts stand above the phone's bottom bar, the session's docked composer and a
  wizard's footer (`agent-shell.css`). The upstream toast renders its links as
  plain anchors; the inbox follows a plain click on one inside the app instead
  of reloading the portal, and acts on `#notifications` and `#mcp-sign-in` in
  place.
- **Desktop notifications.** Opt-in per browser from the switch at the foot of
  the overlay (`localStorage`); the browser's permission prompt follows that
  click only. Raised for news while the window does not have focus, silent,
  with the row's identity as the `tag` so several tabs show one, and only for
  rows still unread in the record. A hidden tab can still notify about a
  session another tab shows; the plan accepts that duplicate.

Rows are `InboxRow`s (`NotificationInbox/types.ts`), the shape the bell, the
overlay, the title count and the interruptions read, so a later producer (the
MCP sign-in row, any further producer) adds a source of its own. The session
rows (`useSessionRowSource`) and the MCP sign-in row (`useMcpSignInRowSource`)
are read through the Seen record, together (`useSeenRecordSource`, so "Mark
all read" stays one write to the seen marks); the plain rows
(`useUpstreamRowSource`, `kind: 'plain'`) through the upstream store.

#### Sending a test notification locally

No portal feature sends to the store yet. To see a plain row, send one to
yourself through the notifications backend's API, which takes service
credentials only. Give the local backend a static token for it: add an entry
to `backend.auth.externalAccess` in `app-config.local.yaml`, next to any entry
already there:

```yaml
backend:
  auth:
    externalAccess:
      - type: static
        options:
          token: local-notifications-test-token-0123456789
          subject: local-notifications-test
        accessRestrictions:
          - plugin: notifications
```

Then, with the shell open in a browser, send a notification to the entity ref
of the user you are signed in as (or `"type": "broadcast"` for everyone):

```bash
curl -X POST http://localhost:7007/api/notifications/notifications \
  -H 'Authorization: Bearer local-notifications-test-token-0123456789' \
  -H 'Content-Type: application/json' \
  -d '{
    "recipients": { "type": "entity", "entityRef": "user:default/alex.example" },
    "payload": {
      "title": "Template run finished",
      "description": "Create a Go service",
      "link": "/create",
      "severity": "normal",
      "scope": "local-test"
    }
  }'
```

The row appears, with a toast, through the signal. Send it again with the same
`scope` to see it turn unread again.

### Notification level and the notification record

The actions menu (on the page and on each Sessions-list row) has a
**Notifications** submenu: When action is required, All activity or Muted,
the current one ticked. When action is required (`default`, the level of a
session without a stored one) notifies when the session waits for the person
or fails; All activity also when a turn finishes; Muted never. The submenu
opens beside the menu, towards the page, and over it on a phone. The composer
has no control.

The level lives in the person's **notification record**
(`lib/notificationRecord.ts`, `hooks/useSessionNotificationRecord.ts`), kept in
the `agent-platform` user-settings bucket as two keys, so the frequent writes
never touch the rare ones:

- `sessionNotificationSettings`: per `${installation}/${sessionId}`, `origin:
'portal'` when the portal's `start_session` started it (`useCreateSession`
  writes it on success; kagent's Session names no starting surface) and the
  level (`all` or `muted`; absent is `default`). Muting a session without an
  entry creates one without making it portal-started; `default` drops an entry
  that held only the level.
- `notificationSeenMarks`: per session, and per installation for its MCP
  sign-in row, the mark of the last row the person has seen. The mark is the
  inbox's row identity, opaque to the record. "Mark all read" is one write.

Both keys are bounded per installation, under the user-settings backend's
100 kB request limit: the newest 40 seen marks (a row exists only for the 20
sessions the session-state reader evaluates, so no mark of a row still shown is
older than 39 others), and the newest 200 entries that only record a portal
start (a level the person chose is always kept).

The storage writes one whole value per key, last write wins, so the app's
user-settings storage is our own `RoamingSettingsStorage`
(`packages/app/src/modules/app`), not upstream's `UserSettingsStorage`: a read
the backend does not answer is "unknown", never "absent", and no read is
cached. Every write reads the key first (`useStoredSetting`) and refuses to
write on a read that was not answered, so a tab that wakes up offline erases
nothing. The storage says why a read or write failed (`status`, or `network`
when the backend could not be reached), and a write the person waits on (a
row opened, "Mark all read"; `retry` on the update) is tried twice more, after
250 ms and 500 ms, when that is a 5xx or the network, so a single 503 does not
fail it. A 4xx, an answer that is not JSON, a read that timed out and a mark
of a row on screen are not retried. A retry reads and applies again in the
write's own place in the queue, so a write queued behind it still lands after
it. A shown value stays until a read answers. The storage is created with
the signals API, so a write in one tab reaches the person's other tabs, and
the record is read again whenever a tab becomes visible. Two tabs writing the
same key within one read-and-write still race: the backend has no
compare-and-set.

`SessionsDataProvider` prunes the entries of sessions that are gone, one
installation at a time, when its set of sessions changes and the record names
a session the list does not. It reads the record, then the installation's
sessions afresh through `listSessionsIfComplete`, which answers only for a
complete read (no row skipped, the listing not cut at the backend's 20-page
limit, which the backend flags as `truncated`). Only entries that were in the
record before that read started, and that it does not list, are dropped: no
clock decides. The fresh read happens at most once per installation every 10
minutes.

### The compact header

Once everything above the conversation has scrolled out of view, the header
turns into one compact row at the top of the view: the session's name in a
smaller font, its state, the agent, the pin and the actions menu. The
environment and the start date are left out (`ShellPageExpandedOnly`);
scrolling back up restores the full header.

It is `ShellPage`'s `compactHeader` option, so another long page can opt in.
It is the same header, not a copy: the h1 (the rename button) and the actions
stay mounted once, so focus on them survives the switch and assistive tech
never meets them twice. Compact, the header is `position: sticky` against the
page, and a spacer after it takes the height it gives up, set before paint, so
the conversation does not move. `useScrolledPast` watches a sentinel that
reaches from where the content starts up past the top of the document (the
document scrolls, not a container), so even an instant jump to the top is
seen. The header stays expanded while focus is on a part the compact row
leaves out. A `scroll-margin-top` on everything but the header keeps
whatever is scrolled into view below the compact row, and its fade is off
under `prefers-reduced-motion`. It is a margin on the content rather than a
`scroll-padding-top` on the document: padding counts the stuck header's own
top as hidden, so focusing a control in it scrolls the page to the top for a
frame and back, a flicker.

The header, its spacer and the sentinel are `overflow-anchor: none`:
anchored on the sticky header, the browser would scroll the page when it turns
back into the expanded header, which turns it compact again, a flicker. The
compact header also expands only once the content's start is 24px back in
view (`useScrolledPast`'s `hysteresis`), so a reflow that nudges it a few
pixels cannot flip it.

### Timestamps are absolute here

The detail page shows absolute times (`28 Jul 2026, 10:07 UTC`), because
relative times printed "1 day ago" on every turn of a three-minute session.

### Renaming a session

`useRenameSession` and `SessionRenameDialog`, opened from the actions menu or
the page title (a real `<button>`, with a MUI tooltip because bui's wires only
its own focusable components). The dialog's open state lives on the page
because both triggers share it. kagent truncates derived titles to 20
characters, which is why renaming matters.

**The write is kagent's own rename.** `PUT /kagent/sessions/:sessionId` calls
`SessionService/UpdateSessionName` (`KagentClient.updateSessionName`), scoped to
the caller. The controller allows at most 200 characters, no control characters
and no surrounding whitespace; a rejected name answers 400, and a missing or
foreign session 404. The route and the dialog enforce the same limit
(`SESSION_NAME_MAX_LENGTH`) and trim the name.

Unlike the delete, the invalidations **refetch** and are awaited, so the dialog
closes onto the new name.

### Deleting a session

`useDeleteSession` and `SessionDeleteDialog` (`ConfirmDialog` from `ui-react`).
`DELETE /kagent/sessions/:sessionId` calls `SessionService/DeleteSession` with
the same installation resolution, token and status mapping as the reads. The
controller moves the session to `DELETING`, suspends the runtime and ends it
`DELETED` (reason `user_requested`). The delete is soft: record, tasks and
events stay in the controller's database, and every read answers 404 from then
on. A missing session answers 404.

**There is no permission gate.** A session is not a Kubernetes object, and the
controller derives the acting user from the token, so the action is always
offered on a loaded session and the route **requires** the token. Where
`isUserScoped === false` (see "User scoping"), the dialog warns that the
session may be someone else's.

**Cache handling.** The sessions list is invalidated normally. This session's
own reads are invalidated with **`refetchType: 'none'`** and disabled, because
a refetch would race the navigation and flash "Session not found". Success
returns to the list with a toast; failure keeps the dialog open with the
message.

### Exporting a session

`useExportSession`, the actions menu's **Export session** item. Always
offered, also mid-turn and while the session waits on the person. The file and
its caveats: [Session export format](agent-platform-session-export.md).

No backend route of its own. `KagentApi.getRawSession` reads
`GET /kagent/sessions/:sessionId` and then `GET /kagent/sessions/:sessionId/tasks`
with the session's ordinary read token and returns both bodies untouched
(`totalSize`, `nextPageToken` and rows the timeline's normalizer would drop
included). The session goes first: kagent's task listing answers 403 for a
session that is not the caller's, the session read 404, and only a 404 tells
the person "not found"; any other failed read says why, with the request id.

**Complete or nothing.** The tasks route reads up to 1,000 tasks, fewer for a
session with large messages. When it stopped early it answers with the
`nextPageToken` it did not follow; that token, or a `totalSize` larger than
the tasks returned, saves no file and points to agent-manager's
`get_session`. A session whose context id differs from its id (an older
controller's) is refused too, since its tasks cannot be listed. The file is
written indented by two spaces with `saveFile` (`ui-react`), which the manifest review's
Download and muster's tool result use too. A saved export reports
`AgentPlatform.sessionExported` with its task count in coarse buckets.

### Continuing a session

`SessionComposer` and `useSendMessage`.

A message is A2A v1 `SendMessage` or `SendStreamingMessage` addressed to the
Agent (`tenant`) with the session as `message.contextId` (or the task a reply
names); a message with neither would start a new session, and a mismatched
context is refused. The route is `POST /kagent/sessions/:sessionId/messages`;
`KagentClient` builds the A2A request, so the frontend never sees A2A. **One
active task per session**: a second message during a turn is refused (409), so
Send is withheld while the agent works.

**The agent's namespace and name come from the `Agent` resource, never from
decoding `agent_id`**, because kagent's encoding rewrites `-` to `_`
irreversibly. `SessionRow` carries `agentNamespace` and `agentTechnicalName`; a
session whose agent matches no CR has no addressable agent.

**A unary send answers only when the turn ends**, and the turn survives a cut
connection. `agentPlatform.kagent.turnTimeoutMs` is therefore **30 s**, short
enough to answer before a 60 s proxy in front of Backstage fires a 502/504.

On a timeout or transport failure the backend **checks instead of guessing**:
it reads the tasks (`A2AService/ListTasks`, `hasMessageLanded`) for the
`messageId` it generated. Present answers **202** (message recorded); absent
or unreadable keeps the original failure. Only transport failures
(`mapConnectError`) are verified; kagent's own answers (`NotFound`, 401, 403, a
rejection) are decisions. This applies to unary sends and streams that fail
before their first event, including answers to a confirmation. 202 also keeps
accepted messages out of Sentry when their transport ends early.

**A failed turn is still a 200**, with the reason in `status.message` (for
example an unreachable MCP server, or a provider's `404 … model_not_found`). The
timeline closes such a turn with a failed-turn entry carrying the reason, and
the stream reducer does the same for a failing terminal `status-update`.

**The turn streams as a preview, never as a second source of truth**
(`POST /kagent/sessions/:sessionId/messages/stream`; see "Streaming the turn").
The unary routes remain for other callers, and their verify-not-report contract
is what a cut stream degrades to. The page sends messages over
`…/messages/stream` and answers over `…/answer/stream`.

**A send during an open turn is explained**: kagent refuses it with
`FailedPrecondition` and a `google.rpc.ErrorInfo` whose metadata carries
`reason: KAGENT_TURN_ACTIVE`, and the backend answers a **409**
`TurnActiveError`. The page says the session is still working on the previous
turn and offers to cancel the poll's newest task. The refused text returns to
the box. kagent 1.x gives no such reason, so there its `resource conflict` is
read as one. Any other 409 is a `ConflictError`, shown in kagent's own words.

**A send kagent did not take yet is sent again.** While a suspended session's
runtime is resumed (its workspace volume attached again), kagent refuses a
message without recording it: `FailedPrecondition` with a `google.rpc.ErrorInfo`
whose metadata carries `reason: KAGENT_SEND_NOT_ACCEPTED` and `retryAfterMs`
(giantswarm/giantswarm#39928). The send context (`KagentClient.sendContext`)
reads that detail and answers a **503** `SendNotAcceptedError` with
`Retry-After` and `retryAfterMs` in the body, logged at `info`
(`kagentErrorHandler`); every other `FailedPrecondition` on a send stays a 409. The client names it `SendNotAcceptedError`, never `ConflictError` nor a
transport failure to verify. `useSendMessage` sends the same message again
(`lib/sendRetry.ts`): after 1, 2, 4, then 8 s, or kagent's delay when longer,
for up to 45 s from the first try. Meanwhile the working row says "The agent's
workspace is being restored. Sending again…" and nothing offers Stop, because
no turn runs. Once the 45 s are spent the text returns to the box under
"Message not sent", with Send again. An answer to a question or an approval
goes the same way (`useAnswerConfirmation`), as the same answer with its id:
the question card says the workspace is being restored while it is sent again,
and once the retries are spent "Answer not sent", with Send again, which sends
the answer as it was given. Fixture scenarios `send-not-accepted` and
`send-never-accepted` show both (`docs/fixtures.md`).

### A session whose runtime is lost

A session whose turn ends by asking the person something is **paused**: the
gateway has Substrate checkpoint the actor on the worker's _node_, which holds
the only copy of the agent's working state until the person answers. The
transcript is in kagent's database and survives. When the node goes (spot
interruption, consolidation, node roll), the resume fails, and the gateway
records the turn **failed** with the runtime's text (`actor "ai-…" request timed
out`, or `failed to connect to Session runtime`). Every retry does the same, as
on gazelle on 2026-09-15 (giantswarm/giantswarm#37795).

`readRuntimeLoss` (`agent-platform-common`) recognises two cases:

- **Reported.** kagent marks the `Session` with a `Failure` whose reason is
  `RUNTIME_LOST` and ends such a turn with an A2A error starting
  `runtime lost: <cause>`. Feature-detected; older kagent marks nothing.
- **Suspected.** The newest turn (or a run of turns) failed with one of the
  runtime's texts, or the send's error carries one. The text match is narrow,
  so provider or tool failures keep rendering as themselves. `attempts` counts
  consecutive failures.
- **Suspected from sends that keep timing out** (`source: 'send-timeouts'`,
  `readSendTimeoutRuntimeLoss`). A runtime that crashes on every restore
  (giantswarm/kagent-upstream#858, giantswarm/giantswarm#38771) leaves no trace
  kagent shows: the session stays ready, and the sends never become turns. The
  backend gives up on a send after its 30 s wait for the first event and
  answers 500 `UpstreamError` with `reason: "timeout"`, which the client keeps
  on the `StreamTransportError` (`isFirstEventTimeout`). `useSendMessage`
  counts such sends in a row whose message the history read confirms did not
  land (`countSendTimeout`, against that read, which goes into the
  conversation's cache). A history read that fails too ("cannot tell") does
  not count, nor does anything else: a send that lands or fails otherwise ends
  the run, and so does a turn created since the run began (the conversation's
  newest task changed). From the second, while the newest turn is settled and
  no send is in flight, the notice reads "This session may not be able to
  continue" and offers "Send again to retry, or continue in a new session".
  Each such failure re-reads the session, so a `RUNTIME_LOST` kagent records
  later (about a minute after the first crash) takes the reported path. The
  count is page state: a reload starts it over, and the second timeout after
  it shows the way out again.
  The portal's Gateway must allow this startup budget; the chart's default
  `BackendTrafficPolicy` disables the request and stream duration limits.

`RuntimeLostNotice` explains the loss in the portal's words, with the runtime's
text as evidence only; the failed-turn entry does the same.

**The way out is a new session with the same agent**: "Continue in a new
session" inside the notice (`ContinueInNewSessionButton`, under the notice's
text rather than in bui `Alert`'s `customActions`, which would squeeze the text
at phone width), the same button an answer kagent did not take offers. While
the loss is only suspected, since a cold worker can time out once, the box and
Send stay for the retry and the button is secondary. Once kagent reports the
loss the session takes no more messages: the page shows no box (only the cost
chip under the notice), and the button is the one way on. The new session
carries this one on, as after an answer kagent did not take (see "Carrying the
session on in a new one"): its first message holds the conversation and the
open question if the session waits on one, with any answer the lost runtime
never took. Nothing the box holds goes along. A failed send the transcript does
not hold (kagent refused it before it recorded the turn) is carried as the
newest message, once (`withFailedSend`). The images of the message that never
got its answer (the newest message, with no reply or request after it) go
along, since the conversation names them. It is titled `Continued: <title>`,
and the notice says what the first message will hold and shows the answer,
except while the question card is up and holds it. It follows create, navigate,
send (see "Starting a session"). `SessionDetailRoute` keys the page on the
session, so the new one mounts fresh.

**Only a reported loss marks the session** (`Runtime lost` in the header, the
Sessions table and the rail card); the suspected reading belongs to the notice.

**Deleting** a lost session fails as `Unavailable: Failed to delete Session`,
because kagent's delete suspends a runtime on a node that no longer exists.
`describeSessionDeleteFailure` explains this; a kagent update that skips the
suspend for lost runtimes fixes it. A loss read from timed-out sends says
nothing about the node, so a failed delete there keeps the backend's message.

`e2e/agentlab/session-runtime-lost.spec.ts` proves this with kagent's answers
for one session stubbed at the browser.

### Streaming the turn

`SendStreamingMessage` answers one `StreamResponse` per event: a `task` snapshot
when the turn is accepted, `statusUpdate`s, `artifactUpdate`s (the Go ADK
streams text this way, stamped `{adk,kagent}_partial`) and occasional bare
`message`s. The backend relays each as an SSE `data:` frame with its proto3
JSON and requests the HITL extension (`a2a-extensions` metadata) on every turn.

**The backend relays; the frontend owns the schema.** The streaming route shares
the messages route's reader, opens the stream through
`KagentClient.streamMessage` and interprets nothing; `agent-platform-common`
translates v1 frames and derives the `final` flag from the state. Two transport
details are load-bearing:

- Backstage's global `compression()` buffers `res.write()` until `res.end()`, so
  the relay flush-wraps `res.write`, as `ai-chat-backend`'s router does.
- A send's first event is awaited under `turnTimeoutMs` (30 s), including
  runtime startup or restore. A timeout answers 202 only when the outbound
  message is found in the task history; an absent message or unreadable
  history keeps the transport failure. Subscriptions use the ordinary read
  timeout (10 s). After the first event, only a
  generous duration cap and a client hang-up abort the read; neither stops the
  turn. A stream that dies mid-turn ends with one `{error}` frame.
- `POST /kagent/sessions/:sessionId/tasks/:taskId/subscribe` relays
  `A2AService/SubscribeToTask` the same way, as the person and addressed to the
  Agent the body names, like the stream it stands in for. The controller
  answers the task's snapshot first, then the turn's events; a task already
  over yields its final event. The Agent in the body addresses this call only
  and is never remembered as the session's, and a first event whose context is
  another session's is refused as a 404. A subscription that could not open for
  a reason a retry may fix (unavailable, slow, cancelled, as during a
  controller rollout) answers 200 with one `{error}` frame and logs at `info`,
  so a rollout does not reach Sentry once per running turn. A decision (401,
  403, no such task, a task already over, a controller without the call) is
  its 4xx.

### Stopping a turn

Cutting the stream does not stop a turn, so **Stop** takes Send's slot while the
agent works and the running task is known (from the stream's `task` snapshot or
the poll). It calls `POST /kagent/sessions/:sessionId/tasks/:taskId/cancel` →
`A2AService/CancelTask`: the controller cancels at the harness or quiesces the
actor and records the task cancelled, so the turn stays stopped after the tab
closes. Cancelling a finished turn is not an error. `useCancelTask` invalidates
the conversation. Stop is withheld while a confirmation is open. A failure shows
as **Could not stop the turn**; a 401 (for example after a Backstage pod roll) adds that a
reload signs the tab back in.

**A stalled turn** (no progress for the 5-minute bound, see "Refreshing")
replaces "Working…" with the time of the last progress and a cancel action;
Send stays withheld and Stop stays. Cancelling restores the unanswered message
as a draft (the composer's `restore` path). The page never shows an idle
composer while the newest task is active. A stream silent for the whole bound
counts as stalled too.

**The frontend folds events into a live overlay** (`lib/kagentStreamTurn.ts`)
of `TimelineItem`s plus a live text buffer, mirroring kagent's own UI. Both
executors' dialects are handled: the Python flow streams text on non-final
status-updates with a complete terminal message; the Go flow streams
`partial: true` artifact chunks, a `partial: false` complete message and a
`lastChunk` sentinel. A reply repeated on the terminal status-update is deduped
by adjacent identical text, because only one copy carries a `messageId`.

**The poll stays the source of truth.** A streamed item whose `messageId` a poll
delivered is dropped, and the overlay is discarded once the send's awaited
invalidation shows the canonical history. This also reconciles hidden tabs,
where polling pauses but the stream continues.

**A lost stream is not a lost message**, mirroring the backend's rule:

- Any event means the turn was dispatched; a later failure (the 60 s gateway
  door, a network drop, an in-band A2A error) only ends the preview.
- A **transport** failure before any event (`StreamTransportError`: dead
  connection, 5xx, not a stream) triggers one history read for the sent
  `messageId`. Present resolves as dispatched; absent or unreadable keeps the
  failure.
- A **decision** (4xx, or a gRPC status before the first event) is reported.

**A cut stream is picked up again** (`useStreamedTurn`, for messages and
answers alike). A kagent controller rollout cuts every stream in flight (the
gateway relays `closed pool`) while the turns run on, and a gateway's request
timeout cuts a long one. When a stream ends before its turn has, the page
resubscribes to the turn's task (`KagentApi.subscribeToTask`) and folds the
events into the same preview, so it continues where it stopped. Nothing shows
twice: the snapshot's history is not ingested, and a complete message that
repeats one is recognised by its `messageId`. Only a half-received reply of
Go-executor artifact chunks is dropped at the cut, because the chunks sent in
between are gone and the complete artifact supersedes it; later chunks are
skipped until the next complete artifact, so the preview never starts
mid-word. As the subscription opens, the conversation is re-read for what the
turn said in between. A stream cut before its first event is followed too
once the history read finds the message, since that read names the task.

- The working row says "The live view was interrupted. Reconnecting…" from the
  cut until the subscription's first event. The first try follows the cut at
  once; every later one waits at least 1 s, backing off to 2 and 4 s
  (`RESUBSCRIBE_DELAYS_MS`) while subscriptions keep failing to open or keep
  being cut within 15 s of opening (`STEADY_SUBSCRIPTION_MS`).
- Four subscriptions in a row that fail to open hand the turn to the poll. One
  that opened starts that count again however quiet the turn is, so a route
  that cuts every stream at 60 s is followed through a long, silent tool call.
- A turn is followed over streams for at most `STREAM_MAX_DURATION_MS`
  (30 minutes, shared with the backend's relay) and `MAX_RESUBSCRIBES`
  subscriptions in all, so a chain of fresh relays cannot get around the
  relay's own bound.
- A retry follows only a transport failure or the backend's in-band `{error}`
  (`isResubscribeRetryable`); a decision ends the retries. A turn whose stream
  left it waiting on the person (a v1 pause ends the stream with no final flag)
  is not resubscribed: the answer panel moves it on.
- A stream that ended, or a subscription refused, with a lost runtime's words
  (`isRuntimeLostFailureText`) is not resubscribed: the turn failed with it,
  and the re-read shows the runtime loss (see "A session whose runtime is
  lost"), not a lost stream.
- When the stream cannot be picked up again, the poll takes over: "Could not
  restore the live view. Checking the result…" while the send re-reads the
  conversation, then "Could not restore the live view. The agent is still
  working, and its reply appears when the turn finishes." until the poll shows
  the turn over and its result.
- No usage data is sent about any of this: telemetry records completed writes
  only (`docs/telemetry.md`).

**Confirmations do not stream.** The answer panel works from the polled task's
`status.message`, which is what can resume the task. Answers stream through
`POST …/answer/stream` (`useAnswerConfirmation`).

**Gateway timeouts.** agent-platform-standalone's backstage and kagent
controller routes set `timeouts.request: "0s"`. The Backstage chart's default
`BackendTrafficPolicy` disables request and stream duration limits. A custom
policy must allow the startup budget. A gateway that cuts an established
stream makes the page resubscribe to the turn.

**The sent message appears at once and vanishes by recognition.** The composer
generates the `messageId`, so the optimistic copy is dropped when a poll returns
it (`TimelineItem.messageId`; `id` is positional). "Turns" lags by one until
kagent confirms.

**"Working…"** takes two signals, because neither spans a turn: the in-flight
send covers the first poll's delay (up to 10 s), and `isAgentWorking`
(`plugins/agent-platform-common/src/kagent/kagentSessionState.ts`) covers the
rest. `isAgentWorking` requires:

1. the newest task in an active state;
2. not one of `AWAITING_INPUT_STATES`, compared on the normalised `state.key`,
   never `state.raw`;
3. a state change within `ACTIVE_MAX_AGE_MS`.

The badge still reads "Working" in case 3, because it reports kagent's state.
The age is judged against `dataUpdatedAt`, not `Date.now()`, so it expires
without a re-render and never claims progress without data.
`ACTIVE_MAX_AGE_MS` and `readNewestTaskState` live in `kagentSessionState` so
the indicator and the poll tier agree, except that a state without any usable
timestamp counts as working but polls on the baseline.

**The composer is withheld with a reason** on a read-only shared session
(`detail.readOnly`), when the agent cannot be found, and when a pending request
cannot be read. During `input-required` or `auth-required` it stays disabled
with the answer card attached, because a plain message would leave the task
pending. During a turn only sending is withheld: the box stays editable, and a
failed send's text goes back ahead of any new draft.

**Focus.** The composer takes focus when the page was reached by starting the
session (`autoFocus`). A question takes focus when it appears; an approval
never does, so a stray Enter cannot approve a tool call. Focus returns to the
composer afterwards, which is why the panel is passed as the composer's
`attachment` instead of a separate branch.

**Keys.** Enter sends, Shift+Enter inserts a newline, Cmd/Ctrl+Enter also sends,
and an Enter committing an IME composition is ignored (`lib/sendKey.ts`, shared
by both composers and the answer panel). The field clears on submit; on failure
the text returns, keyed by attempt id, without overwriting an edit.

**Limits.** Messages are capped at 32,000 UTF-16 code units (ours; kagent
validates nothing), in the route and the box. The backend's JSON body limit is
256 kB, so 32,000 CJK code units (about 96 kB) never hit a 413; the routes
under a session's `messages` take 5 MB, for images.

#### Images in a message

Both composers take images, pasted or dropped on the box. They show as
removable thumbnails above the text and go with the next message as A2A `raw`
parts (`mediaType`, `filename`) after its text part. The session page's
composer, the home and Sessions composer (`StartNewSession`) and the New
session dialog take them; the meta-agent hand-offs and `CreateAgentAssist`
stay text only. A new session's images travel to the session page with the
prompt, held in memory under a key in the router state
(`stashHandoffImages`, emptied once read), never in the router state itself.
There is no button to attach images with.

- **Paste** attaches only a clipboard without both plain text and HTML: a
  spreadsheet or word processor copies a picture of the selection beside its
  text, and there the text is pasted as before. A pasted image is called
  "Pasted image" (browsers call each one `image.png`); a name already
  attached gets " (2)", " (3)", … so every remove control is announced apart.
- **Drop** reacts to drags that carry files only, so dragged text still lands
  in the box. While the composer is on the page — also while it is disabled
  or a session is being created — a file dropped anywhere else is refused
  instead of opened by the browser in place of the page. Desktop only; on a
  phone, paste remains.
- **Types** are read from the bytes (`sniffImageType`), never the name: PNG,
  JPEG, GIF, WebP — what the transcript previews. Anything else is refused
  with a message naming them.
- **Every image is drawn and encoded again** (`prepareImage`), which strips
  its metadata (a photo's GPS position, device and times would otherwise reach
  the model provider and the transcript, which share links show; the recorded
  orientation is applied first) and bounds it to 2,000 px on its longer side:
  models scale larger images down themselves, and Anthropic refuses images
  over 2,000 px in a request with more than 20 and over 8,000 px in any.
  PNG, JPEG and WebP keep their format, falling back to PNG where the browser
  cannot encode one; a GIF is sent as a PNG of its first frame, all the models
  read of one. A browser without `createImageBitmap` and canvas encoding cannot
  attach images and says so.
- **Caps** (`kagentMessageLimits.ts`): 2 MiB per image, 4 images and 3 MiB per
  message, 50 images and 16 MiB per session (the person's images; a file the
  agent produced does not count). The message cap is kagent's narrowest hop:
  the controller relays to the runtime over gRPC with the 4 MiB default. The
  session caps exist because every turn sends the model the whole
  conversation, base64-encoded: Anthropic refuses a request over 32 MB or with
  more than 100 images, and agentgateway buffers an LLM request up to 32 MiB.
  The composer checks them as images are attached and again before sending
  (a failed message's images put back beside newer ones can be too many
  together, which blocks Send with the reason). The backend checks them all
  again: each image's bytes against its type and its header's dimensions, and,
  for a message with images, the session's own (one read of its tasks).
- **Agents that cannot take images** (`imagesUnsupportedReason`): kagent's
  Claude Code and Codex runtimes accept one text part per message and fail
  the turn otherwise, and its Go ADK runtime hands images only to OpenAI,
  Azure OpenAI, Foundry, Anthropic (also on Vertex AI) and Gemini models; its
  Ollama, Bedrock, Mistral and SAP AI Core adapters drop them silently. The
  composer says so on a paste or drop, from the agent's Harness runtime
  (named or inline) and ModelConfig provider. While either is not read yet,
  it says it cannot tell yet rather than guess. A custom (`byo`) runtime is
  given images. Whether a given model takes images is recorded nowhere in
  kagent: an OpenAI-compatible endpoint serving a text-only model refuses the
  turn, and the failure path hands the text and the images back to the box.
- **Sent again.** A stalled turn's message comes back with its images when
  the turn is stopped, and a lost runtime's new session takes the unanswered
  message's images with the conversation.
- **The transcript** shows a sent image after the message, as a thumbnail
  (at most 240 × 160 px) that opens at full size; the optimistic copy of a
  message in flight shows its images the same way, from the composer's
  preview. Each poll re-reads the images with the conversation, which the
  session caps also bound. A conversation too large for one `ListTasks`
  answer (the controller's 16 MiB) is read in halved pages; the size that
  fitted is kept for the session's next reads, and a read makes at most 100
  calls. The page token is the last task's id, so it holds across sizes.

The chart's ingress raises `nginx.ingress.kubernetes.io/proxy-body-size` to
`6m`, because ingress-nginx refuses a body over 1 MB by default. A deployment
that replaces the chart's ingress annotations, or fronts the portal with
another proxy, must allow the same.

### Answering the agent's question

A question is a task in `input-required`, and only an answer moves the session
on. The detail page attaches an **answer card** to the docked composer (T40)
and disables the box, as kagent's own UI does. The card prints the question,
pages several questions and sends all answers together. The timeline keeps the
question and the reply or decision.

#### A reply that does not name the task strands the agent

The controller decides what a message continues from the task it names
(`SendMessageRequest.message.taskId`, set by `KagentClient` for an answer).
Without a task id, kagent opens a new task: the agent reads the words, but the
suspended call never gets its function response, the old task stays
`input-required`, and the model history keeps a `tool_use` without a
`tool_result`.

**klaus-gateway had this bug when observed** (on the earlier JSON-RPC wire): it
sent `params.taskId` (`pkg/a2a/kagent_client.go`), which no A2A version has. On
an internal installation, three questions answered from Slack left seven tasks,
three stranded; the same session answered here held one task. The fix is to
move the id onto the message.

Naming the task requires a matching `contextId` and a non-terminal task, so an
ordinary reply sends **no** `taskId`.

#### The wire format

Human-in-the-loop is the negotiated A2A extension
`https://kagent.dev/extensions/hitl/v1`. The backend requests it on every turn
(gRPC metadata `a2a-extensions`). A suspended task's `status.message` then
carries in its `metadata`, under the extension URI (also listed in
`message.extensions`), a `tool_approval_request` (`tools[]` with `id`, the
proposed `call_id`, `name`, `args`), an `ask_user_request` (`id`, `questions[]`
with `question`, `choices`, `multiple`) or a `url_elicitation_request` (`id`,
`server`, `message`, `url`, and `elicitation_id`, the MCP `elicitationId`). The
last is an MCP server's URL elicitation, such as muster's sign-in link for a
backend the person has not connected or its approval page for a tool call that
asks, from a runtime that relays MCP URL elicitations (the claude and codex
Harnesses, the Go ADK). Its reply is a `url_elicitation_response` with `action`
`accept` (an approval: the person is done at the page) or `decline` (a
rejection). Without the negotiation there is nothing to answer.

The reply names the task (`taskId`) and carries the typed response in the same
place. The page sends it over `SendStreamingMessage`
(`POST /kagent/sessions/:sessionId/answer/stream`, `useAnswerConfirmation` →
`useStreamedTurn`); the unary `…/answer` remains. Prefer the stream: a unary
answer is held for the 30 s turn timeout and returns `202 pending`, and on the
kagent API v2 line that deadline cancelled the resumed turn.

```json
{
  "message": {
    "messageId": "<uuid>",
    "role": "ROLE_USER",
    "taskId": "<the input-required task's id>",
    "parts": [{ "text": "Rideable proof-of-concept" }],
    "extensions": ["https://kagent.dev/extensions/hitl/v1"],
    "metadata": {
      "https://kagent.dev/extensions/hitl/v1": {
        "type": "ask_user_response",
        "id": "<the request's id>",
        "answers": [{ "answer": ["Rideable proof-of-concept"] }]
      }
    }
  }
}
```

The controller validates a reply **strictly** (every tool decided once, every
question answered, the `id` echoed), so the backend builds it from **the
request the controller recorded** (`GetTask` first), never from the browser's
claims. The browser sends only approve or reject and, for questions, the
answers in order.

The browser also sends `askedIn`, the `messageId` of the status message it
answers (`PendingConfirmation.askedIn`). Slack answers the same task, so by
the time an answer arrives the task may have been answered there and paused
again: it keeps its id but asks in a new status message. The backend then
refuses the answer with a 409 instead of applying it to a request the person
never saw. An answer without `askedIn` is checked against the task's state
alone.

- **A tool approval decides every requested tool at once**: the one verdict
  applies to every `tools[].id`. A rejection carries the reason on each; an
  approval carries none, since the controller refuses one.
- **`answers` is positional**, and each `answer` is an **array even for one
  choice**. Fewer answers than questions is a 400. A question cannot be
  rejected, because the controller refuses an empty answer.
- **An answer carries the choice's text, not its index.**
- **The text part is transcript-only**: the user's words, or a plain rendering
  of the decision.

`agent-platform-common` translates the typed request into the ADK-style
confirmation call the panel and timeline read (`adk_request_confirmation`,
`ask_user`), and the typed reply into the `decision_type` part, so nothing above
the parsing layer knows the extension.

#### What the question looks like, and what the panel does with it

`readPendingConfirmation` (`lib/kagentHitl.ts`) reads the suspended task's
`status.message`, never `history`, because a request stays in history after it
is answered. It reads **the task whose state is the session's state**
(`findNewestStatefulTaskIndex`), not the newest `input-required` task: sessions
answered through klaus-gateway hold stranded `input-required` tasks behind a
completed newest one.

`originalFunctionCall.name` discriminates:

- **`ask_user`** — questions, each a choice list (checkboxes when `multiple`)
  or free text.
- **anything else** — a tool permission, answered with Allow or Decline.

Enter sends from any answer control (Shift+Enter for a newline), handled per
control rather than on the `<form>`, where react-aria would also turn Enter on
Decline into an approval. In the decline reason box Enter confirms the decline.

**Every question gets a free-text box.** Choice lists are not exhaustive, and
typed words reach the agent inside the `answer` array (only the message's text
part is discarded). A question can be answered with a choice, text or both,
sent choices first.

A `url_elicitation_request` is read off the status message's metadata
(`readUrlElicitationRequest` in `agent-platform-common`) and renders in place
of the question card (`UrlElicitationPanel`).

**Muster approval, decided in the chat.** A link to the session installation's
muster approval page (`/approvals/<id>`, on muster's `publicUrl` else its
endpoint origin) shows the request inline (`InlineApproval`). The muster backend
reads it with the person's token (`POST /api/muster/approvals/view`) and the
card shows everything muster's view and the decision's digest cover (a test
fails when a field is neither rendered nor deliberately left out). The card is
an `InfoCard` with `dividers`: the request's heading over a rule, Approve and
Decline in a footer under one. Its rows are `FactList`s: agent, connector and
tool (with the `EffectBadge` when it changes things), what changes, then the
agent's stated reason with a note that it is only the agent's claim.
_More details_ (`TechnicalDetailsFoldOut` with `onSurface`: outlined, on the
card's own surface rather than bui's darker next level; closed at first, its content
mounted only while open) holds the caller
kind, acts for, setting, session (as muster sends it: its first eight
characters), client, installation, expiry, the SHA-256 and the _Input_ block:
muster's canonical arguments, indented, in a code font, every character kept
and shown in full; a string's `\n` stays visible and breaks the line; _none_
without arguments.

A warning names the asking agent unless muster positively names the
conversation's agent (`askerNotice`). Another agent can ask here: muster passes
on the URL elicitations of the servers behind it, so a link in the chat can be
any pending request of the person's, and an agent the conversation's agent
hands work to asks in its own session binding's name. The warning says to
approve only when the request is expected here, and otherwise to decline.

The backend uses `core_approval_get` and `core_approval_decide` through the
installation's MCP `call_tool`, with a separate client for each interaction.
The current person's bearer and projected workload token are HTTP headers only;
they do not enter tool arguments or a shared MCP client cache. Muster retains
ownership, digest, expiry and one-time decision enforcement.
The backend validates the tools' structured `view`, `status` and `refusal`
answers, including required display fields and nested entries in the shared
approval view contract. A malformed view offers browser recovery instead of
reaching the card. One ten-second deadline covers discovery, initialization, the operation
and session cleanup. Authentication failures, HTTP errors, protocol failures,
invalid answers and timeouts retain distinct refusal reasons. After an
unconfirmed decision, use _Open in muster_ to check the request before deciding
again; the backend never retries it.
The card says _Could not confirm the decision_ when it has no confirmed outcome;
a lost response does not establish that the decision was refused.

- _Approve_ and _Decline_ come last and decide only on click. They are inert
  until in view for a second; _Approve_ does not wait for _More details_ or
  collapsed values to be opened (the person is responsible for what they
  approve, and the audit records it), and the digest covers the full request. Each approval link gets its own card.
- The muster backend posts the decision (`POST /api/muster/approvals/decision`)
  with the person's token, the portal's workload token
  (`X-Muster-Approval-Client`) and the digest of the shown view. muster refuses
  when the request changed, the token is not the person's own, the portal's
  OAuth client is not in `approval.trustedClients`, the workload token is
  missing or not allowed to `decide`, or the request is someone else's, expired
  or decided; the card says so. On success the chat answers the elicitation
  (`accept` or `decline`) and the agent continues.
- Where muster shows nothing (portal not trusted, muster unreachable, an
  installation other than the portal's own), or the request is over, the card
  says why and offers _Open in muster_ (new tab), _Done_ for after deciding on
  muster's page, and _Not now_, which answers `decline`. After muster refuses
  a decision for a reason a retry may not fix (unavailable, an untrusted
  workload, the decision could not be sent), the card offers the same three
  beside _Approve_ and _Decline_, which stay for a retry. Until then, while
  the card can decide, it offers no second way to. A request muster already
  approved or declined offers _Continue_ only.
- Fixture mode: the approval-link session on the first fixture installation
  ("Merge the pull request once its checks are green.") is asked by the
  session's own agent; the one on the other installations ("Hand the merge to
  the release helper once the checks are green.") by another agent, which
  shows the card's note on another agent.

Deploy Muster's MCP approval tools before this portal backend. An older Muster,
a hidden tool or an MCP refusal does not trigger a retry through its HTTP
decision endpoint; the existing _Open in muster_ browser flow remains available.
The card, kagent's A2A pause/resume and the normal connector sign-in flow keep
their existing roles. These application tools do not claim an upstream MCP
approval exchange or human-presence guarantee.

The main-login path still presents the portal's OIDC ID token through the
platform's trusted-issuer configuration. Moving this path and connectors to
resource-bound OAuth access tokens is tracked in
[giantswarm/giantswarm#39584](https://github.com/giantswarm/giantswarm/issues/39584).
Using MCP tools does not complete that migration or establish full compliance
with the [MCP authorization profile](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization#access-token-usage).

**Any other URL elicitation** renders as one generic prompt: the server's
`message` as heading (else "<server> asks you to open a page so the agent can
continue."), _Open_ naming the link's full host, _Done_ (`accept`) and _Not now_
(`decline`). The card of muster's connector sign-in start names the server and
shows the full address (`ExternalUrlDescription`, as the consent dialog does; MCP
elicitation, safe URL handling), and its _Open_ opens it at once in a new tab.
Other links, muster's approval page included, go through the external URL
consent dialog. The prompt decides nothing;
the agent retries the call.

**The agent's link message.** kagent also writes the wait into the
conversation as the agent's message ("<agent> asks you to open a link to
continue." and the whole link). While the card decides a muster approval
here, the session page leaves that message out (`inlineApprovalMessageId`):
the card says all of it, and the raw link would be a second way to decide.
Everywhere else the link stays, and a link in agent prose wraps with the
sentence (`ExternalLink display="inline"`; `WithNewTabHint` lets a long last
word such as a bare URL break, holding only its last characters to the
new-tab icon), so a long link never widens the page.

**Return and sign-in handoff.** A link to muster's sign-in start
(`/oauth/proxy/start`) with an `elicitation_id` opens with `redirect` set to the
session page plus `elicitationReturn=<random value>` and the `elicitationId`;
the tab keeps the value (`sessionStorage`) with the elicitation, task, page and
person. The returned tab tells the others (`BroadcastChannel`), clears both from
the address and closes; only the opening tab answers `accept`, once, for that
elicitation, task, page and person. A visit with an `elicitationId` alone, or an
unknown value, does nothing. The tab opens during the click and is pointed at
the page once the portal has a one-time handoff ticket (`POST
/api/muster/handoff`, muster `POST /handoff-tickets`), carried as `handoff` and
redeemed once within 60 seconds. Without a ticket the start signs in as before;
a blocked tab falls back to the consent dialog.

When the session waits but the request cannot be read (unrecognised payload, or
no task id), the panel is withheld and the page says so.

#### A connector sign-in in the conversation

An agent that calls `core_auth_login` gets muster's sign-in link
(`…/oauth/proxy/start?state=…`) and passes it on, in a message or an `ask_user`
question. `ConnectorSignInLinks` (around the session column) shows such a link
as **Sign in to <connector>**, with the new-tab icon, in place of the URL,
wherever `MessageMarkdown` renders it. Only a link muster issued in this session
counts: the answer of one of the session's `core_auth_login` calls, for a server
among the installation's MCPServer CRs (`lib/connectorSignIn.ts`). The agent's
own text never makes a link a sign-in. A link muster no longer honours (10
minutes) says so and asks for a new one, unless its sign-in is already under
way: muster's limit is on starting the flow, so the wait stays (without the
stale link to reopen). kagent stamps every item of a turn with the turn's latest
time, so the age is counted from the earlier of that and when the tab first saw
the link. A link first seen in history can still be older than it looks;
muster's own page then says it expired.

The link opens in a new tab with `redirect=<this session page>?connector-sign-in=<id>`.
muster sends the browser there only after a successful callback, adding
`server=<name>`, when the portal is on its `postLoginRedirectAllowlist` (every
portal domain is, where the gateway runs on-behalf-of connectors). A denied
consent or a failed code exchange ends on muster's error page instead. The
returned tab tells the session's other tabs over a `BroadcastChannel`, removes
the parameters and closes where the browser lets it. A return that does not
name the link's server finishes nothing. Where muster drops the redirect,
**I've signed in** beside the wait does the same by hand. Each link's progress
and when the tab first saw it are kept in `sessionStorage`, so a reload keeps
the wait.

Once done, the action reads "Signed in to <connector>". When the question the
session waits on carried that link, the tab that started the sign-in answers it
through `useAnswerConfirmation`: with the one choice that says the person signed
in, or a sentence for free text (`signedInAnswer`). It answers once per
question, and only while the question card is up with no answer under way: not
in a session the page says cannot go on. Several questions, no fitting choice
or more than one leave the question open, and the action says why.

#### An answer kagent does not take

The streaming answer route waits up to `turnTimeoutMs` (30 s) for the resumed
turn's first event. If that wait or the transport fails, the backend checks
the answer's message ID in the task history. A recorded answer returns
`202 pending`; an absent answer or unreadable history keeps the original
transport failure. An approved tool can run before the agent speaks.

So an answer whose stream says nothing (a 202, or a stream that ends without an
event) is checked against the history (`useAnswerConfirmation`,
`ANSWER_TAKEN_WAIT_MS` 15 s, read every 3 s through the conversation's own
query). It counts as taken once it is in a task's history, or once the answered
task has left `input-required` or asks in a different status message (a
follow-up question keeps the task id; `PendingConfirmation.askedIn` names the
message that asked). A read that does not show the task, or a wait whose reads
all failed, cannot tell and leaves the turn to the poll; a read that fails
after one that could tell does not overturn it. A task still waiting on the
same request without the answer at the end of the wait fails the answer with
`AnswerNotTakenError`.

While that request stands, the page treats it as the end of the session, as it
does a reported runtime loss: "Could not resume this session" replaces the
answer card, the page shows no box, and the notice offers "Continue in a new
session". The notice shows a question's answer and says what the new session
will start with; the answer goes when a late resume moves the task on, and the
notice with it. Where no new session can be offered, the notice says where else
to go. No retry is offered, because a second answer goes the same way. Any
other answer failure (a refusal, a 5xx, a lost connection) keeps the card with
"Answer not sent" and its retry. kagent marks nothing, so the session keeps its
"Waiting for you" state in the list and the rail, and a reload shows the card
again.

#### Carrying the session on in a new one

A new session has an empty model history, so the new session's first message,
after an answer kagent did not take or a lost runtime, carries the
conversation (`buildContinuationPrompt`, `lib/continuationPrompt.ts`), built
from the page's timeline, which holds the whole task history:

- a first line naming the session it continues,
  `[Continues session <installation>/<session id>]` (see below);
- a short framing for the model: this continues a session that could not be
  resumed, the earlier conversation follows, oldest first, then the open
  question and the answer;
- every message as `User:` or `Assistant:`, each cut at 4,000 characters;
  questions the agent asked once (its prose echo of an `ask_user` is dropped),
  and tool approvals with their verdict;
- tool and agent calls **by name only**, consecutive ones on one line
  (`[Assistant used tools: read_file, search (2×)]`): results can be any size,
  and the new session can call a tool again rather than trust a stale result;
- attachments by name and failed or stopped turns, one line each; not the
  model's reasoning;
- the open question with its choices, then the answer when there is one. An
  approval's words are never carried, and nothing the person types: the
  session shows no box once it cannot go on, so the person writes their next
  message in the new session.

The message stays within `MESSAGE_TEXT_MAX_LENGTH` (32,000 characters), the
send route's bound. The question (each cut at 4,000 characters, as are its
choices) and the answer come first; the conversation gives way from its oldest
end and says how many messages it left out, and the notice says how many of
them the new session gets, or that none fit; the page builds the message once,
so the start sends what the notice counted. The framing says what the message
ends with: the question and the answer, the question alone, or the
conversation. The open question is found in the timeline by what it asks,
so an answered question whose verdict the timeline could not read stays in the
history. A session that was itself a continuation is carried on with its first
message expanded into entries (its earlier conversation, question and answer),
not clipped as one long message; an older continuation's `## My reply` (the
box's text, which earlier versions carried) comes back as the person's message.
The session is titled
`Continued: <this session's title>`, with one prefix however often it is
carried on.

**The marker line.** The first line is one bracketed line, so it reads plainly
to the model and wherever the raw text shows (Slack, kagent's UI). The session
page recognises it only at the very start of the session's first user message
(`readContinuationMarker`, `splitContinuation`), takes it out of the message
and shows a "Continued session" banner above the conversation instead: "This
session is a follow-up to an earlier session on <installation>", linked through
`sessionDetailRouteRef` (the installation may differ from the session's own).
The one-visit "Prepared by the portal" caption is not used for it. The rest of
the message, the carried conversation, is cut like any long user message. Links
inside any bui `Alert` in the shell are underlined and take the shell's link
colour (`agent-shell.css`), so they read as links on every alert background. An
installation or session id outside `[a-z0-9-]` and `[A-Za-z0-9._-]` is not
written, so a marker always reads back as written.

### Starting a session

A session starts from a **composer** with a prompt and an agent; there is no
separate new-session form. Both composers use `ComposerFrame` from `ui-react`.
Every entry point creates through `useCreateSession`: the home screen at `/`
(`AgentPlatformHome`), the command palette (`NewSessionDialog`), the sessions
list's first-run card (`StartNewSession`), the agent page's dialog, a lost
runtime's or a failed resume's "Continue in a new session", the meta-agent
hand-offs ("<verb> with <agent>", `useMetaAgentHandoff`) and
`CreateAgentAssist`. The composer grows with its content and never shrinks back.
Enter starts.

The home screen's composer keeps its unsent prompt and the chosen agent as a
draft (`StartNewSession`'s `draftName`, through `useSessionDraft`):
`sessionStorage` under `gs-draft:agent-platform-new-session:<userEntityRef>`,
so each tab keeps its own and a reload, a sign-in that leaves the page or a
link followed in the tab gives them back. `StartNewSession` holds the prompt
and the composer shows it (`prompt`), so a restore sets it without remounting
the composer. The draft is read a moment after the page renders (the person's
identity first): what the person typed or picked meanwhile stays, the rest is
restored. The agent kept is the one the person picked, else the restored one,
else the composer's preselection, which never replaces a restored agent that is
not read yet. A `?agent=` link goes ahead of the restored agent, which goes
ahead of the installation's default agent (agent-manager's `get_info`
`defaultAgent`; listed first in the picker, marked Default), which goes ahead
of the last agent used. A default that arrives after the person typed or
picked does not replace the agent shown. `?agent=` takes an agent id
(`<installation>/<namespace>/<name>`) or `<namespace>/<name>`. A
`<namespace>/<name>`, or an id whose installation is none of the portal's
configured installations (the name agent-manager's `get_info` reports may
differ), matches by namespace and name among the agents in scope
when exactly one agent has them; when several do, none is selected. A linked
agent that is not selected is said in a warning above the composer, by cause
(not found, several matches, cannot start, its environment unreachable,
switched off in Cluster access or outside the selected environment), once every
environment has answered, until the person picks another agent or closes it.
The warning repeats the `?agent=` value only when it reads as an agent
reference, cut to 80 characters. A linked agent that arrives late replaces the
agent shown even after the person typed, unless they picked one. `#prompt=` (in the
fragment, so the brief never reaches a server) prefills the prompt (trimmed, at
most 2000 characters, never sent by itself, marked "From a link"), puts the
focus in the field with the caret after the text once the linked agent is
settled, unless the person has pressed a key or a pointer on the page by then,
wins over a stored draft with a Restore offer, and is removed
from the address once read; Sentry breadcrumbs and event URLs filter it. The link
format: `/?agent=<id>#prompt=<url-encoded brief>`. In agent replies, such a
link opens in the same tab; other portal links open in a new tab. The images, the workspace and the toolchains are
not kept. The draft is removed once the session is created; a failed start
keeps it. A connector sign-in from the notification inbox (`McpAuthDialog`)
never leaves the page: it opens the provider in a new tab
(`useServerSignIn`).

A start that muster refuses for want of the person's sign-in to agent-manager
shows `ConnectManagerAlert` above the box. The refusal is the error of
`useCreateSession`'s mutation, which the caller keeps until the next start, so
the composer clears it itself once the sign-in lands (`ServerSignIn`'s
`onSignedIn`, once per landing: muster's status moves to connected, or a click
on Sign in finds agent-manager connected already). Where the sign-in was made
in this tab (`SignedIn.here`: a sign-in page this tab opened, or that click),
the refused start goes again, as after a workspace's provider sign-in, while
the agent and the prompt are the ones refused. A sign-in made in another tab,
read when this one is focused again, only clears the alert: two tabs with the
same refused prompt never start two sessions.

Every other page and dialog that shows `ConnectManagerAlert` (for
agent-manager, cluster-manager or model-manager) follows one rule once the
sign-in lands:

- A read or a dry run behind the alert is read again. A query under
  `['muster', …]` is, by itself: the sign-in invalidates every muster query.
  A dry run made through a write hook (the node pool, model backend and
  cluster forms and dialogs) is asked again from the alert's `onSignedIn`.
- A write's refusal (the hook's or the mutation's failure) is cleared from
  `onSignedIn` (`reset`), so the alert goes; the write itself is the
  person's to press again, on the dry run they see. Nothing that deletes or
  removes is ever sent again by itself. Only the session start goes again by
  itself, and only in the tab the sign-in was made in.
- The alert words a missing sign-in as one only where muster asked for it:
  its 401 with `server_sign_in_required`, read where the error is classified
  and kept on the failure as `signInRequired`. Any other not-connected answer
  (a tool not found, a server down) keeps muster's answer in sight. The
  `needsGitHub` variant takes no `onSignedIn`: agent-manager is connected
  there, and a click finds it so without the GitHub authorization.

#### Create, navigate, then send — in that order

1. **agent-manager's `start_session`**, through muster as the person
   (`AgentManagerClient.startSession`, `musterApi.callTool(…, installation)`),
   with the agent's namespace and technical name, the title as `sessionName`
   and a **`requestId`**, and **no message**: agent-manager creates the
   Session (`CreateSession` on the Agent, which names its Harness) and sends
   nothing.
2. Navigate to the session's page with the prompt in the router state.
3. The **detail page** sends the prompt as the first message.

**One way to start a session.** Every surface (the portal, Slack, any MCP
client) starts sessions through `start_session`, the one place where an agent
and, optionally, a workspace grant meet, so no surface can skip a workspace's
access check. A start in a workspace passes the grant the workspace-manager's
`authorize_workspace` returned for the person; every other start passes
`noWorkspace: true`, since agent-manager starts a call that names neither in
the agent's **default workspace**. The composer and the New session dialog
preset their workspace select to the workspace the person last chose with the
agent in this browser, else to the agent's default (its
`agent-platform.giantswarm.io/default-workspace` annotation), else to "No
workspace"; a last choice of "No workspace" counts. The agent form sets the
default (`defaultWorkspace`, `<namespace>/<name>` in the agent's namespace)
where agent-manager's `get_info` reports the `defaultWorkspace` capability.
The backend has no create route; reads, sends, rename and delete stay
on the kagent proxy. Refusals are agent-manager's, classified as its other
tools' are (`AgentManagerError` with its code); a portal without the muster
plugin cannot start a session.

**Why without a message.** `start_session` can send the first message
itself, but then the first turn is neither streamed to the person nor sent
with the human-in-the-loop extension, so an approval-gated tool call in it
could not pause the way the page shows it. Creating only and sending from the
detail page keeps the first turn exactly like every reply.

**The create is idempotent.** `useCreateSession` mints one `requestId` per
submission and reuses it when the same prompt to the same agent is retried; the
controller answers the existing instance for a repeated `(creator, request_id)`
and 409 for a repeat with other parameters.

The composer does not send because a send lasts the whole turn (see "Continuing
a session"): awaiting it would hold the person on the list for up to
`turnTimeoutMs`, and not awaiting it would lose the optimistic echo, which lives
in the unmounted component. Handing the prompt over reuses the reply machinery:
the optimistic message, "Working…" and failure handling. The agent's namespace
and name travel with the prompt, so the send goes out on the first render.

The router state is consumed once and cleared with a replacing navigation
(`useNewSessionHandoff`), because router state survives reload and Back and
would otherwise start a second paid turn.

A meta-agent hand-off marks its prompt `prepared`, and the detail page captions
that first message "Prepared by the portal". kagent stores no such flag, so a
later visit shows the message plain.

A tab closed between create and send leaves an empty but working session in
the list.

#### Titles are ours to derive

The controller does **not** auto-title. `deriveSessionTitle` collapses
whitespace, cuts to 60 characters at a word boundary where that keeps most of
it, and strips trailing punctuation before the ellipsis. It is mechanical on
purpose (no model call), and the title is renameable (`UpdateSessionName`, at
most 200 characters).

#### The agent implies the installation

An agent's identity is installation/namespace/name, so picking one picks the
installation. The start sends the namespace and the **technical** name (the
`Agent` resource name) as `start_session`'s `namespace` and `name`, never the
display name.

The picker offers **ready agents only**, grouped by installation when there is
more than one, with search past eight agents. Non-ready agents are omitted,
except on the home screen (`AgentPlatformHome`), which shows them disabled with
the reason, groups by namespace and is always searchable. It puts a "Recent"
group first and a "Favorites" group second: every agent starred on Customize →
Agents, uncapped, in display order. An agent that is both is listed in both, so
the favorites do not change with what was used last. Both groups keep what they
held when the picker opened, so a late read of the favorites never moves rows
under the pointer, and both give way to a flat list of matches while a search
is typed. `isStartableAgent` is shared, so the picker and the decision to offer
one agree.

A single offered agent is preselected and the control disabled, but still named
to confirm the target. `useEnvironmentField` does the same for one installation.
A lone non-ready agent is never preselected.

The start screen tells apart three reasons for having no composer: nothing
could be read, nothing is deployed, or nothing deployed is ready.

**Only agents appear here.** `AgentsDataProvider` lists `Agent`s only; on kagent
API v2 there is no other workload kind. An Agent rejected by its Harness is
`failed` and never offered.

#### The default agent is the last one used

`useLastUsedAgent` stores the agent's id per browser in `localStorage`
(`use-local-storage-state`) and re-resolves it against the live fleet; a deleted
or unready agent resolves to nothing. There is no preselection on first use:
the first agent alphabetically would be arbitrary and could act on a cluster
after a hasty Enter.

#### What is not carried over

The prototype's visibility/team selector has no kagent equivalent: a session
has one owner, and kagent's shares (read-only and read-write, behind the
backend's `/shares` routes) are not offered in the composer. The home picker
offers "Recent" first and favorites second.

## The agents list

The list is Customize → Agents (`CustomizeAgentsPanel`, `/customize/agents`;
the old `/agent-platform/agents` and the short `/agents`, with anything below
them, redirect to the same place under it), showing 25 rows at a time; its
search matches name, technical name, description and model.

The list reads kagent **API v2** objects only (`api.kagent.dev/v1alpha3`). This
is a hard cut (bumblebee-plans#51 D12): an installation still on the
`kagent.dev` group shows no API v2 agents and is never read through a second
code path.

### What a row is

An **`Agent`** is a template (model, system prompt, tool bindings,
commit-pinned skills), inline under `spec.template` or named by
`spec.templateRef`, paired with the **Harness** named by `spec.harnessRef`; the
controller compiles it into a revision. The Generic chart renders one per
release, with the display name in `ui.giantswarm.io/display-name` and an
optional `ui.giantswarm.io/icon-url`. Unless the toolset is `preset:none`, the
chart also renders a **`RemoteMCPServer` named after the agent**, pointing at
the muster gateway with the toolset in the static `X-Muster-Toolset` header: the
toolset's _carrier_. A row is an Agent **joined with its carrier**:
`AgentsDataProvider` lists both kinds per installation (`useResources(Agent)`,
`useResources(RemoteMCPServer)`, cluster-wide, discovery off) and `toAgentRow`
reads the header (`lib/toolset.ts`, `toolsetOfAgent`). Both lists are sticky per
installation, so a transient miss neither drops rows nor flips a toolset.

In `kubernetes-react`, the `Agent` class (`agents`) reads the inline template,
and `getTemplateRef` names an `AgentTemplate` used by reference.
`RemoteMCPServer` reads `spec.headersFrom` as a literal value only (a header
from a Secret is never guessed). `ModelConfig` is `v1alpha3` with `Accepted` and
`ResolvedRefs`. There is no `spec.type`: a bring-your-own runtime is a Harness
on API v2.

### Readiness

Readiness lives on `Agent.status`: conditions `Accepted`, `ResolvedRefs`,
`Compatible` and `Ready`, plus `desiredRevision`, `latestSuccessfulRevision` and
`warnings` (compile downgrades). `Harness.status` is never written, and an
`AgentTemplate` has no status. `deriveAgentReadiness` (`Agent.ts`) matches
agent-manager's `get_agent_status`:

| Readiness  | When                                                           |
| ---------- | -------------------------------------------------------------- |
| `ready`    | `Ready=True`                                                   |
| `failed`   | `Accepted=False`, `ResolvedRefs=False` or `Compatible=False`   |
| `notReady` | `Accepted=True` and `Ready != True` (the Harness is compiling) |
| `pending`  | no conditions yet, or a status that lags the stored generation |

Polling (`getAgentsRefetchInterval`) is 5 s for an installation with a
converging agent and 60 s otherwise, with a three-minute bound so a durably
broken agent does not pin the fast tier.

### Absence

Only installations whose inventory has `api.kagent.dev`
(`inventory.installationsWith('kagent')`) are asked, so one without kagent, or
on `kagent.dev`, shows **no API v2 agents**, not an error. A 404 for `agents`
reads as empty. Chat reachability is the sessions side's
`GET /kagent/installations` probe.

## The agent detail page

`/customize/agents/<installation>/<namespace>/<name>`; all three segments
are the agent's identity.

Each tab is its own URL, in a `ShellPage`:

| Tab      | Path                 | What it holds                                                                 |
| -------- | -------------------- | ----------------------------------------------------------------------------- |
| Overview | the agent URL itself | what it's for, instructions, skills, connectors; model and environment beside |
| Sessions | `…/<name>/sessions`  | your sessions with this agent                                                 |
| Tools    | `…/<name>/tools`     | the declared toolset and the exact tools it resolves to for you               |
| Usage    | `…/<name>/usage`     | its spend, tokens and model calls; your sessions with it                      |

The Tools tab is there only for an agent with tools (`toolsetHasTools` in
`lib/toolset.ts`): it binds the muster gateway (`gatewayBindings`: its carrier
`RemoteMCPServer` or the shared gateway server), which is how an agent reaches
connectors and Platform tools, and its carrier does not declare `preset:none`.
The wizard renders a chat-only agent without the binding. Servers bound
directly are listed in the Overview's Connectors section. For an agent without
tools, `…/tools` lands on the Overview. While the agent is read, the strip
draws the Tools tab only on `…/tools`, so a deep link keeps its tab selected;
elsewhere the tab joins once the agent is read.

Skills fold into the Overview (`…/skills` lands on it), and the GitOps,
configuration and status cards sit in a Technical details fold-out that starts
open for an agent that is not ready. The Usage tab reads the Usage screen's
sources for 30 days: the gateway's by-agent figures (everyone's calls) and
kagent's session summary (yours, with any runtime-reported cost).

**Overview is the index**, not a redirecting `/overview`, because the create
flow and Update skills hand their write over in `location.state` for
`AgentCreationProgress`. Update skills navigates to the page it is on, so
`useAgentCreatedHandoff` picks up a handoff whenever it appears, not only at
mount. `AgentsRouter` mounts the page at `:installation/:namespace/:name/*` and
the edit wizard at `edit/:installation/:namespace/:name/*` (the static segment
ranks higher); the old `…/<name>/edit` redirects. `AgentsRouter.test.tsx` holds
both rankings.

Every write goes through agent-manager over muster as the person (see the
sections below); the plugin performs no Kubernetes write for agents.

The agent is fetched with **one targeted `useResource`**, so a deep link works
without the list. It polls 5 s while converging and 60 s otherwise
(`isAgentConverging`, shared with the list).

### Layout

Creation progress sits above the tabs. Reads live in the page component, so
switching tabs refetches nothing; the toolset's muster queries run only on
`…/tools`.

### Sections

- **Creation progress** (`AgentCreationProgress`) appears only after a write
  (consumed once) and polls `get_agent_status` until the Harness reports
  ready, re-reading a failed verdict every 5 s.
- **Header** — Edit and Use this agent are buttons; the actions menu offers
  `Update all skills to latest…` and `Delete agent…` where agent-manager is
  available, and always the **manifest dialog**: the `Agent` as YAML without `metadata.managedFields` and the
  `last-applied-configuration` annotation. It shows what the page does not
  (`plugins`, `promptTemplate`, labels, raw `status`).
- **GitOps** — `GitOpsCard` from `flux-react`, only when the desired state is in
  Git (see "GitOps provenance").
- **Status** — readiness, the failing condition, both generations when stale,
  the Harness and the revision it compiles, its warnings and the conditions
  (`ConditionsList`), so a broken agent is debuggable without `kubectl`.
- **Configuration** — Harness (`spec.harnessRef.name`), model, installation,
  namespace, the owning HelmRelease (linked to the gs deployment page), each
  same-namespace `RemoteMCPServer` binding with its allowlist (`tools`) and
  `requireApproval`, the gateway carrier, and each sub-agent
  (`subAgent.templateRef`, a same-namespace `AgentTemplate` compiled into the
  agent's runtime).
- **Instructions** — `spec.systemPrompt`; when it comes from
  `spec.systemPromptFrom`, Technical details names the ConfigMap key.
- **Toolset** — the carrier's declaration and what it resolves to for the
  viewer: declared, implicit full access (carrier without header), no gateway
  (`preset:none`), **not readable** (the `RemoteMCPServer`s could not be read)
  or **gateway server missing** (no server of the bound name). The last two are
  never mistaken for full access. `useAgentToolset` decides from the queries'
  terminal state, not from `isLoading` or `errors` (a `RejectedError` is
  filtered out of `errors`). A chat-only agent shows **No tools** at once.
- **Skills** — each `spec.skills[]` entry with its repository (or OCI
  reference, or bucket object), path and **pin** (short commit or digest), in
  the create flow's card grid as read-only `StaticCard`s. Moving a pin is
  explicit (agent-manager's `refreshSkills`).

### Deleting an agent

`AgentDeleteDialog` calls **`x_agent-manager_delete_agent`** as the person
(`useAgentDeletion`). agent-manager deletes the **`HelmRelease`**, so
helm-controller uninstalls it and its `Agent`, and deletes the namespace's
shared `OCIRepository` only when nothing else references it. The portal never
passes `force`.

**agent-manager decides everything**: the owning release, the Kustomization
guard (a live delete of a GitOps release would be undone), the suspended guard
(Flux drops a suspended release's finalizer without uninstalling) and the
sibling check (`internal/agents/service.go`). A refusal (`conflict:`) shows
verbatim; a viewer gets the apiserver's `forbidden:`. The old `useDeleteAgent`
is gone.

**What is offered follows feature detection**, not an access review: Edit,
Update skills and Delete appear when the installation's muster lists
`agent-manager` (`useAgentManagerAvailability`) and are withheld while the
server list loads. `View manifest` is always there.

**It also follows whether the agent can be written.** `get_agent`
(`useAgentManagerAgent`, shared with the edit page and the update-skills
dialog) returns `managed`. An agent whose `HelmRelease` a Flux Kustomization
applies is `managed: 'gitops'`, and agent-manager refuses live writes. With the
`commit` capability, all three actions run in commit mode (`agentWriteMode`):
the change becomes a pull request. Update skills then dry-runs with
`mode: commit`, confirms through `update_agent` with `refreshSkills` and
`mode: commit` (reported as `agentUpdated` with `mode: commit`,
`change: skillsRefreshed`) and shows the pull request. Without the capability,
all three are withheld.

An agent whose Flux labels name a Kustomization that cannot confirm them (it
is gone, has no inventory yet, or cannot be read) is `managed: 'unconfirmed'`:
Flux may apply its release, so agent-manager refuses live writes. The portal
offers no write for it at all, a pull request included, whatever the `commit`
capability says, and the same for a `managed` value it does not know
(`isOwnershipUncertain`): Edit, Update skills, Change Harness, Delete, the
organization's Move, the skill page's update of its agents and the egress
alert's edit link are withheld. An info alert above the tabs says why in plain
words, with agent-manager's `helmRelease.gitOpsUnconfirmed` under "What
agent-manager reports", open, since it names the Kustomization to pass on (an
unknown value's is folded); a deep link into `EditAgentPage` gets the same
sentence (`agentManagerAbsenceReason`). The set is "uncertain", wider than
agent-manager's one value: a later pull request for `unconfirmed` takes it out
of the set, and an unknown value stays read-only.

A write dialog (Update skills, Change Harness, Delete) keeps the mode it
opened with, but not past a fresh read that leaves the agent no write while it
is open: its ownership turned uncertain, it became the platform's, or
agent-manager went away. The page then passes `readOnly` to the dialog, which
writes nothing, live or by pull request: it says "You can no longer change
this agent" with the same sentence and offers only Close. While a verdict is
read again there is no sentence, and only the confirm locks. A pull request
the dialog already opened stays shown. In fixture mode one agent on `fennel`
is `managed: 'unconfirmed'` (`docs/fixtures.md`, "agent-manager").

Withheld actions are left out of the menu, not shown disabled; the Overview's
"Managed through GitOps" card explains. `agentManagerAbsenceReason` remains for
a deep link into `EditAgentPage`.

Use **agent-manager's verdict**, not `isGitOpsManaged()`, which is true for
every agent this plugin deploys. When the read settles without an answer (not
connected, refused), the actions stay offered and agent-manager still refuses
on confirm. While it is in flight they are withheld, so a GitOps agent is never
briefly writable.

**The dialog says one thing:** deleting ends every running session with the
agent, including other people's, which kagent never lists for the caller.

**On success** the list toasts "Deleting", not "Deleted", because the
`HelmRelease` has a finalizer and the row may linger. `requestedBy` and
`ociRepositoryKept` are not shown (see the toast rule in `docs/ui.md`). On
failure the dialog stays open with the message.

**Commit** (`delete_agent` with `mode: commit`, giantswarm/agent-manager#24)
opens a pull request removing the agent's files, behind
`get_info.capabilities.commit`. The page mounts the dialog only while it is
open, and in commit mode it runs the pull-request check described under
[Editing an agent](#editing-an-agent) afresh on every open. Confirm is disabled
while the check runs, and stays disabled for a release outside agent-manager's
directory (the explanation, with only Close) and for a GitHub authorization a
sign-in can give (the sign-in). Any other answer enables it. Once the delete
itself has answered, its refusal is what the dialog shows, the same two in the
same way.

The dialogs render in the **page body**, because the header slot is outside the
plugin's `QueryClientProvider` and the mutations, dry runs and `ServerSignIn`
need its providers.

### Editing an agent

Editing **is the create wizard**, prefilled.
`/customize/agents/<installation>/<namespace>/<name>/edit` (`EditAgentPage`,
steps `…/skills`, `…/tools`, `…/review`) reads
**`x_agent-manager_get_agent`**, agent-manager's availability, the commit
capability for git-applied agents and the skill catalog, then mounts the
wizard's steps under a **second `NewAgentFormProvider` in edit mode** (`edit` +
`initialState`), so a create draft is untouched. `useAgentWizardLinks` answers
the edit addresses.

`formStateOfAgent` (`lib/agentEdit.ts`) seeds the wizard. The model is
preselected and limited to the agent's namespace, because an update cannot move
the agent. Each catalog git skill is selected **at the agent's pinned commit**;
other skills (another repository, an OCI digest) are kept as pinned unless
removed. The technical name, installation and **Harness are fixed**, and the
assist is not shown. An agent without a declared toolset keeps implicit full
access until something is selected.

**The review is agent-manager's dry run.** `editStateOfForm` and
`lib/agentEdit.ts` derive the changed fields and `update_agent` arguments that
carry **exactly those**:

- an emptied string field is sent as `""` (back to the chart default; omitted
  means unchanged);
- `toolset`, `skills` and `egress` replace their whole list (an empty `egress`
  removes every extra origin);
- an empty toolset is sent as `preset:none`, never an empty list, which
  agent-manager refuses;
- untouched skills are written back verbatim;
- an untouched technical name in the Name field is not a display name.

The review lists the changes and asks **`validate_agent` with `update: true`**.

**Save changes** calls **`x_agent-manager_update_agent`** with the changed
fields (`useUpdateAgent`, reported as `AgentPlatform.agentUpdated`) and returns
with `action: 'updated'`, so the progress element polls `get_agent_status`
until the new revision is ready. agent-manager stamps the person into the
HelmRelease's `requestedBy` annotation. A suspended agent's dry run returns
`conflict:` and locks Save; a viewer gets `forbidden:`. A git-applied agent,
behind the commit capability, gets **Propose changes as pull request**
(`update_agent` with `mode: commit`), locked once its pull request is open.

**A git-applied agent is checked before the form** (`useAgentCommitCheck`):
`update_agent` with `mode: commit`, `dryRun: true` and no changed fields reads
the repository as the person and answers what a pull request would get, writing
nothing (about 1–4 s). It runs alongside `get_agent` when a cached reading
already says `managed: gitops`, otherwise once the fresh reading does. An
answer cached before the page mounted does not count, and the page stays on
"Reading the agent…" until the fresh one lands. `classifyCommitFailure` reads
the answer, for the page, the review and the Delete dialog alike:

| Answer                                                                                                                                                                                      | The page shows                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passes                                                                                                                                                                                      | The wizard                                                                                                                                                                                                                                                                                                                                                                               |
| `conflict` naming a release outside agent-manager's directory (`missingReleaseFile`)                                                                                                        | `MissingReleaseFileAlert` as an info empty state, "This agent cannot be edited here", that says why in plain words and to change it in the file that defines it in the repository, linked. The release, the file agent-manager looked for and its refusal are under Technical details. Where the release is defined instead is not something agent-manager reports, so it is not claimed |
| muster not connected, or `auth_required` for a call that carried no GitHub authorization (`missingGitHubAuthorization`) while muster reports agent-manager waiting for the person's sign-in | `ConnectManagerAlert`; the sign-in re-reads every muster query, and the wizard opens once the check passes                                                                                                                                                                                                                                                                               |
| Anything else, including `auth_required` where agent-manager is already connected or GitHub refused the token (an App not installed, no push access)                                        | The wizard; the save reports its own answer                                                                                                                                                                                                                                                                                                                                              |

Once the wizard is on screen the check no longer gates it, so a later re-read
(every muster sign-in re-reads all muster queries) never takes a form away.
Both refusals are recognised by agent-manager's wording until it reports codes
of its own (giantswarm/agent-manager#144). The review renders them the same
way, in case the repository or the authorization changes while the person
edits. The check costs a GitHub read, so it runs on the edit page and in the
Delete dialog only, never on the detail page.

### Updating an agent's skills

Skills never move by themselves (D8), so an agent's behaviour cannot change
because someone pushed to a skills repository. `AgentUpdateSkillsDialog`
moves them explicitly.

The dialog dry-runs `validate_agent` with `update: true` and
`refreshSkills: true`: agent-manager re-resolves every git skill to the head of
its repository's **default branch** (the ref `list_skills` reads). `lib/skillRefresh.ts`
pairs the result with `get_agent` by repository and path and shows, per git
skill, the pinned commit and the head. Digest-pinned skills stay. With every
skill at its head, confirm is locked. Generic chart 1.x has no
`skills[].git.ref`, so a skill pinned from another branch is refreshed only
through the edit flow.

Confirming calls **`update_agent` with `refreshSkills: true` only**, so nothing
else moves, and the page polls `get_agent_status` (`action: 'skills-updated'`).

A repository agent-manager cannot read returns `invalid_request:` from the dry
run (GitHub 404: missing repository, unknown ref, or a token that cannot read
it), and nothing is written. A suspended agent returns `conflict:`. GitOps
agents never reach the dialog. agent-manager does **not** check that a skill's
`path` still exists at the new head; the Harness then reports
`ResolvedRefs=False`, which the status card shows.

### The model is read directly, not from the fleet list

The ModelConfig is fetched by name in the agent's namespace, because
`ModelConfigsProvider` lists across all namespaces, which is admin-only (see
"Installation / ModelConfig querying"). A failed read shows the reference name.

### GitOps provenance

Provenance detection is **one implementation** in `kubernetes-react`
(`lib/k8s/provenance.ts`): `readProvenance`, `isGitOpsManaged`,
`provenanceReleaseId`, `isManagedByFlux`, the Kustomization label readers, and
`getHelmReleaseName` / `getHelmReleaseNamespace`. `flux-react` and `muster`
re-export them unchanged.

`isManagedByFlux` (Kustomization labels only) is **false for agents**, which
carry `helm.toolkit.fluxcd.io/*`. `GitOpsCard` therefore follows the owning
`HelmRelease`'s labels to the Kustomization and GitRepository, and takes any
`KubeObject` as `resource`.

**Reconciled by Flux is not GitOps-managed.** Where the chain ends without a
Kustomization, the card renders nothing: an agent created through the portal is
reconciled by Flux, but no file in Git describes it. "Deployed by" stays. The
page pre-gates on `isGitOpsManaged`; the gs cluster and deployment pages gate on
`isManagedByFlux` and are unchanged.

### Sessions are yours, not a usage metric

The tab reuses `SessionsTable` (agent and installation columns hidden) over a
**single-installation** query sharing the Sessions tab's cache key, and lists
all sessions. kagent scopes sessions to the caller, so the copy says "your";
on a kagent in `unsecure` mode the `/me` probe detects shared lists and the
copy changes.

### What it cannot show

The prototype's stats (sessions all-time, last 30 days, success rate) have **no
data behind them**: kagent keeps no per-agent counters and scopes sessions to
the caller. Do not add a stats strip. The agent's Usage tab differs because it
labels its figures as one person's own (see [the Usage tab](#the-usage-tab)).

## The Usage tab

`/usage` has routed tabs, Overview at the bare path; an unknown view redirects
to Overview, and the old `/agent-platform/usage/…` addresses (`overview`, `mcp`,
`technical`) redirect to their view. `UsageScopeBar` sets the
environment (Usage's own choice, independent of Customize's; see
[The installation scope](#the-installation-scope)) and the window: the last 7, 30 or 90 days, or a calendar month
(`?window=7d`, `?window=2026-10`; `usageWindow.ts` in `gs-react`). The window control is
`UsageWindowSelect`: a select labelled "Time range" with "Last 7 days", "Last
30 days" and "Last 90 days", then this month so far and the two before it, the
same label, box and height as the Environment select beside it. In a month
still being written the gateway queries re-key with the clock every five
minutes; `useLlmUsage` holds the previous answer across that
(`keepPreviousAnswer`) and reports a change of scope as loading.

| View          | Path                   | Source                          | Whose            |
| ------------- | ---------------------- | ------------------------------- | ---------------- |
| Overview      | `/usage`               | agentgateway metrics, via Mimir | everyone's       |
| Cost          | `/usage/cost`          | agentgateway metrics, via Mimir | everyone's       |
| Your sessions | `/usage/your-sessions` | kagent's stored conversations   | the caller's own |

The tabs separate _whose_ usage each view reports; a sentence in a description
was too easy to skip. The path is the tab's label, `your-sessions`, so it is
not mistaken for `/sessions`; telemetry keeps reporting it as the `conversations`
view (see [It can only ever be personal](#it-can-only-ever-be-personal)).

### Where each number comes from

|                                       | agentgateway (Mimir)                | kagent                   |
| ------------------------------------- | ----------------------------------- | ------------------------ |
| tokens, cost, models, latency, errors | exact, all users                    | tokens only, caller only |
| per agent                             | exact                               | yes                      |
| per model                             | exact — the model that _answered_   | no (see below)           |
| **per user**                          | the caller's own, read server-side  | implicitly, one user     |
| **per session**                       | **impossible** — no `session` label | yes                      |
| sessions, turns, tool calls           | not a concept                       | yes                      |

The metrics carry `gateway`, `listener`, `agent_namespace`, `agent`,
`gen_ai_request_model`, `gen_ai_response_model`, `gen_ai_token_type`, `status`
and `user` (the caller's email). There is no session dimension; adding one is a
platform change. `user` is recent, so a window reaching back before a gateway
upgrade cannot be fully attributed.

`agent` is the name the runtime sends (for calls outside the platform's egress,
the calling pod's ServiceAccount). The Cost tab therefore joins
`agent_namespace`/`agent` to each `Agent` CR's namespace and technical name,
not to kagent's encoded `agent_id`, which Your sessions uses. kagent names each
agent's ServiceAccount after the agent, so both agree (checked on `gazelle`,
2026-09-10). A label matching no CR shows as `namespace/agent`, marked
**Removed**, and stays in the totals; the gateway's `unknown` (no Pod matched
the caller IP) reads as Unattributed.

### Tokens per second is the median call, not the mean

The figure inverts the median of
`agentgateway_gen_ai_server_time_per_output_token` (one value per streamed
call): `1 / histogram_quantile(0.50, …)`. The mean (`_count / _sum`) is
unweighted by reply length, so short replies dominate it: on `graveler`
(2026-09-22, 30 days) the median call ran at 63 tok/s, but 1% of calls at
≥ 2.5 s/token pulled the mean to **2 tok/s**. `gazelle` hid the defect (197 by
the mean, 200 by the median).

**It is a rough rate.** The histogram buckets are `0.001, 0.01, 0.025, 0.05,
0.075, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.75, 1.0, 2.5` seconds per token, so
`formatTokensPerSecond` prints two significant figures. The first bucket caps
the figure at 2000 tok/s, and a median in the overflow bucket (2.5 s/token)
renders as `<1/s`.

It measures model generation only, not an agent's turn, and only streamed
calls. With nothing streamed the quantile is `NaN` and the strip shows `—`. A
token-weighted throughput (38 tok/s on `graveler`, 81 on `gazelle`) was
rejected because its denominator includes prefill and the wait for the first
token.

### One cost is measured, the other is estimated — and the labels say which

- **Per agent and per model** (Cost tab, Overview tiles, an agent's and a
  model's Usage): **Spend** ("Est. spend" when converted to another currency),
  in tiles and tables alike. The gateway prices each call from its catalogue as
  it happens; this is measured. Every tile says whose calls it covers.
- **Your sessions, total and per agent**: **Cost**, the gateway's price for the
  caller's own calls (see
  [Your sessions' cost is the caller's own](#your-sessions-cost-is-the-callers-own-read-server-side)).
  Where it cannot be read, **Est. cost** at one rate, the installation's blend
  across all models, because the table is one query; the footnote then names
  why.

Keep this naming: the gateway figure is as good as its catalogue, and the
estimate cannot be exact.

#### The rate tier chain, and why a known model never falls back

`useTokenRates` resolves in this order; `describeCostBasis` explains the winning
tier in a tooltip.

Its one caller, the usage table's fallback estimate, asks for the installation
only, so it lands on `installation` or `none`; the `model` and `agent` tiers
have no caller.

| tier           | when                                               | what it is                                                             |
| -------------- | -------------------------------------------------- | ---------------------------------------------------------------------- |
| `model`        | the session's model has observed traffic           | that model's own $/token — the only tier that prices a model correctly |
| `none`         | the model is known and has **no** observed traffic | nothing. `—`, with the tooltip naming the unpriced model               |
| `agent`        | no model resolvable, but this agent has traffic    | that agent's blend across whatever it ran                              |
| `installation` | neither                                            | a fleet blend across every model                                       |
| `none`         | nothing was priced anywhere                        | `—`                                                                    |

**A known model without an observed price stops the chain.** The measured
failure behind this rule:

> Session `01a05872-…` on `gazelle` runs `grill-master`, whose ModelConfig is
> `claude-opus-5`. It totals 59,865 input + 4,018 output = 63,883 tokens. The
> installation's 7-day blend was $3.0376/1M — derived **entirely from
> `claude-sonnet-4-6`**, the only model with gateway traffic — so the strip
> read **$0.194**. The gateway's own catalogue prices Opus at $5/1M input and
> $25/1M output, i.e. **$0.40** for this session, an effective $6.26/1M. The
> estimate was understated 2.06x, and nothing on screen said so.

The rate was another model's, and the 7-day window did not overlap the session
(31 Aug to 7 Sep; gateway metrics begin 9 Sep).

The model is `SessionRow.agentModel` ← `AgentRow.modelName` ←
`ModelConfig.getModel()`. Do not price with `AgentRow.model`, a display label
that falls back to the ModelConfig's resource name and never matches
`gen_ai_response_model`. It is the agent's model now: kagent pins no model to a
session.

#### The rate counts each token once, and is the window's mix

The gateway's `input` token type already holds the cache reads and writes:
since v1.5.0, agentgateway normalises every provider's input count to include
them (agentgateway#2880) and records them again as `input_cache_read` and
`input_cache_write`. `deriveTokenRates` therefore divides the spend by `input`
plus `output` (plus any type it does not know), never by the sum of all four.
Summing them counted cached input twice and halved the rate: on `gazelle`,
claude-sonnet-5-5 read $0.30/1M where $0.59/1M was right
(giantswarm/giantswarm#38457).

Usage requires agentgateway v1.5.0 or later with cache-inclusive token
semantics, including for the retained metrics in the selected window. Cache
reads and writes are always excluded from token totals, the cache-read share
is reads divided by `input`, and fresh input is `input` minus both cache
types, clamped to zero. Each series is extrapolated independently, so cache
totals can exceed `input` without changing how the tokens are counted. There
is no convention detection or tolerance. Metrics from an older gateway that
excludes cache tokens from `input` produce understated token totals and
inflated rate estimates.

Even counted once, the blend is the window's token mix, not the session's.
Over a week most input is cache reads, which Claude models price at a tenth of
fresh input, so the rate undercharges a session that reads little from cache.
The issue's one-turn session (9,800 input, 1,000 output, billed $0.0296)
estimates at $0.0064. A long session, whose own mix is mostly cache reads like
the window's, comes out close. Pricing the two apart takes spend by token type,
which the cost metric does not carry (see below).

The estimate stays a 7-day average, and says so wherever it shows: the Your
sessions strip's hint (`describeCostBasis`) and its table note
(`ByAgentTable`) call it the average cost per token over the last 7 days and
add `AVERAGE_RATE_CAVEAT`: "An average can be low for short sessions that read
little from cache."

**A model without a usable price contributes no cost, not an error.** Only
`agentgateway_cost_catalog_lookups_total` tells zero spend from unpriced spend,
which is why the Cost tab has a pricing-coverage alert and an unpriced-models
table. `deriveTokenRates` returns no rate for zero cost, so the UI shows `—`,
never `$0.00`.

**The two per-agent cost figures differ by design**: the Cost tab sums
everyone's calls; Your sessions sums only the reader's.

### Your sessions' cost is the caller's own, read server-side

`GET /api/agent-platform/usage/model-cost?installation=…&days=…`
(`agent-platform-backend/src/modelCost.ts`) answers the caller's cost from
`agentgateway_gen_ai_client_cost_usd_total`, filtered by its `user` label. The
client sends only the installation and the window (1 to 90 days):

1. The backend asks kagent who the forwarded token belongs to
   (`SystemService/GetCurrentUser`, as `/kagent/me` does). The claims' `email`,
   else an email-shaped `sub`, is the person; that is the address agentgateway
   puts in `user`. kagent's shared `unsecure` user is no one.
2. It builds the PromQL itself, with that address escaped
   (`promqlString`), and queries Mimir with the same token through
   `MimirService` (now in `gs-node`, shared with the gs backend).
3. It answers the total, the split by `agent_namespace`/`agent` (in kagent's
   encoded agent id, so rows join the session usage directly), and `partial`
   when some cost series in the window name no one (no `user`, or
   `unknown`).

So no parameter, header or PromQL fragment can point it at another person. The
generic `GET /api/gs/mimir/query` proxy takes PromQL from the browser, so it
cannot give that guarantee: anyone whose token that installation's Mimir accepts
can still query every user's cost there, or in Grafana.

The figure covers every call made as the person, including calls outside kagent
sessions, so it can exceed what the token counts beside it would cost; the
strip says "All your model calls" and both tooltips explain it. A call from
outside any agent's pod (`agent="unknown"`), or through an agent with no session
in the window, counts in the total but has no row. With the window narrowed,
the strip's total covers the selected days and the rows kagent's full window,
so the table's note does not compare the two.

Where there is no actual cost the page falls back to the estimate, labelled
**Est. cost**, with the reason first in its tooltip and table footnote:

| `reason`              | when                                                                         |
| --------------------- | ---------------------------------------------------------------------------- |
| `identity-unreadable` | kagent could not be asked who the caller is                                  |
| `no-identity`         | kagent names no person (no email, or the shared user)                        |
| `no-mimir`            | no Mimir for the installation; the estimate's own line says so, so no reason |
| `not-recorded`        | no cost series in the window names a person (no `user`, or only `unknown`)   |
| `no-spend`            | none of the person's series grew in the window                               |
| `unreadable`          | Mimir did not answer                                                         |

Each is a 200, logged at `info` where something failed, so none reaches
Sentry; only a token kagent or Mimir refused is a 401. A request that fails
outright in the browser falls back the same way, with "could not be read just
now". A failed refetch keeps the figure already shown. The response is
`no-store` and its query key is kept out of the persisted query cache.

The two installation-wide series counts behind `not-recorded` and `partial`
scan every cost series over the window, so `not-recorded`'s is only asked when
the person has no series. The query names the person, so `MimirService` leaves
it out of its debug log (`redactQuery`).

### The daily charts: one row per day of the window, and today comes from its own query

- **A point is labelled by the day it covers.** A daily `counterIncrease` over
  `[1d]` (`llmUsageQueries.ts`) at UTC midnight totals the previous day, so
  `reduceDaily` shifts keys back one day.
- **Today comes from a separate instant query.** A future point makes
  `increase()` extrapolate a partial day. `dailyRangeWindow` stops at today's
  midnight, and an instant query per chart,
  `increase(...[<elapsed-since-midnight>])`, fills the last row
  (`applyTodayPartial`). The Cost tab's spend change compares whole windows
  (`previousCost`, an offset query), and only when
  `dataBeforePreviousWindow` finds records before the previous window starts.
- **The axis is the window.** `reduceDaily` renders every day of
  `dailyWindowDayKeys()`, zeros included; otherwise recharts drew a one-day
  metric as one bar across the chart. `StackedBarChart`'s `maxBarWidth` is the
  floor for sparse frames.
- **Query keys must be stable.** `start`, `end` and `step` are part of
  `useMimirRangeQuery`'s key, and a moving key refetches forever (this happened
  with raw elapsed seconds). `todayPartialRange` snaps down to five minutes.
  `dailyWindowDayKeys` and `todayDayKey` take the range instead of reading the
  clock, so they cannot straddle midnight.
- **The cost metric has no `gen_ai_token_type`.** Tokens split four ways
  (`input`, `output`, `input_cache_read`, `input_cache_write`, the two cache
  types also counted in `input`); spend does not.
  `deriveTokenRates` returns only `blended`; its per-type branch waits for a
  gateway release that adds the label. Check with
  `count by (gen_ai_token_type) (agentgateway_gen_ai_client_cost_usd_total)`.

### Chart colours are validated, not chosen

`assignSeriesColors` (`ui-react`) uses eight hues in a **fixed order** that
passes colour-blindness checks against the card surfaces in light and dark
mode; re-validate before changing it. Past seven identities the rest pool into
a grey "Other". Some slots are below 3:1 contrast, so every chart has a legend
and the tables repeat the figures.

Numeric columns use `DataBar` (`ui-react`), scaled to **the column's own
maximum**, coloured per _measure_ (`lib/measures.ts`, `useMeasureColor`), not
per position. Measures that mean the same thing share a slot (`cost`, `calls`,
`ratio`), which is safe only because they never share a table;
`measureColors.test.tsx` pins this per table. Error counts use the status red.
Bars grow from the left, so those columns are left-aligned. Per-column scaling
makes bars comparable down a column only, which is why hues differ. The number
is always rendered, and the bar is `aria-hidden`.

muster's MCP tables duplicate the slot numbers (`barColors.test.ts`; `columnMax`
from `ui-react`) rather than import them, because the plugins do not depend on
each other; keep them in step. Its tables stack instead of sharing a row.

### Why the numbers have to be derived

kagent stores **no usage summary** (its only collector is `kagent_build_info`);
tokens exist only as per-message metadata in task payloads. Totalling them
means reading every conversation, so it happens in the backend:
`GET /kagent/session-usage`, the second route that interprets kagent. It shares
the fan-out machinery with the session-states route (`sessionFanOut.ts`) and
its arithmetic with the timeline (`reduceSessionUsage` in
`agent-platform-common`). `usageAgreesWithTimeline.test.ts` asserts both give
equal sums on every fixture.

### It can only ever be personal

`SessionService/ListSessions` answers the caller's sessions only (the backend
reads all pages), with no date filter and **no cross-user endpoint**. A team or
fleet view needs another data source, and the copy must never imply one.

On a kagent in `unsecure` mode the list is everyone's; the `/me` probe detects
it, the copy drops "your", and a warning says the numbers are not scoped to the
reader. It triggers only on a strict `false`.

### Why input and output are two charts, not one stack

Input runs about a hundred times output, so a stack or shared y-domain would
flatten output. The charts have **independent y-scales**.

### One installation at a time

The scope resolves to one installation: the pinned one if it runs kagent, else
home, else the first candidate. A pinned installation without kagent resolves
to **nothing**, so no one's usage is misattributed.

There is no fleet fan-out: each installation costs the plugin's most expensive
read, a cross-installation total answers no question (bills and agents are per
installation), and the MCP section cannot fan out either. A totals-only fleet
strip would be `?installation=all` on the backend route, not a browser
`useQueries`.

### By model comes from the gateway now, not from a frontend join

The Cost tab's By model table groups on `gen_ai_response_model`, the model that
answered each call. The former frontend join (by each agent's current
`ModelConfig`) misattributed history after a model change and was removed, with
`toByModelRows` and `ByModelTable`. Restoring it needs kagent to record a
per-session model first.

### The honesty line

- `skipped` — should have been evaluated and was not (past the cap or the pass
  budget).
- `unreadable` — asked and failed; only this is retryable.
- `undatedTurns` — tasks without `status.timestamp`, counted in totals but in
  no day bucket, so charts can sum to less than the tiles.

The activity window is in neither count, as a scope decision. `evaluatedAt` is
always shown, because the summary is cached for five minutes.

### Caching

`'session-usage'` is never persisted to `localStorage`: it details what one
person ran. Server-side it is a five-minute in-process cache keyed by a hash of
the caller's token, never `cacheService` (see
[Caching: user-scoped data is never persisted](#caching-user-scoped-data-is-never-persisted)).
Nothing polls it.

### One window control for the whole screen

The 7, 30 or 90-day select (`USAGE_WINDOW_OPTIONS`; 30 is the default and stays
out of the URL) drives every view. Gateway views query the window directly.
Your sessions narrows kagent's `windowDays` answer client-side (`narrowDaily`)
and disables wider choices; its by-agent and top tables still cover kagent's
full window. muster's MCP section passes the window to `/usage` as hours
and buckets it by day. `windowDays` and `windowStart` travel in the response,
so no heading hardcodes a window.

**Where the records start is read from the data**, never configured. A note
shows only when the records start after the window's first day _and_ nothing
was recorded in the week before the window (`usageDataStart` in
`agent-platform-common`):

- Gateway views: `firstSampledDay` takes the earliest day any daily range
  answer (cost, tokens, calls) has a point for; with none, but window totals,
  it is today. A zero is a day the series existed, so it counts.
  `usage.dataStart` feeds `DataStartNote` on Overview and Cost.
- One definition of "the data reaches back to here" (`dataBefore` in
  `llmUsageQueries.ts`): `count(last_over_time(<tokens>[7d] offset X))`,
  scoped like the page. `dataBeforeWindow` (offset: the window) gates the
  note; `dataBeforePreviousWindow` (offset: twice the window, only with
  `comparePrevious`) gates the spend delta. Tokens, not cost, so unpriced
  calls count. An answer is read from the data whenever there is any, so a
  failed refetch keeps it; without data the note stays away and the delta is
  dropped.
- Connectors: muster-backend's `/usage` reads its outcome query from a week
  before the window and returns `data_start`, the first bucket the chart
  fills from a sample, unless the week before held one. Narrowed to some
  connectors (`?server=`, repeatable) or to one tool (`?tool=`), it still
  reads that query for the whole installation: a quiet connector's first call
  is not where the records start.

A series exists only from its label set's first call since the gateway or
muster pod started. Prometheus cannot tell a source that was not exporting yet
from one that restarted and then saw no calls, so the notes say what was
recorded ("has recorded model calls only since …"), which is true either way.
The week's lookback keeps a restart followed by a quiet weekend from reading as
missing data.

`sessionUsage.maxAgeMs` defaults to `windowDays` plus one day. Set explicitly,
it does not follow `windowDays`: a value below the window drops sessions idle
for longer than it, though their turns are inside the window. `maxSessions`
(60) does not scale with `windowDays` either; past it the oldest sessions are
`skipped`, so raise it with a wider window.

### Your top connectors is prefix-derived

muster names aggregated tools `x_{family|toolPrefix|name}_{tool}`
(`MCPServer.getToolNamePrefix`), so the segment after `x_` is the server; a
multi-segment prefix collapses to its family (`x_kubernetes_gazelle_*` →
`kubernetes`). Exact resolution needs `MCPServer` CRs the backend cannot read.
muster's Overview section resolves servers exactly from `mcpserver_name`.

### The MCP section is contributed, not imported

muster attaches it with `createExtension` to `page:agent-platform/usage`,
input `sections` (declared with `PageBlueprint.makeWithOverrides` and
`createExtensionInput`); sections render at the bottom of Overview. This is the
mechanism muster uses for its Connectors and Workflows tabs on the app's
Customize page (`page:app/agent-shell-customize`, input `pages`). An import
would load muster's bundle where muster is off and leave nothing to disable.
The id contract is commented on both ends. A second contributor should promote
this to a blueprint exported from an `alpha` entry point, as in
`plugins/flux-react/src/alpha/blueprints/`.

The Customize page orders its tabs itself (`CUSTOMIZE_TAB_IDS`), because
attach order cannot interleave two plugins' tabs.

### What it cannot show

- **Per-user spend.** The gateway's `user` label makes it possible, but showing
  one colleague's spend to another is an unmade decision.
- **Exact per-session cost.** No session label (see
  [One cost is measured, the other is estimated](#one-cost-is-measured-the-other-is-estimated--and-the-labels-say-which)).
- **Agents that bypass the gateway.** An agent calling a provider directly
  produces no `agentgateway_*` series; only its sessions appear on Your
  sessions, and a large gap between the two is the symptom.
- **Tokens/second from kagent.** kagent records only
  `promptTokenCount` and `candidatesTokenCount`. The gateway's figures cover
  only its own calls, so neither maps to a session. `totalTokens` is still read
  from kagent, because thinking tokens can make it exceed its parts.
- **Time to first token.** Emitted only for streamed responses and redundant
  with the per-output-token histogram, so it is not registered.

kagent 0.10 can prune sessions older than a configured number of days,
**deleting them**. Set below the window, Your sessions becomes silently
incomplete. Nothing configures it on the fleet today; Mimir's retention is
separate.

## Configuration

Every configuration key is in
[Agent Platform configuration](agent-platform-configuration.md).

## Provisional / placeholder aspects

Agents are releases of the **`agent` chart** (`github.com/giantswarm/agent`,
`helm/agent`, `oci://gsoci.azurecr.io/charts/giantswarm/agent`) in the `1.x`
range, composed and validated by agent-manager against `values.schema.json`.
The portal does not carry the values shape.

- **Commit** (`mode: commit`) is offered only where
  `get_info.capabilities.commit` is reported. The result is `pullRequestUrl`;
  `auth_required` shows as a refusal. The shape follows
  giantswarm/agent-manager#24 and may change.

---

## Open TODOs

### Installation / ModelConfig querying

- **The cluster-wide ModelConfig list is admin-only** (`GET …/modelconfigs`
  across all namespaces). Non-admins get a clear warning but cannot use the
  flow. The fix is a namespace-scoped strategy, after the platform defines the
  RBAC a non-admin needs outside Backstage.
- **Reachability coupling.** `useReachableInstallations` (used by
  `ServingProvider` and `useModelBackendControls`) imports `gs`'s
  `clusterAccessStatusApiRef` directly. Move the apiRef and types to a shared
  package if more plugins need it.

### Deployment

- **The muster URL is agent-manager's** (`get_info.muster.url`). A portal
  `musterMcpUrl` key would have no consumer, since `create_agent` takes no
  muster argument.

### Features

- **Name-conflict pre-check.** A taken name is refused only at Deploy
  (`conflict`). Asking `get_agent` from step 1 would surface it earlier.
- **Skills.** Discovery reads the **default branch** and offers no per-skill
  `ref`. The wizard offers no per-agent credential Secret: agents use the
  installation's.
- **An empty session is possible** between create and send. Avoiding it needs
  a server-side route that dispatches a turn without waiting.
- **The agent version is not pinned to the session.** The prototype's
  `model-session.md` requires it, but kagent's record has only `agent_ref`, so
  upgrading an agent changes every existing session. Raise upstream.
- **The composer cannot offer to create an agent** when the fleet has none. A
  link would help.
- **Batch decisions are not supported.** Answers send the uniform
  `decision_type: 'approve'|'reject'`, never `'batch'` with a `decisions` map,
  because kagent suspends on one confirmation at a time and a batch key that
  matches no `originalFunctionCall.id` **defaults to approve**. If parallel
  calls arrive in one confirmation, use `originalFunctionCall.id` (the inner
  ids for sub-agent HITL) and implement it deliberately.
- **Sub-agent HITL is untested.** `toolConfirmation.payload.hitl_parts` should
  receive the uniform decision too, but no fleet agent has produced one.
- **Sending needs a token muster also accepts.** Agents forward `Authorization`
  to their MCP servers (`allowedHeaders: ["authorization"]`), so a token kagent
  accepts and muster does not fails the turn at tool-listing
  (`failed to list MCP tools … Unauthorized`).
- **Streaming covers only this tab's turn.** Turns started elsewhere arrive by
  the 10 s poll; `tasks/resubscribe` exists, but knowing when to call it needs
  incremental session reads (giantswarm/giantswarm#37361).
- **No manual refresh on the session detail page.** The control belongs in the
  page header, outside the plugin's `QueryClientProvider`, so it needs
  `refresh` and `isRefreshing` on `SessionDetailView` through the `actions`
  memo. Copy `plugins/muster`'s `FreshnessIndicator`, ported to bui and moved to
  `ui-react`.
