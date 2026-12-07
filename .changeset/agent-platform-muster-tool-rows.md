---
'@giantswarm/backstage-plugin-agent-platform': minor
'@giantswarm/backstage-plugin-agent-platform-common': minor
---

A session's tool activity rows read in words for calls of muster's tools, also when the agent reaches muster through a kagent toolserver (`<toolserver>.call_tool`, with the payload one `arguments` level deeper). A `call_tool` row reads "Tool call:" with the connector's logo and name and the tool called, `describe_tool` "Get tool info:" with the described tool's connector, and the search and read tools name what they looked for ("Find tools: x_kubernetes_*", "Get resource: <uri>"), without the toolserver's prefix or a cut-off JSON snippet. Opening a row shows the exact tool, the wrapper it ran in, the unwrapped arguments and the result. A call whose payload does not fit shows as it came. `agent-platform-common` adds `readMusterMetaCall` and `MUSTER_META_TOOLS`, and `unwrapProxiedCall` recognises the toolserver's prefix and wrapper and reports the meta tool (`muster`).
