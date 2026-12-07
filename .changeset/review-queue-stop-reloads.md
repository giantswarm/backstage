---
'@giantswarm/backstage-plugin-review-queue': patch
---

Stop the Reviews tab from reloading by itself while another installation's muster is re-polled, and from showing "signal is aborted without reason" when a cancelled PR state read was still waiting its turn.
