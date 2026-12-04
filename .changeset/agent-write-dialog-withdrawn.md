---
'@giantswarm/backstage-plugin-agent-platform': patch
---

A write dialog of an agent (Update skills, Change Harness, Delete) that is open when a fresh read makes the agent read-only (its ownership turned uncertain, say) no longer writes, live or by pull request: it says why and offers only Close. Fixture mode shows one agent with `managed: unconfirmed` on `fennel`.
