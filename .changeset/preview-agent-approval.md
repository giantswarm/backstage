---
'@giantswarm/backstage-plugin-agent-platform': minor
---

The agent editor shows which connector exceptions a save would drop. When agent-manager advertises approval previews, a proposed approval change requires a successful preview. The review explains a refusal or a missing confirmation. Installations that explicitly lack preview support retain the existing edit workflow for connector admins.

The create wizard checks proposed exceptions before creating an agent. If agent-manager refuses an exception or cannot confirm it, the person can change it on the Tools step.
