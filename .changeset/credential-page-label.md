---
'@giantswarm/backstage-plugin-ui-react': minor
'@giantswarm/backstage-plugin-gs-react': minor
'@giantswarm/backstage-plugin-gs-backend': patch
'@giantswarm/backstage-plugin-gs': patch
'@giantswarm/backstage-plugin-ai-chat': patch
'app': patch
---

The consent dialog and the chat's URL prompt name an address on an installation's credential-api origin, `gs.installations.<name>.agentPlatform.credentialApi.origin`, as "Credential page of <installation>". The signed-in config now serves that origin. `ExternalUrlConsentRequest.purpose` is removed: the origin decides, and `ExternalUrlConsentDialogHost` takes the installations' credential pages as `credentialPages`.
