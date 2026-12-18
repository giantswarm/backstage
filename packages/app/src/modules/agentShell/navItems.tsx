import type { IconElement, RouteRef } from '@backstage/frontend-plugin-api';
import { agentPlatformPlugin } from '@giantswarm/backstage-plugin-agent-platform';
import AddCircleOutlineIcon from '@material-ui/icons/AddCircleOutline';
import BarChartIcon from '@material-ui/icons/BarChart';
import ChatBubbleOutlineIcon from '@material-ui/icons/ChatBubbleOutline';
import CodeIcon from '@material-ui/icons/Code';
import SearchIcon from '@material-ui/icons/Search';
import GroupIcon from '@material-ui/icons/Group';
import LaunchIcon from '@material-ui/icons/Launch';
import SettingsIcon from '@material-ui/icons/Settings';
import StorageIcon from '@material-ui/icons/Storage';
import TuneIcon from '@material-ui/icons/Tune';
import {
  customizeRouteRef,
  homeRouteRef,
  platformRouteRef,
  softwareRouteRef,
} from './routes';

type AgentShellNavItemBase = {
  id: string;
  title: string;
  /** Drawn at the rail's and the menu's icon size. */
  icon: IconElement;
  position: 'top' | 'bottom' | 'profileMenu';
  /** The label under the icon in the phone's bottom bar, when shorter. */
  barTitle?: string;
  /**
   * Only in the mobile bar, which has no recent-sessions list and so no
   * "All sessions" link.
   */
  mobileOnly?: boolean;
  /**
   * Where the item goes at phone width (T22 D1): the bottom bar holds five
   * labelled items — New session, Sessions, Search, Customize, Profile — so
   * the rest move into the Profile menu. Default `'bar'`.
   */
  phone?: 'bar' | 'profileMenu';
  /** Opens in a new tab — for links that leave the shell. */
  newTab?: boolean;
  /**
   * A cross-link into the other portal: shown only while the deployment serves
   * that portal too (`app.portals`), left out when the shell is the whole
   * navigation.
   */
  crossLinkTo?: 'platformPortal';
};

/**
 * One entry of the agent shell's rail. `routeRef` entries are left out when
 * their route is not bound; `menu` entries open a menu instead of navigating.
 */
export type AgentShellNavItem = AgentShellNavItemBase &
  ({ path: string } | { routeRef: RouteRef } | { menu: 'profile' });

export const agentShellNavItems: AgentShellNavItem[] = [
  {
    id: 'new-session',
    title: 'New session',
    icon: <AddCircleOutlineIcon fontSize="small" />,
    routeRef: homeRouteRef,
    position: 'top',
  },
  {
    id: 'sessions',
    title: 'Sessions',
    icon: <ChatBubbleOutlineIcon fontSize="small" />,
    routeRef: agentPlatformPlugin.routes.sessions,
    position: 'top',
    mobileOnly: true,
  },
  // A phone's Search is a page (`/find`), a section like the others; the
  // desktop rail opens the ⌘K palette instead (`PaletteSearchItem`).
  {
    id: 'search',
    title: 'Search',
    icon: <SearchIcon fontSize="small" />,
    routeRef: agentPlatformPlugin.routes.search,
    position: 'top',
    mobileOnly: true,
  },
  {
    id: 'customize',
    title: 'Customize',
    icon: <TuneIcon fontSize="small" />,
    routeRef: customizeRouteRef,
    position: 'top',
  },
  {
    id: 'usage',
    title: 'Usage',
    icon: <BarChartIcon fontSize="small" />,
    routeRef: agentPlatformPlugin.routes.usage,
    position: 'top',
    // The least-used destination on a phone (T22 D1).
    phone: 'profileMenu',
  },
  {
    // The clusters and environments the portal reads. Its route exists
    // only where the deployment turned the section on
    // (`gs.features.platformSection.enabled`); elsewhere the item is left
    // out, as every item whose route is not bound.
    id: 'platform',
    title: 'Platform',
    icon: <StorageIcon fontSize="small" />,
    routeRef: platformRouteRef,
    position: 'top',
    // The phone's bar holds five items (T22 D1).
    phone: 'profileMenu',
  },
  {
    // The apps the portal reads. Its route exists only where the deployment
    // turned the section on (`gs.features.softwareSection.enabled`);
    // elsewhere the item is left out, as every item whose route is not
    // bound.
    id: 'software',
    title: 'Software',
    icon: <CodeIcon fontSize="small" />,
    routeRef: softwareRouteRef,
    position: 'top',
    // The phone's bar holds five items (T22 D1).
    phone: 'profileMenu',
  },
  {
    // The Agent Platform organizations the person belongs to, and each
    // one's members, models and egress.
    id: 'organizations',
    title: 'Organizations',
    icon: <GroupIcon fontSize="small" />,
    routeRef: agentPlatformPlugin.routes.organizations,
    position: 'profileMenu',
  },
  {
    // The way back into the classic portal, whose own routes render classic
    // chrome; a new tab so the shell stays where it is. Absent on an
    // agent-only deployment.
    id: 'platform-portal',
    title: 'Platform Portal',
    icon: <LaunchIcon fontSize="small" />,
    path: '/clusters',
    position: 'bottom',
    newTab: true,
    crossLinkTo: 'platformPortal',
    phone: 'profileMenu',
  },
  {
    id: 'profile',
    title: 'Profile and settings',
    barTitle: 'Profile',
    icon: <SettingsIcon fontSize="small" />,
    menu: 'profile',
    position: 'bottom',
  },
];

/**
 * Which item the desktop rail's Search trigger (the command palette, not a
 * nav item) follows: right after New session. A phone's Search is the
 * `search` item, after Sessions — New session · Sessions · Search ·
 * Customize · Profile.
 */
export const SEARCH_FOLLOWS = { rail: 'new-session' } as const;
