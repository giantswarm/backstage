---
'@giantswarm/backstage-plugin-kubernetes-react': major
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-gs': patch
'@giantswarm/backstage-plugin-flux': patch
'app': patch
---

The lists the portal keeps in the browser between visits belong to the signed-in user. Plugin cache keys include the user entity reference, and sign-out removes every plugin's persisted cache and stops pending writes. `usePluginQueryPersister` binds persistence to the current identity; browser storage failures disable persistence without preventing sign-out.

**Breaking**: callers of `createPluginQueryPersister` must pass `getUserEntityRef: async () => (await identityApi.getBackstageIdentity()).userEntityRef` and use a plugin-specific key ending in `-react-query-cache`. `usePluginQueryPersister` supplies the identity callback for React providers. Unscoped cache keys are removed instead of restored.
