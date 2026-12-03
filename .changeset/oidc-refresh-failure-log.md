---
'@giantswarm/backstage-plugin-auth-backend-module-gs': patch
---

A failed session refresh of the main OIDC provider is logged at warn with the provider and its reason (the issuer's OAuth error code, a transport error code, or `scope_widened`), without any token or identity value.
