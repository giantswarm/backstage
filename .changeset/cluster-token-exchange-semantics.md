---
'@giantswarm/backstage-plugin-auth-backend-module-gs': patch
'@giantswarm/backstage-plugin-kubernetes-react': patch
'app': patch
---

Cluster token caches are scoped to the subject token as well as the user and installation. Client authentication uses form-encoded credentials, and ambiguous exchange errors no longer report an expired subject token. Authentication logs accept only known error codes and omit user identities. Sign-out and query persistence tolerate browsers that deny local storage access.
