---
'@giantswarm/backstage-plugin-muster': minor
'@giantswarm/backstage-plugin-agent-platform': patch
---

Where Connector Manager runs, connectors are added, edited, turned off and on, reconnected and removed through it, as you. Adding a connector asks for its location: the platform's public connectors, an organization's (members only) or the organization's public ones, among those you may add connectors to. An organization's connector can now be edited and removed. When an installation asks you to approve a change, the approval opens in the consent dialog. An edit is refused, not saved over, when someone changed the connector since you opened it. A connector applied from Git is turned off, on or removed through a pull request, whose link the dialog shows. A Platform server's settings come from the platform's configuration and are not changed here. Connector Manager takes no display name, tags or typed client secret, so the wizard does not offer them there. Where Connector Manager does not run, connectors are written as before.
