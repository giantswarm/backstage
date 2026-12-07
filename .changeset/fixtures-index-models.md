---
'@giantswarm/backstage-plugin-gs-common': patch
'@giantswarm/backstage-plugin-agent-platform': patch
---

In fixture mode, every seeded model and every model hosting backend, served model, GPU cluster, GPU pool and cache claim carries a `shows` note, and `docs/fixtures-index.md` lists them under Model, Model hosting: Running models, GPU pools and Model cache, each with its path in the base data set. The models are now records of the data set (`models`), which agent-manager's fixture serves as before. The fixtures subpath of `@giantswarm/backstage-plugin-gs-common` exports `FixtureModelConfig`, `ModelState`, `MODEL_STATES` and the seeded models' names.
