---
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-gs-common': patch
---

A Software app's page has a Routes tab where its environment has Mimir: the hostnames of the HTTPRoutes in the namespace it runs in, each a link that opens in a new tab, with its certificate's state and expiry. A certificate that expired or expires within two weeks is also a warning above the table.
