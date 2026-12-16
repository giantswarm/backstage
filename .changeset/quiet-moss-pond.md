---
'@giantswarm/backstage-plugin-muster': patch
---

Save connector tool settings with `etag` when connector-manager supports it and keep using `ifMatch` on older versions. Both versions now show the same warning if the connector changed during the save.
