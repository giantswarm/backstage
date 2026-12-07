---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Read model-manager's `load_model` answer both as the loaded model and as the loaded model under `result`, the shape model-manager answers from giantswarm/model-manager#519. Serving a model no longer fails with "answered a model this portal cannot read" against that release.
