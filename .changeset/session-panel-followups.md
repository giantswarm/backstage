---
'@giantswarm/backstage-plugin-agent-platform': minor
'app': patch
---

Fix three issues of the Agent Platform's session panel. The panel is now mounted by the app's layout, inside the shell's providers, instead of as `app-root-element:agent-platform/session-panel` (removed; the app renders the newly exported `SessionPanelGate`): its times are local, as on the shell's pages, and shared components in it behave as in the shell. On the create-agent assist, a resize that ends at the wizard frame's limit no longer replaces the wider width the person chose. The panel offers an agent only once every installation's agents have loaded, so a click never starts a session with an agent that an installation answering later would have displaced, and a `<namespace>/<name>` `portalAssistant` is matched only once every installation has answered.
