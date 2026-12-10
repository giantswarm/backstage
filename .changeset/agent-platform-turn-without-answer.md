---
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-gs-common': patch
---

A session turn that kagent marks completed although the model returned no output now shows "This turn ended without an answer" in its place, with the model's stop reason when the runtime recorded one, instead of the person's message with nothing under it. Fixture mode seeds a session in that state, "Turn without an answer".
