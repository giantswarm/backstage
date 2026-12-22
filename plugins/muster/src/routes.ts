import {
  createExternalRouteRef,
  createRouteRef,
  createSubRouteRef,
} from '@backstage/frontend-plugin-api';
import { ORGANIZATION_CONNECTOR_SEGMENT } from '@giantswarm/backstage-plugin-muster-react';

/**
 * The Customize screen's Connectors tab (`/customize/connectors`): the
 * connector pages, the tools beneath them and the registration wizard. A
 * sub-page of the app's Customize page, so its route refs resolve under it;
 * the list at the bare path is the Customize screen's own.
 */
export const mcpServersRouteRef = createRouteRef();

// The registration wizard (`new`, `new/sign-in`, `new/test`) — the same shape
// as agent creation's `new` + `new/skills` + `new/review` under the agents
// tab. `new` is a reserved word here: no installation can be named so.
export const newMcpServerRouteRef = createSubRouteRef({
  path: '/new',
  parent: mcpServersRouteRef,
});

export const newMcpServerSignInRouteRef = createSubRouteRef({
  path: '/new/sign-in',
  parent: mcpServersRouteRef,
});

export const newMcpServerTestRouteRef = createSubRouteRef({
  path: '/new/test',
  parent: mcpServersRouteRef,
});

// A connector's page and a tool's page beneath it, on the installation that
// runs them: identity lives in the path, never in the query. `:server` is
// the family name for a server family, the CR name for muster's own singular
// server and `muster` for muster's own tools; `:tool` is the full muster tool
// name. Two segments, so a connector page never reads as the list's retired
// sub-tabs (`infrastructure`, `internal`, `families`), which are one.
//
// Built and read through one helper, `lib/connectorAddress.ts`
// (`useServerPageLinks` links with it), never by hand: an organization's
// connector has the `-/<namespace>/<name>` form below instead.
export const mcpServerRouteRef = createSubRouteRef({
  path: '/:installation/:server',
  parent: mcpServersRouteRef,
});

export const mcpServerToolRouteRef = createSubRouteRef({
  path: '/:installation/:server/tools/:tool',
  parent: mcpServersRouteRef,
});

// An organization's connector, a singular server outside muster's namespace,
// and a tool's page beneath it: `-/<namespace>/<name>`, as two organizations
// may each own a connector of one name. `-` is no Kubernetes name, so it
// never takes a muster connector's address; the form skill pages use for a
// git host (`-/<host>/…`).
export const mcpOrganizationServerRouteRef = createSubRouteRef({
  path: `/:installation/${ORGANIZATION_CONNECTOR_SEGMENT}/:namespace/:server` as const,
  parent: mcpServersRouteRef,
});

export const mcpOrganizationServerToolRouteRef = createSubRouteRef({
  path: `/:installation/${ORGANIZATION_CONNECTOR_SEGMENT}/:namespace/:server/tools/:tool` as const,
  parent: mcpServersRouteRef,
});

// Editing a registered connector: the registration wizard prefilled, its
// steps under the connector's own address (`edit`, `edit/sign-in`,
// `edit/test`), the one edit shape agents and models share.
export const editMcpServerRouteRef = createSubRouteRef({
  path: '/:installation/:server/edit',
  parent: mcpServersRouteRef,
});

export const editMcpServerSignInRouteRef = createSubRouteRef({
  path: '/:installation/:server/edit/sign-in',
  parent: mcpServersRouteRef,
});

export const editMcpServerTestRouteRef = createSubRouteRef({
  path: '/:installation/:server/edit/test',
  parent: mcpServersRouteRef,
});

// Editing an organization's connector: the same steps under its own address,
// which the edit gate opens only where connector-manager writes it.
export const editOrganizationMcpServerRouteRef = createSubRouteRef({
  path: `/:installation/${ORGANIZATION_CONNECTOR_SEGMENT}/:namespace/:server/edit` as const,
  parent: mcpServersRouteRef,
});

export const editOrganizationMcpServerSignInRouteRef = createSubRouteRef({
  path: `/:installation/${ORGANIZATION_CONNECTOR_SEGMENT}/:namespace/:server/edit/sign-in` as const,
  parent: mcpServersRouteRef,
});

export const editOrganizationMcpServerTestRouteRef = createSubRouteRef({
  path: `/:installation/${ORGANIZATION_CONNECTOR_SEGMENT}/:namespace/:server/edit/test` as const,
  parent: mcpServersRouteRef,
});

/** The Customize screen's Workflows tab (`/customize/workflows`). */
export const workflowsRouteRef = createRouteRef();

/** One workflow's page, on the installation it runs on. */
export const workflowDetailRouteRef = createSubRouteRef({
  path: '/:installation/:name',
  parent: workflowsRouteRef,
});

/**
 * The agent-platform shell's Customize page (`/customize`), whose Connectors
 * tab a connector's page sits under. A page of the app, bound there; unbound,
 * a connector's page links nowhere above itself.
 */
export const customizeExternalRouteRef = createExternalRouteRef();

/**
 * The Usage page's Connectors view (`/usage/connectors`), every connector's
 * tool calls on an installation, which a connector's Usage tab opens. A page
 * of the agent-platform plugin, bound by the app; unbound, the tab has no
 * link there.
 */
export const usageConnectorsExternalRouteRef = createExternalRouteRef();
