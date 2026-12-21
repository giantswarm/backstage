---
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-gs-common': patch
---

Add a catalog entity's page to the Software section, `/software/catalog/<kind>/<namespace>/<name>`, for every kind: a header with Inspect with AI (Troubleshoot with AI where the catalog reports errors), Use template on a template, and a ⋮ menu; an Overview with a panel per relation and a facts column; and the Dependencies, Definition and Graph tabs. The Catalog list's rows open it, and its Owner cells open the owner's page. The fixture catalog now has relations, links and annotations, and counts ownership per owner.
