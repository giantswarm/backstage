---
'@giantswarm/backstage-plugin-gs-common': patch
'@giantswarm/backstage-plugin-agent-platform': patch
---

In fixture mode, every seeded session is named after the state it shows ("Approval pending", "Turn running", "Runtime lost") and carries a `shows` note, which its record type requires, and each installation has a session with a user message long enough to collapse behind Show more, and the agent's answer to it. `yarn fixtures index` writes `docs/fixtures-index.md` from the notes: per page, each state with its path in the base data set; a test fails when the committed index is out of date, or when the sessions' notes don't each say something distinct. The fixtures subpath of `@giantswarm/backstage-plugin-gs-common` exports `FixtureShows`, `SESSION_MESSAGES` and `SessionMessage`.
