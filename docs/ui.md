# User Interface

When working with the Backstage user interface, e. g. in order to create new components, some resources will be helpful.

## Component libraries

There are three UI layers in this repo:

- **bui** (`@backstage/ui`, aka "Backstage UI") — the new Backstage design
  system and the direction we are migrating toward. **New and edited UI code
  imports from here.** The global stylesheet is imported once in
  `packages/app/src/index.tsx`, and `BUIProvider` is mounted by
  `@backstage/plugin-app`'s `AppRoot`, so bui `href`s are client-side routed
  (keep them absolute — a relative href inside a splat route appends).

- **core-components** (`@backstage/core-components`) — the classic Backstage
  components. Legacy.

- [Material UI version 4](https://v4.mui.com/) (`@material-ui/core`) — legacy
  primitives and `makeStyles`.

The two legacy layers are for the pieces bui has no equivalent for, and that
set is smaller than it looks: `makeStyles`, `@material-ui/icons/<Icon>`, the
feature-rich core-components `Table`, the `Page`/`Header`/`Content` scaffolding
on classic (non-NFS) pages, route-ref `Link`/`LinkButton`, and `Progress` /
`EmptyState` / `ErrorPanel` / `WarningPanel` / `MarkdownContent` / `CodeSnippet`
/ the `Status*` dots / the sidebar and entity-page scaffolding.

### What to reach for instead of MUI

Everything below has a bui equivalent, and these are the ones that most often
get rebuilt in MUI by mistake:

| Instead of `@material-ui/core`                       | Use `@backstage/ui`                                                                                 |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `Typography`                                         | `Text`                                                                                              |
| `Tabs`, `Tab`                                        | `Tabs` + `TabList` + `Tab` + `TabPanel`                                                             |
| `Chip`                                               | `Tag` (`Badge` for a count/state pill)                                                              |
| `Dialog`, `DialogTitle/Content/Actions`              | `DialogTrigger` + `Dialog` + `DialogHeader`/`DialogBody`/`DialogFooter`                             |
| `FormControl` + `InputLabel` + `Select` + `MenuItem` | `Select` + `SelectItem`, or `Combobox`                                                              |
| `TextField`, `InputBase`                             | `TextField`, `TextAreaField`, `NumberField`, `PasswordField`, `SearchField`                         |
| `Checkbox`, `Radio`, `Switch`, `Slider`              | same names, from bui                                                                                |
| `Accordion` / `ExpansionPanel`                       | `AccordionGroup` + `Accordion` + `AccordionTrigger` + `AccordionPanel`                              |
| `Paper`, `Card*`                                     | the `InfoCard` from `@giantswarm/backstage-plugin-ui-react`                                         |
| `CircularProgress` as a placeholder                  | `Skeleton`, or `isPending` on `Table`/`Alert`                                                       |
| MUI-lab `Alert`, `Snackbar`                          | `Alert` (`status`: `info`/`success`/`warning`/`danger`)                                             |
| `LinearProgress` for used against requested          | `UsageMeter` from ui-react: a `meter`, a tick at the request, the limit as its scale                |
| a read's error behind "n/a" (`ErrorStatus`)          | `CopyableErrorAlert` from ui-react in the part that failed (with Copy error), a dash for its values |

bui moves fast and this table will lag it. The installed package is the
authority on what exists:

```bash
grep -oE '^declare (const|function) [A-Z][A-Za-z]+' \
  node_modules/@backstage/ui/dist/index.d.ts \
  | sed -E 's/declare (const|function) //' | grep -v 'Definition$' | sort -u
```

MUI and bui coexist in many files. That is the migration's residue, not
permission: a file that already imports `@material-ui/core` is a reason to
migrate the part you touch, not to add to it.

ESLint backs this up: the root `.eslintrc.js` restricts every
`@material-ui/core` export that has a bui equivalent — the list is
`muiWithBuiEquivalent` — through `@typescript-eslint/no-restricted-imports`
(a different rule id from the `no-restricted-imports` that
`@backstage/cli`'s eslint-factory configures per package, so it adds to that
rather than replacing it).

It is a **warning**, because ~550 legacy imports are already in the tree. Where
you see it:

- **On commit**, for the files you staged — `lint-staged` runs `eslint --fix`
  directly, which prints warnings. Non-blocking, so read the output.
- **In your editor**, and from `npx eslint <file>`.
- **Not** in `yarn lint` / `yarn lint:all`. `backstage-cli repo lint` defaults to
  `--max-warnings -1` and prints a package's report only when that package
  _fails_, so warnings are swallowed. Use `yarn lint --max-warnings 0` when you
  want them to fail — worth doing on a package you are actively migrating,
  unusable repo-wide until the backlog is gone.

## Text size: 12px at the smallest

The smallest text in the portal is 12px: bui's `body-small`,
`var(--bui-font-size-2)`. Smaller text is an exception, and the code says why
in a comment next to the style, for example
`// 10px: the axis labels of a 60px-high sparkline, which 12px would overlap.`

bui sets `body-x-small`, the small `Badge` and `Tag` and the section headers
of `Menu`, `Select` and `Combobox` in `--bui-font-size-1`, 10px in bui. The
app sets that token to `var(--bui-font-size-2)` on `:root` and wherever a
theme applies (`packages/app/src/bui-overrides.css`, which Storybook loads
too), so all of them render at 12px, in the classic pages, in the agent shell
and in Storybook. Still write what you mean:

| Below 12px                                     | Instead                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| `Text` or `Link` with `variant="body-x-small"` | `variant="body-small"`, with `color="secondary"` for a caption     |
| `var(--bui-font-size-1)`                       | `var(--bui-font-size-2)`                                           |
| a px size below 12, or a rem size below 0.75   | `var(--bui-font-size-2)`                                           |
| an em size or a percentage                     | a token: `0.85em` is 11.9px under 14px text, and 10.2px under 12px |

The token reaches only what takes its size from it: a px, rem or em size
written in a component's styles is its own, and so is a size set in a
`style` attribute.

Where 10px is right, use `var(--gs-font-size-exception)` (10px, defined next
to the override), only with a comment next to the style saying why, so
`grep -r gs-font-size-exception` finds every 10px. The sizes below 12px that
stay, each with its comment:

| Size      | Where                                                                                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10px      | `ActivityHeatmap`'s axis labels; `SlackPromoBanner`'s Slack mock (avatar initials, APP badge); `AboutField`'s label (legacy classic UI, being replaced)                                                                               |
| 11px      | short uppercase labels and headings above numbers: `Stat` (11.2px inline), `UsageCard`, `McpUsageCard`, `TokensPerDayCard`, `ByAgentTable`, `TopCallsTable`, `WorkflowStatsPanel`, `ActivityHeatmap`'s facts; the usage tables' notes |
| 11px      | chart axis ticks and legends: `StackedBarChart`, `ActivityHeatmap`                                                                                                                                                                    |
| 11px      | `UnreadBadge`'s count; the phone navigation bar's labels (`railLayout`)                                                                                                                                                               |
| 11–11.5px | the rest of `SlackPromoBanner`'s Slack mock                                                                                                                                                                                           |
| 11.5px    | the ⌘K hint beside Search in the side rail (`AgentShellNav`); the muster workflow canvas's run badges and gate markers (`WorkflowFlowCanvas`)                                                                                         |
| 11.9px    | `CodeBlock`'s 0.85em                                                                                                                                                                                                                  |

## Commits and resource names

A git commit SHA is shown in 7 characters, as `git log --oneline` prints it,
wherever the portal shows one: skill pins, agent and skill revisions,
workspace heads, Flux revisions (`main@sha1:<sha>`), versions that carry a
commit (`1.2.3-<sha>`), the release footer. A digest (`sha256:`, `sha384:`,
`sha512:`, `blake3:`, or a bare 64-hex value, which may be a checksum as well
as a SHA-256 commit) keeps its prefix and 12 characters. One helper does it,
for the frontend and the backend's messages alike:

- `shortSha(value)` in `@giantswarm/backstage-plugin-gs-common`, re-exported
  by `ui-react`. It finds a full 40- or 64-hex hash inside the value and
  leaves anything else as it is: a tag, a semver, an abbreviated SHA (Flux's
  `1.2.3+<12 hex>` included), since its shape cannot tell a commit from any
  other hex token.
- `CommitSha` in `ui-react` renders the short form with the full value at
  hand: its `title` on a pointer, a copy button beside it on a touch screen.
  Inside a link, a row or a selectable card, where a button cannot go, pass
  `copy={false}`: the `title` alone carries the full value there.

A Kubernetes resource in a `FactList` shows its namespace and name as two
facts, Namespace and Name, through `namespacedNameFacts` (a `ui-react` util); a
second resource in the same list passes its `kind` to prefix the labels.

## Links

A link is underlined and in the link colour. Leave either out only where the
click target is larger than the link's text, so the shape of the control shows
it can be clicked: a table or list row, a card, a nav or rail item, a
breadcrumb, a tab, a button. A link inside a table cell is a text link and
stays underlined. Any other exception needs a reason in the code review.

A text link to outside the portal (GitHub, the docs, Grafana, a sign-in page:
any `http(s)` URL on another origin) opens in a new tab and shows the
external-link icon after its text, with a visually hidden "(opens in a new
tab)" for screen readers. On every page, the shell's and the classic
portal's, in markdown too: `GSMarkdownContent` renders such a link as an
`ExternalLink`, and `isExternalHref` tells one apart. The controls above (a
row, a card, a nav or rail item, a menu item, a tile) keep their own look.

