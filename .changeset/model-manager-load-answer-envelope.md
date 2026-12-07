---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Read the loaded model from model-manager's `load_model` answer under `result`, where model-manager 2.0.0 answers it, as well as from the answer itself, as earlier releases answer it. Serving a model no longer fails with "answered a model this portal cannot read" against model-manager 2.0.0.
