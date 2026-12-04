import type { RouteTabSpec } from '@giantswarm/backstage-plugin-ui-react';

/**
 * An organization page's tabs, each its own address under the page's.
 * Members is the index, so the page's own address. Agents holds the
 * organization namespace's agents and, for its admins, the public
 * namespace's. Egress is a tab here; the organization's connectors are on
 * the Connectors list under Customize, by their owner. Exported for telemetry, which reports the tab as the page
 * view's `view` and needs the closed set.
 */
export const ORGANIZATION_PAGE_TABS: RouteTabSpec[] = [
  { id: 'members', path: '', title: 'Members' },
  { id: 'agents', path: 'agents', title: 'Agents' },
  { id: 'models', path: 'models', title: 'Models' },
  { id: 'egress', path: 'egress', title: 'Egress' },
];
