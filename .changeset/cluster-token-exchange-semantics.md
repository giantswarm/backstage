---
'@giantswarm/backstage-plugin-auth-backend-module-gs': patch
'@giantswarm/backstage-plugin-kubernetes-react': patch
'@giantswarm/backstage-plugin-gs': patch
'app': patch
---

Cluster token caches are scoped to the subject token as well as the user and installation. Client authentication uses form-encoded credentials, and ambiguous exchange errors no longer report an expired subject token. Authentication logs accept only known error codes and omit user identities. Sign-out and query persistence tolerate browsers that deny local storage access.

Cluster connection details identify a portal client authentication failure separately from an unreachable token broker or a rejected user session.
