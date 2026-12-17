---
'@giantswarm/backstage-plugin-agent-platform': minor
'@giantswarm/backstage-plugin-gs-react': minor
'@giantswarm/backstage-plugin-gs-common': minor
'@giantswarm/backstage-plugin-gs': patch
'@giantswarm/backstage-plugin-agent-platform-backend': minor
---

Customize › Network policies › Blocked outgoing connections lists the destinations the egress gateway refused to agents in the last 24 hours, 7 or 30 days, with attempts, agents, sessions, last seen and whether an egress setting can allow each; a destination's page lists the agents with what allows it and the sessions. Network policies points to it when something was refused in the last 30 days. gs-react adds `useMimirRangeQueryFn`; gs-common registers the refusal counter and its fixture series, which gs's fixture Mimir serves. agent-platform-backend adds `GET /kagent/session-agents`: each session's id and agent, everyone's included, where kagent grants the person `SessionAllCreators`, so the destination page names the agent of someone else's session.
