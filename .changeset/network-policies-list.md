---
'@giantswarm/backstage-plugin-agent-platform': minor
'@giantswarm/backstage-plugin-muster': minor
'@giantswarm/backstage-plugin-gs-common': minor
---

Customize has a Network policies list (`/customize/netpolicies`): every network policy (kagent EgressPolicy) of the platform and of your organizations on the installations in scope, with its owner, its origins and the header the egress gateway adds, Replace credential where you may replace the organization's credentials, and an Owner filter kept in the address as `?owner=<namespace>`. An installation whose agent-manager does not support network policies says so. An organization page no longer has an Egress tab; its old address lands on Members. muster exports the Owner filter's address hooks (`useLinkedOwners`, `useOwnerFilterAddress`, `useOwnersOfInstallation`) for other lists. Fixture mode seeds network policies in the organizations, a failing read, and an installation without the capability.
