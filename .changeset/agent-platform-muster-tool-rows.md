---
'@giantswarm/backstage-plugin-agent-platform': minor
'@giantswarm/backstage-plugin-agent-platform-common': minor
---

A session's tool activity rows read in words for calls of muster's tools, also when the agent reaches muster through a kagent toolserver (`<toolserver>.call_tool`, with the payload one `arguments` level deeper). A `call_tool` row reads "Tool call:" with the connector's logo and name and the tool called, `describe_tool` "Get tool info:" with the described tool's connector, and the search and read tools name what they looked for ("Find tools: x_kubernetes_*", "Get resource: <uri>"), without the toolserver's prefix or a cut-off JSON snippet. Opening a row shows the exact tool, the wrapper it ran in, the unwrapped arguments and the result. A call counts as muster's only when its toolserver is muster's for the agent (`muster` or the agent's own name), or, without a prefix, when its arguments fit muster's schema; anything else, and a call whose payload does not fit, shows as it came. An approval row and the approval card name a proposed meta call the same way, and the card shows the arguments as Allow sends them. Every collapsed tool row now names its tool in the text's own font, not in monospace; opening a row leads with the exact tool name in monospace, above the arguments and the result.

The Usage page counts a `call_tool` through the agent's toolserver as the tool it called, as it already did for one without a prefix.

`agent-platform-common` adds `readMusterMetaCall`, `MUSTER_META_TOOLS`, `musterToolserversOf` and `MUSTER_GATEWAY_TOOLSERVER`. `unwrapProxiedCall`, `readProposedCall` and `reduceSessionUsage` take the session's muster toolservers, and `unwrapProxiedCall` reports the meta tool (`muster`).
