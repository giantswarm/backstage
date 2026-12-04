---
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-gs-common': patch
---

An organization whose Flux labels agent-manager cannot confirm (`gitOpsUnconfirmed`, agent-manager 4.3 and later) is changed as one applied from git: Delete organization opens a pull request, and its admins and content are changed by pull request. The Admins section and the delete dialog say why, with agent-manager's reason under "What agent-manager reports".

gs-common's fixture data set marks the organization that agent-manager's fixture seeds Flux labels it cannot confirm on (`FixtureOrganization.seeded`, `OrganizationSeed`).
