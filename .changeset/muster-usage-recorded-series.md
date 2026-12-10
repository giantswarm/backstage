---
'@giantswarm/backstage-plugin-muster-backend': patch
---

Read the connector usage from muster's recorded usage series (`muster:downstream_tool_calls:increase5m` and the duration buckets, giantswarm/muster#2086) where they exist, and from the raw series before they start or where muster does not record them. On the raw series every muster pod adds its own series, which made a 30-day Connectors tab take about 20 s.
