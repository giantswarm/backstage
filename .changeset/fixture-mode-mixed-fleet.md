---
'@giantswarm/backstage-plugin-gs-common': minor
'app': patch
---

Fixture mode has a `mixed-fleet` scenario (`?fixtures=mixed-fleet`): the base data set, but `fennel` serves no muster API group and `tarragon`'s list of API groups fails with a 503, so the installation inventory says `fennel` runs no muster and cannot read `tarragon`. The Organizations page shows there how it counts the installations it could not check. `FIXTURE_SCENARIOS` in `@giantswarm/backstage-plugin-gs-common` lists it.
