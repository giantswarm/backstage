---
'@giantswarm/backstage-plugin-muster': minor
'@giantswarm/backstage-plugin-muster-react': minor
'@giantswarm/backstage-plugin-gs-common': minor
'@giantswarm/backstage-plugin-gs-node': patch
'app': patch
---

Where muster serves connector-manager 0.3.0 or later, a connector's page and the connector wizard's Test & Tools step now take the person's right to change the connector from connector-manager (`get_connector`'s `permissions.updateConnector`). Without that right, Edit, Change tool settings and the step's controls are off and name the right that is missing (update on MCP servers in the connector's namespace); where connector-manager does not know the right, they stay on and a refused save says the same. The tool settings are then saved through connector-manager's `set_connector_approval`, and an organization's connector gets Change tool settings at its own address (`…/-/<namespace>/<connector>/edit/test`); its Edit stays off. Without connector-manager nothing changes: the save stays muster's `core_mcpserver_set_approval`. muster's `connectorAdmin` is no longer read, and `connectorAdminOf` is removed from `@giantswarm/backstage-plugin-muster-react`. connector-manager's refusals answer as 4xx through the backend.
