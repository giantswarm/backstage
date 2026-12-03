---
'@giantswarm/backstage-plugin-gs-common': patch
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-muster': patch
---

In fixture mode, every seeded organization and installation carries a `shows` note, which its record type requires: an organization's says what its page shows in its state (and, while ready, for the person's role there; on the unreachable installation, that it did not answer), an installation's whether the portal reaches it and the governance mode its muster reports. `docs/fixtures-index.md` lists them under Organization and Installations, and its test fails when their notes don't each say something distinct. An installation now carries its `governance`, which muster's fixture reports. The fixtures subpath of `@giantswarm/backstage-plugin-gs-common` exports `GovernanceMode` and `organizationShows`.
