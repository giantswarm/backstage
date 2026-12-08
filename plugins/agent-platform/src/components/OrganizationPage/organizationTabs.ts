import type { RouteTabSpec } from '@giantswarm/backstage-plugin-ui-react';

/**
 * An organization page's tabs, each its own address under the page's.
 * Members is the index, so the page's own address. Its agents, models and
 * connectors are on Customize, Agents, Models and Connectors, with the Owner
 * filter. Exported for telemetry, which reports the tab as the page
 * view's `view` and needs the closed set.
 */
export const ORGANIZATION_PAGE_TABS: RouteTabSpec[] = [
  { id: 'members', path: '', title: 'Members' },
  { id: 'egress', path: 'egress', title: 'Egress' },
];
