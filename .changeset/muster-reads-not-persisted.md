---
'@giantswarm/backstage-plugin-kubernetes-react': patch
'@giantswarm/backstage-plugin-muster-react': patch
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-gs': patch
'@giantswarm/backstage-plugin-flux': patch
---

Never write a read through muster to the browser's storage. `shouldPersistQuery` now drops every query whose key starts with `muster`, in every persisted query client, and the persister drops such entries on restore, so a browser that holds them from an earlier release is cleaned up. The connector credentials of agent-platform's Customize screen, which were persisted, are now keyed under `muster`.
