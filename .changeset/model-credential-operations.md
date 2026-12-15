---
'@giantswarm/backstage-plugin-agent-platform': minor
'app': patch
---

Model configuration, default changes and deletion of installation and organization models use agent-manager instead of direct Kubernetes writes. Organization models take a display name, with the technical name filled in from it, and a Vertex AI model's Google Cloud project must be a project ID.
