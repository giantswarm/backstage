---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Agent editor: _Allow_ over a connector's _Ask_ can be picked by anyone, and agent-manager decides whether the person may grant it: its approval preview on the review step, or its save. The editor no longer reads muster's `connectorAdmin`, and without the preview it shows no exceptions note of its own before a save.
