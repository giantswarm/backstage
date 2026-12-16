---
'@giantswarm/backstage-plugin-agent-platform-backend': major
'@giantswarm/backstage-plugin-agent-platform-common': major
'@giantswarm/backstage-plugin-agent-platform': minor
---

Speak the kagent 2.0 control-plane API, `kagent.api.v1`, and no longer `kagent.api.v1alpha1`: the backend needs a kagent controller of the 2.0 line. The session routes relay the v1 Session as it is: a session's Agent is `agent.ref` (`{namespace, name}`) with the Agent's `agent.uid`, and a session no longer lists `providers`. `agent-platform-common` parses that shape (an `agent` without `ref` names no Agent), and its `KagentSessionWorkspace` no longer has `providers`, so a session's workspace drawer no longer shows "Acting as you on". A message sent while the session's previous turn is still open is the 409 "still working" only when kagent's refusal carries the `KAGENT_TURN_ACTIVE` reason. Creating a share of a session whose agent runs on the claude, codex or BYO Harness answers 409 with kagent's own explanation. The agent namespaces read walks every page of `ListAgents`.
