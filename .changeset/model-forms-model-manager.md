---
'@giantswarm/backstage-plugin-agent-platform': minor
---

Add model and Edit model save through Model Manager where the installation's release takes the form's fields, and models it wrote can be edited and deleted from the portal. Other installations save through Agent Manager as before.

A stored key is no longer sent to a new endpoint: changing the endpoint of a model with a key asks for the key, and saves both together. Where the installation's Model Manager cannot do that yet, the change is refused, and a new model is needed for the endpoint. A new endpoint of a model with a key must use https.
