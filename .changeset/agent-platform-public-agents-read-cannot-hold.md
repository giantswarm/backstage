---
'@giantswarm/backstage-plugin-agent-platform': patch
---

The agent lists show a public agent that agent-manager lists but the installation's own read of Agents cannot hold: one whose release has not rendered its Agent (a first install that failed shows Not ready, with the release's message), and one in a public namespace where the person's read was refused while other namespaces answered. The lists read agent-manager's public listing again every minute while it names public agents, and at once when an agent goes, so such a row follows a failed install or a deletion made elsewhere. An agent deleted while the list is open still does not come back, and a release being uninstalled shows nowhere.
