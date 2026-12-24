# muster-react

Web library of the [muster](https://github.com/giantswarm/muster) gateway
client, for every frontend plugin that reads or writes through muster:

- the API refs `musterApiRef` and `musterAuthProvidersApiRef`, their types and
  the client `MusterApiClient`, with the errors a call through muster can end
  in (`MusterUnauthorizedError`, `PortalSessionEndedError`, …);
- server availability (`useMusterServerAvailability`), the installations
  muster serves (`useMusterInstallations`) and polling
  (`musterPollingOptions`);
- sign-in to an MCP server (`ServerSignIn`, `useServerSignIn`,
  `McpAuthDialog`, `ConnectorSignInAlert`, `ProviderAppConnections`), and in
  this tab for a page that shows nothing without it (`useSignInRedirect`);
- the shared components (`ToolTable`, `ConnectorLogo`, the approval badge and
  radio group) and the helpers for connector names, keys, owners and
  addresses;
- the plumbing of calls to manager MCP servers through muster
  (`useMusterPluginApi`, `portalSession`, `GitOpsCommit`).

The muster plugin (`@giantswarm/backstage-plugin-muster`) registers the API
implementations and holds the Customize screen's Connectors and Workflows
pages. Which package may import which: `docs/plugin-architecture.md`.

`@giantswarm/backstage-plugin-muster-react/testUtils` is for tests only:
`musterWithSignInLands` stands in for `ServerSignIn` with buttons that land a
sign-in.