### Links that open a new tab

A link or button that opens a new tab says so one way everywhere: the launch
icon (Material's "open in new") after its text, and "(opens in a new tab)" for
a screen reader, with `target="_blank"` and `rel="noopener noreferrer"`. Use
`ui-react`'s components rather than writing it out:

- `ExternalLink` for a text link (`display="inline"` in running text and in a
  `FactList` value);
- `ExternalButtonLink` for a bui `ButtonLink`;
- `ExternalCellText` for a table cell.

All three are bui underneath (`ExternalLink` is bui's `Link`: pass a
`variant` for its size, or none to take the surrounding font) and render
`NewTabHint`. A `Button` that opens a tab from code (a sign-in) takes
`NewTabLabel` as its label: the label and the hint in one box, so the button's
gap does not set the icon apart. Never a text arrow ("↗") or another icon.

## Links in the Agent Platform shell

Every text link in the Agent Platform shell looks the same: the shell's link
colour and a solid underline, on every surface — white or tinted, a card, a
nested card or a banner — whatever its `color` prop. One rule in
`packages/app/src/modules/agentShell/agent-shell.css` styles bui's `Link`
(`.bui-Link`), core-components' and MUI's `Link` (`.MuiLink-root`) and a
toast's links alike, so a component never colours, underlines or
un-underlines a link of its own. A bui `Text` inside a text link takes the
link's colour from the same rule. Hover takes the text colour and thickens
the line.

The underline is what marks a link. The link colour (#00609c) holds 4.5:1
against every surface a link sits on, but only 2.3:1 against the body text,
short of the 3:1 at which colour alone may mark a link (WCAG 1.4.1).

The shell renders light, but a toast inverts the theme the person picked, so
its links sit on bui's dark surfaces whenever they picked the light theme.
There the link colour is #bcdcff, which holds 4.5:1 against bui's dark app
background, its neutral-1 to neutral-3 surfaces and its banners. `theme.test.ts`
checks the contrast in both modes, against the shell's palette and the
installed bui's own tokens.

Controls rendered as links keep their own look. bui's `ButtonLink`,
core-components' `LinkButton`, and a bui `Tab`, `MenuItem` or `Tag` with an
`href` carry no link class, so the rule never reaches them. It leaves out a
`Card` with an `href`, anything MUI builds on its `ButtonBase` (a button, tab
or menu item rendered through core-components' `Link`), and any bui `Link`
with `standalone`. `standalone` is how a bui `Link` says it is a control rather
than text — the rail's items and the logo, breadcrumbs, a wizard's steps,
Close and Cancel, a title that a row or a card stretches over its whole area,
a link filling a tag, an icon-only link. Pass it rather than adding an
exclusion to the rule. A standalone link keeps the link colour, darker on
hover, unless its component sets its own.

## Toasts

A toast (`toastApiRef` from `@backstage/frontend-plugin-api`) is an
acknowledgement glanced at in passing, not a place to report. It renders in a
narrow column over the page the user is already reading, so **keep it to two
lines**:

- **Title: one line, ~60 characters including any quoted name.** Say what
  happened to what — `Model "gpt-oss-120b" deleted`, `Deleting agent "Qwentin"`.
  Present participle when something is still settling behind the call (a
  finalizer, a reconcile), past tense when it is done.
- **Description: one sentence, ~140 characters.** Include it only when there is
  something the person cannot see for themselves — most often that the list
  they are being returned to will lag for a few seconds. If there is nothing
  like that, leave it out; most of our toasts are title-only.

Two things that do not belong in either:

- **The signed-in person's own name or address.** They pressed the button; a
  write running as them is the expected case, not news.
- **A backend message interpolated raw**, and above all one that can grow
  without bound — a list of the other releases referencing a shared resource, a
  set of affected objects, a stack. It is unbounded by construction, so the
  toast that fits in a test fixture is four lines in a busy namespace. Leave
  the detail to the dialog, the page, or an error panel that can be read at
  leisure, and keep the toast to the outcome. (`ToastApiMessage` also takes
  `links`, for when the detail lives somewhere the user can go.)

Always pass a `timeout` — a toast without one is permanent, and an
acknowledgement should not have to be dismissed by hand. Failures usually want
**no** toast at all: if the user is still looking at the dialog they pressed the
button in, show the message there instead.

## Red buttons: only for what cannot be undone

The destructive treatment (`destructive` on a bui `Button`, `ConfirmDialog` or
a `MenuItem`'s `color="danger"`) is reserved for actions that cannot be taken
back: deleting something. An action another action reverses is not
destructive, even when it interrupts something: saving an edit (edit again),
deactivating or stopping (activate or serve again), cancelling a download
(retry). Those get a plain `primary` confirm button.

## Page headers and tabs (New Frontend System)

Every NFS page header is rendered by a **custom `PageLayout` swappable
component**, `GSPageLayout`
(`packages/app/src/modules/app/GSPageLayout.tsx`), registered in
`AppOverrides.tsx` via `SwappableComponentBlueprint`. It wraps the bui
`PluginHeader`, so page titles and tabs get the bui look plus active-tab
highlighting.

`PageBlueprint` uses this component for the header of **every** page, and — when
a page has `SubPageBlueprint` sub-pages — to render those sub-pages as **tabs**
(e.g. the flux `list`/`tree` tabs, the muster section). Backstage ships only a
stub default for `PageLayout`; **if `GSPageLayout` is removed the app falls back
to that stub, whose tabs are plain relative `<a href="list">` anchors with no
active state.** That regresses tabbed pages: from `/flux/list`, clicking a tab
appends (`/flux/list/tree`) instead of switching, and no tab is highlighted.
`GSPageLayout` fixes this by turning each sub-page's relative `path` into an
absolute href.

Guidelines when building pages:

- **Tabbed pages** — declare a `PageBlueprint` (no loader) plus one
  `SubPageBlueprint` per tab, each with a **relative** `path` (`list`, `tree`).
  Keep the paths relative; `GSPageLayout` resolves them. See
  `plugins/flux/src/plugin.tsx` and `plugins/muster/src/plugin.tsx`.
- **Pages that render their own bui `PluginHeader`** (e.g. the clusters and
  deployments sections, which use the `useLayoutTabs` hook in `plugins/gs`)
  must pass `noHeader: true` to `PageBlueprint` so `GSPageLayout` skips its
  header and just renders the content — otherwise you get a double header.
- Do **not** reintroduce a classic `<Page>`/`<Header>` scaffold on an NFS page;
  it causes a double scrollbar and duplicate header under the app shell.

## Scroll position on navigation

react-router keeps the window's scroll position across client-side navigation,
so a link from far down a list opens the next page scrolled down by the same
amount. **A page opened by a link starts at its top.** Every router of a
section whose pages link to each other — a list and its detail pages, a
wizard's steps — calls `useScrollToTopOnNavigation()` from
`@giantswarm/backstage-plugin-ui-react` once, at its top:

```tsx
export const WorkflowsRouter = () => {
  useScrollToTopOnNavigation();
  return <Routes>…</Routes>;
};
```

It scrolls on a change of pathname, so a route-driven tab switch starts at the
top too, and leaves the position alone when only the query string changes (a
filter, a drawer) and on Back or Forward, where the browser restores it. `McpServersRouter`, `WorkflowsRouter` (muster) and
`AgentsRouter` (agent-platform) use it; a new section router does the same
rather than writing its own `window.scrollTo` effect.

In the Agent Platform shell, `ShellMain` (`packages/app`) calls it too, once
for every page in the shell, so a section router there that does not call it
(Sessions, for one) still opens a linked page at its top. The routers keep
their own call for the classic layout, where the shell is off.

A page that places its own opening position (the session page opens at its
newest turn) spreads `ownScrollPositionProps` from ui-react on the element
whose rendering triggers that scroll, and the hook leaves the page alone.
The hook reads the committed page for it, so it doesn't depend on which
effect runs first.

## Full-height sidebars and scroll containment

There is no bui `ScrollArea`, and the app shell gives a page nothing to inherit a
height from: its sidebar is `position: fixed` and sized against the viewport,
while the content column is static and content-sized, so a `height: 100%` or
`flexGrow` chain collapses to the content height. Every scroll container in this
repo is therefore hand-rolled, using one of three strategies.

1. **Sticky, page scrolls.** The panel sticks; the document keeps scrolling.
   Simplest, and impossible to get a double scrollbar out of, but the panel cannot
   scroll independently — fine for a short list, wrong for one that can outgrow
   the viewport. `plugins/plans/.../PullReviewPage`, `plugins/roadmap/.../ItemDetailPage`.

2. **Sticky with a viewport-offset `maxHeight`.** The panel scrolls internally
   while the page scrolls the rest. Use `PLUGIN_CONTENT_VIEWPORT_OFFSET` from
   `@giantswarm/backstage-plugin-ui-react` — `PluginHeader` (89) plus `Content`'s
   padding (24) — rather than writing the numbers again:

   ```ts
   maxHeight: `calc(100dvh - ${PLUGIN_CONTENT_VIEWPORT_OFFSET}px)`,
   ```

   `plugins/ai-chat/.../RecentConversations`.

3. **Measured offset.** `window.innerHeight - node.getBoundingClientRect().top`,
   re-measured on resize and via a `ResizeObserver`. The only one that survives a
   banner or filter row appearing above the panel — and the only one that costs a
   measurement every time the page reflows, so it is the wrong choice on a page
   whose body grows continuously (a streaming conversation, say).
   `plugins/flux-react/.../FluxOverview/ContentContainer`.

A fourth shape is not a scroll container in the page at all but a **full-screen
overlay over the content column**: `position: fixed` from `top: 0` to the
bottom, `right: 0`, and `left` set to the sidebar's width so the app sidebar
stays visible and usable. Read that width from `sidebarConfig` and
`useSidebarPinState()` (both from `@backstage/core-components`):
`drawerWidthOpen` when pinned, `drawerWidthClosed` otherwise, and on phones
`left: 0` with `bottom: mobileSidebarHeight` for the bar the sidebar turns into.
Give it `zIndex: theme.zIndex.appBar - 1` — under the sidebar, so its hover
fly-out still opens over the overlay, above everything else on the page. Toggle
the overlay as a class on the element that is already there rather than
rendering a second tree, so the content stays mounted (form drafts survive).
`plugins/plans/.../PullReviewPage` (the document panel's **Full screen**);
`plugins/ai-chat/.../AiChatDrawer` is the right-anchored cousin.

Two things that bite:

- **Keep the flex container's default `align-items: stretch`.** A `flex-start`
  content-sizes the sticky child, which then stops travelling past its own
  height. Nothing errors; the panel just silently fails to stick.
- **Choose which element owns the scroll deliberately.** Anything already relying
  on the document scroller — a `position: sticky; bottom` dock, a
  `scrollToBottom()` writing to `document.scrollingElement`, an auto-follow —
  breaks the moment its content moves into a scroll container of its own.

## ResizeObserver callbacks

**A `ResizeObserver` callback does not change the size of an observed element
that is no deeper in the tree than the one it was called for**: that element
itself, an ancestor, or any element at the same depth or above, watched by any
observer. Resizing a descendant is fine. Setting `style.height` or
`style.width` there, or state that re-renders such an element to another size
(autosizing, measuring then collapsing, equal-height layouts), makes an
observation the browser leaves undelivered in that frame. It reports
`ResizeObserver loop completed with undelivered notifications`: Sentry filters
it, but the webpack dev overlay shows it, and it fills the console. Observing a
wrapper does not help when its size follows.

- Defer the write to `requestAnimationFrame`, and cancel a pending frame on
  cleanup.
- Ignore entries whose observed dimension did not change: an autosizing field
  watches its width and sets its height.
- Size with CSS where it can: `field-sizing: content`, grid or flex.
- Measure a box the write does not affect.

`useAutosizeTextarea` in `@giantswarm/backstage-plugin-ui-react` does the first
two.

## Installable app (PWA)

`packages/app/public/manifest.json` makes the portal installable, opening at
the app's root (`start_url: "./"`). `public/sw.js` is a small service worker,
registered in production builds by `packages/app/src/pwa/registerServiceWorker.ts`:
it answers only a page load that fails, with `public/offline.html`, and caches
nothing else, so no API response or sign-in hop is ever served from a cache.
Bump its `CACHE` name when `offline.html` changes. The browser's install
prompt is caught before the app renders (`captureInstallPrompt` in
`ui-react`) and offered by `InstallAppBanner` on the Agent Platform home, on
phones only; iOS, which has no prompt, gets the Share-sheet steps
(`useInstallApp`).

Tests: `packages/app/src/pwa/registerServiceWorker.test.ts` (when and where
it registers), `packages/app/src/pwa/sw.test.ts` (the worker in a fake
service-worker global: what it precaches and clears, which requests it
answers) and `installApp.test.ts` in `ui-react` (the prompt held, used once,
forgotten on install).

### Retiring the worker

A registered worker stays in every browser that loaded the portal, after its
code is reverted. Removing `sw.js` does not remove it: a browser keeps the
worker it has when the update check finds no script. To retire it, keep
serving `sw.js` at the same address with this content for at least a few
weeks, and drop the registration from `index.tsx`:

```js
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.map(name => caches.delete(name)));
      await self.registration.unregister();
      const pages = await self.clients.matchAll({ type: 'window' });
      pages.forEach(page => page.navigate(page.url));
    })(),
  );
});
```

A browser checks the worker script past its HTTP cache on page loads (at
least once a day), installs the new one, and it deletes the caches,
unregisters itself and reloads the open pages without a worker.

## Storybook

The [Backstage Storybook](https://backstage.io/storybook/) allows to explore the
existing UI components in a number of different states. It renders stories from
the upstream `backstage/backstage` monorepo.

This repository has a Storybook of its own for the components of its plugins,
published at <https://giantswarm.github.io/backstage/>. Run it locally with
`yarn storybook` (port 6006; `yarn storybook -p <port>` for another).

To read the source behind a story (to learn a pattern or a component's props),
use the `index.json` → `importPath` → GitHub raw technique described in the
`ui` Claude Code skill (`.claude/skills/ui/SKILL.md`).
