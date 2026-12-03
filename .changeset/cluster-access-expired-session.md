---
'@giantswarm/backstage-plugin-gs': patch
---

Stop the cluster access probe from retrying an expired session. A probe whose token could not be had is no longer retried, so it keeps the session-expired state instead of turning it into a degraded one. While the main session is gone, a refresh tick asks it once instead of every installation refreshing it again, and probing resumes as soon as the person signs in.
