---
'@giantswarm/backstage-plugin-agent-platform': patch
---

The inline approval card shows the request as rows: Agent, Connector and Tool, with the display name first and the technical name in brackets, then what the agent says. Show details lists the caller, who the call acts for, the setting, session, expiry, fingerprint and input in plain words. The card uses one text size, and Not now appears only when the card cannot show the request. A refused decision, such as one on an expired request, reads the request again and offers Done and Not now when nothing can be decided.
