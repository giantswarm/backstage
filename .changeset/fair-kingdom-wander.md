---
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-muster': minor
---

Organizations: the page checks only the installations that run Muster, as the Connectors page lists them. An installation without Muster is no longer counted under "Organizations could not be checked", and one the portal is still checking for Muster is not counted while it checks. One the portal cannot check for Muster (its cluster access fails, or the check itself failed) is counted, with that reason. The muster plugin exports `selectMusterInstallations`, its rule for which installations run Muster.
