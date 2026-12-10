---
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-agent-platform-common': patch
'@giantswarm/backstage-plugin-kubernetes-react': patch
---

The chip in a session's message composer shows the session's cost again beside the context window, where the cost is real: the cost the agent's runtime reported for its turns, or an estimate at the observed price of the session's own model. The chip rounds it to cents ($0.04, or "<$0.01" under a cent); its popover has a row for it with the finer figure, Reported cost or Est. cost, and a one-line basis. A session on a ChatGPT subscription, or one whose model the gateway has not priced, shows no cost and no placeholder, as before; so does a session before it has counted any tokens, and one whose agent or model is still being read. A reported cost counts only when every usage report carried one above zero, else the estimate applies. An agent's or the installation's blended rate is never shown. `ModelConfig` has `isSubscription()`; `TokenUsage` marks a cost only some reports carried (`costPartial`).
