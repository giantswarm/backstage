---
'@giantswarm/backstage-plugin-agent-platform-common': major
'@giantswarm/backstage-plugin-ui-react': minor
'@giantswarm/backstage-plugin-gs-common': minor
---

The number and day formatters (`formatCount`, `formatSeconds`, `formatMilliseconds`, `formatBytes`, `groupedNumberFormat`, `formatDayTick`, `formatDayTooltip`, `formatDayWithYear`) and the usage window (`parseUsageWindow`, `usageWindowNoun`, `lastDaysLabel` and the rest of `usageWindow`) move from `agent-platform-common` to `ui-react`, and `utcDayKey` moves to `gs-common`. `agent-platform-common` no longer exports them: import them from their new packages.
