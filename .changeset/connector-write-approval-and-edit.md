---
'@giantswarm/backstage-plugin-muster-react': patch
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-muster': patch
---

A tool call a person started waits until they are done on the page it asks for (muster's approval, a sign-in, a credential page), instead of ending in "answered cancel" while the page is open. The `waitForPage` option of `MusterCallOptions` is removed: `urlElicitation` always waits. Editing an organization's connector keeps its namespace in the address of each step, so the edit no longer stays on "Reading the connector…".
