---
'@giantswarm/backstage-plugin-agent-platform-common': major
'@giantswarm/backstage-plugin-ui-react': minor
'@giantswarm/backstage-plugin-gs-common': minor
'@giantswarm/backstage-plugin-gs-react': minor
---

The number and day formatters (`formatCount`, `formatSeconds`, `formatMilliseconds`, `formatBytes`, `groupedNumberFormat`, `formatDayTick`, `formatDayTooltip`, `formatDayWithYear`) move from `agent-platform-common` to `ui-react`, the Usage screen's time window (`parseUsageWindow`, `usageWindowNoun`, `lastDaysLabel` and the rest of `usageWindow`) to `gs-react`, and `utcDayKey` to `gs-common`. `agent-platform-common` no longer exports them: import them from their new packages.
