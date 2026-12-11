---
'@giantswarm/backstage-plugin-agent-platform': minor
---

The agent editor shows which connector exceptions a save will drop and lets a person preview a proposed exception when agent-manager supports approval validation. A refused exception blocks the save and shows the reason on the review step.

The create wizard checks proposed exceptions before creating an agent. If agent-manager refuses an exception or cannot confirm it, the person can change it on the Tools step.
