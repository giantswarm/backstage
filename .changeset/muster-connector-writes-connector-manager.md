---
'@giantswarm/backstage-plugin-muster': minor
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-ui-react': minor
'@giantswarm/backstage-plugin-muster-react': minor
---

Where connector-manager runs, connectors are added, edited, turned off and on, reconnected and removed through it, as you, and adding one asks for its Owner and, for an organization, its Visibility, as New agent and New model do, among those you may add connectors to. An organization's connector can now be edited and removed. Where the installation asks you to approve a change, the approval opens in the consent dialog. An edit is refused, not saved over, when someone changed the connector since you opened it. A connector applied from Git is turned off, on or removed through a pull request, whose link the dialog shows. A Platform server's settings come from the platform's configuration and are not changed here. connector-manager takes no display name, tags or typed client secret, so the wizard does not offer them there. Where it does not run, connectors are written as before. `VisibilityField` and the owner helpers move from the agent-platform plugin to ui-react, so the connector wizard shares them. `callManagerTool` moves from the agent-platform plugin to muster-react, where the muster plugin's `ConnectorManagerClient` uses it too.
