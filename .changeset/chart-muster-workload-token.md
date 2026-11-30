---
'backend': minor
---

The Helm chart projects the portal's ServiceAccount token for muster (audience `muster`) and sets `muster.workloadTokenFile` on it with `backstage.musterWorkloadToken.enabled` (off by default), so a portal deployed on its own can decide tool approvals inline once muster binds its ServiceAccount to `muster-approval-decider`.
