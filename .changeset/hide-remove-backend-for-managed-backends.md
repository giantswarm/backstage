---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Offer **Remove backend** only for a backend a person registered. model-manager refuses to remove one that cluster-manager registered, since cluster-manager removes it with the cluster's model serving.
