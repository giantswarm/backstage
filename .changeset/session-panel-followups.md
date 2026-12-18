---
'@giantswarm/backstage-plugin-agent-platform': minor
'app': patch
---

Fix three issues of the Agent Platform's session panel. The panel is now mounted by the app's layout, inside the shell's providers, instead of as `app-root-element:agent-platform/session-panel` (removed; the app renders the newly exported `SessionPanelGate`): its times are local, as on the shell's pages, and shared components in it behave as in the shell. On the create-agent assist, a resize that ends at the wizard frame's limit no longer replaces the wider width the person chose. The panel offers an agent only once no installation that could change the choice is still loading (for a default, those listed ahead of it; for a `<namespace>/<name>` `portalAssistant`, every installation; for `<installation>/<namespace>/<name>`, that one), and decides without an installation that has not answered 10 seconds after it started loading; `useAgents` gains `pendingInstallations`. A panel that fails, such as its code failing to load after a deploy, is reported as a notice and leaves the page in place.
