import type { RouteTabSpec } from '@giantswarm/backstage-plugin-ui-react';

/**
 * An organization page's tabs, each its own address under the page's.
 * Members is the index, so the page's own address. Its agents are on
 * Customize, Agents, and its connectors on Customize, Connectors, each with
 * the Owner filter. Exported for telemetry, which reports the tab as the page
 * view's `view` and needs the closed set.
 */
export const ORGANIZATION_PAGE_TABS: RouteTabSpec[] = [
  { id: 'members', path: '', title: 'Members' },
  { id: 'models', path: 'models', title: 'Models' },
  { id: 'egress', path: 'egress', title: 'Egress' },
];
