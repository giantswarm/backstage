---
'backend': patch
---

The Helm chart's default BackendTrafficPolicy keeps each browser on one replica: Envoy Gateway hashes on the cookie `backstage-affinity` (24 h, `Path=/`, `SameSite=Lax`, `Secure`, `HttpOnly`), which it sets on the first response. The backend keeps per-person answers in each replica's memory (session refreshes, cluster access), so with two replicas half of them were computed twice. A browser whose replica goes away moves to another one and stays there. A `route.backendTrafficPolicy.spec` set by the deployment still replaces the default wholesale.
