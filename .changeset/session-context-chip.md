---
'@giantswarm/backstage-plugin-agent-platform': patch
---

The chip in a session's message composer now shows only how full the context window is, no cost: a session on a subscription read "–" there. Its popover lists the model, the context used, the tokens in and out and the turns. Where a session has no context reading (no turn yet, or a turn total over several calls), the chip shows the model's name instead ("Context n/a" when that is not known either). The chip's text is no longer bold. `SessionCostPopover` is now `SessionContextPopover`.

The chip also shows the share of the context window where it showed a raw count before: the session page kept the agents it had read before their models, so it never knew the session's model when the models arrived after the agents.
