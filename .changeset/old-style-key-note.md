---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Customize › Credentials marks an organization key whose name does not say which kind uses it (`tenant-credential-<name>`): nothing new can use it, it will stop working in a coming release, and what uses it should move to a new key (giantswarm/giantswarm#40002).
