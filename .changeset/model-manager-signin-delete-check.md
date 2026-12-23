---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Adding, editing or deleting a model asks a person who is not signed in to Model Manager to sign in, instead of saying that the installation cannot save the change. A model's page reads from Model Manager whether the person may delete it, so Delete is offered where muster asks to approve each `delete_model` call.
