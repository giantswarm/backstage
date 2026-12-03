---
'@giantswarm/backstage-plugin-kubernetes-react': minor
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-gs': patch
'@giantswarm/backstage-plugin-flux': patch
'app': patch
---

The lists the portal keeps in the browser between visits belong to the person who signed in: another person signing in on the same browser starts without them, and signing out removes them. `kubernetes-react` adds `usePluginQueryPersister`, an `owner` option on `createPluginQueryPersister`, `removePluginQueryCaches` and `PLUGIN_QUERY_CACHE_KEY_PREFIX`; persisted caches now live under that prefix.
