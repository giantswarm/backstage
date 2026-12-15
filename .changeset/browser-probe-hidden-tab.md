---
'@giantswarm/backstage-plugin-gs': patch
---

The browser cluster access probe skips its five-minute ticks while the tab is hidden and probes once when it is shown again, so a background tab no longer refreshes the session and mints cluster tokens every five minutes.
