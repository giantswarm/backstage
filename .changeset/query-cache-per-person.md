---
'@giantswarm/backstage-plugin-kubernetes-react': patch
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-gs': patch
'@giantswarm/backstage-plugin-flux': patch
'app': patch
---

The query caches the gs, flux and Agent Platform plugins keep in the browser's local storage are kept per person (the key ends with the user entity ref) and removed on sign-out, so a second person signing in on the same browser never sees what the first person's account could read. `createPluginQueryPersister` takes a required `person` and refuses a key that does not end with `-react-query-cache`; `removePersistedQueryClients` removes every plugin's cache and stops further writes from the page.
