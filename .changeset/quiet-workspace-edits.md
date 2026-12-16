---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Avoid save conflicts when only a workspace's status changed. The editor uses the workspace etag when available and keeps using resourceVersion with older workspace managers.
