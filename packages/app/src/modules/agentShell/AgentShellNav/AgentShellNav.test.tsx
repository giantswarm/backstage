import type { ReactNode } from 'react';
import {
  SidebarPinStateProvider,
  sidebarConfig,
} from '@backstage/core-components';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { identityApiRef } from '@backstage/frontend-plugin-api';
import { externalUrlConsentApiRef } from '@giantswarm/backstage-plugin-ui-react';
import {
  mockPhoneLayout,
  mockViewport,
  type MockedLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';
import { agentPlatformPlugin } from '@giantswarm/backstage-plugin-agent-platform';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import musterPlugin from '@giantswarm/backstage-plugin-muster';
import {
  RAIL_COLLAPSED_WIDTH,
  RAIL_DEFAULT_WIDTH,
  RAIL_WIDTH_STORAGE_KEY,
  RailWidthProvider,
} from '../RailWidthProvider';
import { customizeRouteRef, homeRouteRef } from '../routes';
import { fakeInbox } from '../NotificationInbox/testing/fakeInbox';
import { AgentShellNav } from './AgentShellNav';

const mockOpenPalette = jest.fn();
const mockOrganizationsAvailable = jest.fn();

jest.mock('@giantswarm/backstage-plugin-agent-platform', () => {
  const { createRouteRef, createSubRouteRef } = jest.requireActual(
    '@backstage/frontend-plugin-api',
  );
  const { fakeInboxPluginExports } = jest.requireActual(
    '../NotificationInbox/testing/fakeInbox',
  );
  const sessions = createRouteRef();
  return {
    ...fakeInboxPluginExports(),
    useOrganizationsAvailable: () => mockOrganizationsAvailable(),
    AGENT_SHELL_FLAG: 'agent-platform-shell',
    CommandPalette: ({
      renderTrigger,
    }: {
      renderTrigger: (open: () => void) => ReactNode;
    }) => <>{renderTrigger(mockOpenPalette)}</>,
    agentPlatformPlugin: {
      routes: {
        sessions,
        sessionDetail: createSubRouteRef({
          path: '/:installation/:sessionId',
          parent: sessions,
        }),
        search: createRouteRef(),
        usage: createRouteRef(),
        agents: createRouteRef(),
        skills: createRouteRef(),
        models: createRouteRef(),
        profile: createRouteRef(),
        organizations: createRouteRef(),
      },
    },
    RecentSessions: ({ shellRail }: { shellRail?: boolean }) => (
      <div data-testid="recent-sessions" data-shell-rail={String(shellRail)} />
    ),
  };
});

jest.mock('@giantswarm/backstage-plugin-muster', () => {
  const { createRouteRef } = jest.requireActual(
    '@backstage/frontend-plugin-api',
  );
  return {
    __esModule: true,
    default: {
      routes: { mcpServers: createRouteRef(), workflows: createRouteRef() },
    },
  };
});

jest.mock('@giantswarm/backstage-plugin-gs', () => ({
  ClusterAccessConnector: () => <div data-testid="cluster-access-connector" />,
}));

const signOut = jest.fn().mockResolvedValue(undefined);

/** The deployment's `app.portals`; both portals unless a test says otherwise. */
type PortalsConfig = { platformPortal?: boolean; agentPlatform?: boolean };

async function renderNav({
  bound = true,
  isPinned = true,
  isMobile = false,
  path = '/',
  profile = { displayName: 'Jane Doe', email: 'jane@example.com' },
  portals = { platformPortal: true, agentPlatform: true },
  organizationsEnabled = false,
}: {
  profile?: { displayName?: string; email?: string };
  bound?: boolean;
  isPinned?: boolean;
  isMobile?: boolean;
  path?: string;
  portals?: PortalsConfig;
  organizationsEnabled?: boolean;
} = {}) {
  await renderInTestApp(
    <RailWidthProvider>
      <SidebarPinStateProvider
        value={{ isPinned, toggleSidebarPinState: () => {}, isMobile }}
      >
        <AgentShellNav />
      </SidebarPinStateProvider>
    </RailWidthProvider>,
    {
      initialRouteEntries: [path],
      config: {
        app: { baseUrl: 'http://localhost:3000', portals },
        backend: { baseUrl: 'http://localhost:7007' },
      },
      apis: [
        [
          identityApiRef,
          mockApis.identity.mock({
            getProfileInfo: async () => profile,
            signOut,
          }),
        ],
        [externalUrlConsentApiRef, { open: jest.fn() }],
      ],
      mountedRoutes: {
        // The shell's home, the app's own page: always there.
        '/': homeRouteRef,
        ...(bound && {
          '/sessions': agentPlatformPlugin.routes.sessions,
          '/find': agentPlatformPlugin.routes.search,
          '/customize': customizeRouteRef,
          '/usage': agentPlatformPlugin.routes.usage,
          '/customize/agents': agentPlatformPlugin.routes.agents,
          '/customize/skills': agentPlatformPlugin.routes.skills,
          '/customize/models': agentPlatformPlugin.routes.models,
          '/customize/connectors': musterPlugin.routes.mcpServers,
          '/customize/workflows': musterPlugin.routes.workflows,
          '/profile': agentPlatformPlugin.routes.profile,
          ...(organizationsEnabled && {
            '/organizations': agentPlatformPlugin.routes.organizations,
          }),
        }),
      },
    },
  );
}

function railLinks() {
  const nav = screen.getByRole('navigation', { name: 'Main' });
  return within(nav)
    .getAllByRole('link')
    .filter(link => link.textContent !== 'Skip to content')
    .map(link => [link.textContent, link.getAttribute('href')]);
}

beforeEach(() => {
  fakeInbox.reset();
  window.localStorage.clear();
  signOut.mockClear();
  mockOpenPalette.mockClear();
  mockOrganizationsAvailable.mockReturnValue(false);
});

describe('AgentShellNav', () => {
  describe.each([
    { isPinned: true, isMobile: false },
    { isPinned: false, isMobile: false },
    { isPinned: false, isMobile: true },
  ])('Organizations in the profile menu, %j', layout => {
    it.each([
      [false, false],
      [false, true],
      [true, false],
      [true, true],
    ])(
      'requires enabled=%s and supported=%s',
      async (organizationsEnabled, supported) => {
        mockOrganizationsAvailable.mockReturnValue(supported);
        await renderNav({ ...layout, organizationsEnabled });

        expect(
          screen.queryByRole('link', { name: 'Organizations' }),
        ).not.toBeInTheDocument();
        await userEvent.click(
          screen.getByRole('button', { name: 'Profile and settings' }),
        );

        const organization = within(
          await screen.findByRole('menu'),
        ).queryByRole('menuitem', { name: 'Organizations' });
        expect(organization?.getAttribute('href') ?? null).toBe(
          organizationsEnabled && supported ? '/organizations' : null,
        );
      },
    );
  });

  it('renders the rail items, the search item and the recent sessions', async () => {
    await renderNav();

    expect(railLinks()).toEqual([
      ['Agent Platform', '/'],
      ['New session', '/'],
      ['Customize', '/customize'],
      ['Usage', '/usage'],
      ['Platform Portal', '/clusters'],
    ]);
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    expect(screen.getByTestId('recent-sessions')).toHaveAttribute(
      'data-shell-rail',
      'true',
    );
  });

  it('opens the command palette from the rail Search item', async () => {
    await renderNav();

    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(mockOpenPalette).toHaveBeenCalledTimes(1);
  });

  it('links Search in the mobile bar to the search page, not the palette', async () => {
    await renderNav({ isMobile: true });

    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Search' })).toHaveAttribute(
      'href',
      '/find',
    );
    expect(
      within(nav).queryByRole('button', { name: 'Search' }),
    ).not.toBeInTheDocument();
  });

  it('leaves Platform and Developers out of the rail', async () => {
    await renderNav();

    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByText('Platform')).not.toBeInTheDocument();
    expect(within(nav).queryByText('Developers')).not.toBeInTheDocument();
  });

  it('keeps a Sessions item in the mobile bar, which lists no recent sessions', async () => {
    await renderNav({ isMobile: true });

    expect(railLinks()).toEqual([
      ['New session', '/'],
      ['Sessions', '/sessions'],
      ['Search', '/find'],
      ['Customize', '/customize'],
    ]);
    expect(screen.queryByTestId('recent-sessions')).not.toBeInTheDocument();
  });

  it('puts the search right after New session, the recent sessions after the items', async () => {
    await renderNav();

    const nav = screen.getByRole('navigation', { name: 'Main' });
    const order = [
      within(nav).getByRole('link', { name: 'New session' }),
      within(nav).getByRole('button', { name: 'Search' }),
      within(nav).getByRole('link', { name: 'Customize' }),
      within(nav).getByRole('link', { name: 'Usage' }),
      within(nav).getByTestId('recent-sessions'),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  describe('on a phone held sideways', () => {
    let layout: MockedLayout;
    beforeEach(() => {
      layout = mockViewport({ width: 812, height: 375, touch: true });
    });
    afterEach(() => layout.restore());

    it('is a slim rail: the logo, then the bar’s items, the profile at its foot', async () => {
      // PhonePinState holds the rail collapsed there.
      await renderNav({ isPinned: false });

      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(nav).toHaveStyle({ width: `${RAIL_COLLAPSED_WIDTH}px` });
      expect(
        within(nav).getByRole('link', { name: 'Agent Platform' }),
      ).toHaveAttribute('href', '/');
      expect(railLinks().slice(1)).toEqual([
        ['', '/'],
        ['', '/sessions'],
        ['', '/find'],
        ['', '/customize'],
      ]);
      for (const name of ['New session', 'Sessions', 'Search', 'Customize']) {
        expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
      }
      expect(
        within(nav).getByRole('button', { name: 'Profile and settings' }),
      ).toBeInTheDocument();
      // Collapsed for good: no way to expand it to a third of the width.
      expect(
        within(nav).queryByRole('button', { name: 'Expand sidebar' }),
      ).not.toBeInTheDocument();
      expect(within(nav).queryByRole('link', { name: 'Usage' })).toBeNull();
      expect(screen.queryByTestId('recent-sessions')).not.toBeInTheDocument();
    });
  });

  // T22 D1: five labelled items, with Usage and the Platform Portal moved into
  // the Profile menu.
  describe('the phone bottom bar', () => {
    let layout: MockedLayout;

    beforeEach(() => {
      layout = mockPhoneLayout();
    });

    afterEach(() => {
      layout.restore();
    });

    function barItems() {
      const nav = screen.getByRole('navigation', { name: 'Main' });
      return within(nav).getAllByRole('listitem');
    }

    it('holds New session, Sessions, Search, Customize and Profile, in that order, each labelled', async () => {
      await renderNav({ isMobile: true });

      // The visible label under each icon: a phone shows no `title`.
      const labels = [
        'New session',
        'Sessions',
        'Search',
        'Customize',
        'Profile',
      ];
      const items = barItems();
      expect(items).toHaveLength(labels.length);
      items.forEach((item, index) => {
        expect(within(item).getByText(labels[index])).toBeInTheDocument();
      });
      const nav = screen.getByRole('navigation', { name: 'Main' });
      for (const name of ['New session', 'Sessions', 'Search', 'Customize']) {
        const link = within(nav).getByRole('link', { name });
        expect(link).not.toHaveAttribute('title');
        expect(link).not.toHaveAttribute('aria-label');
      }
      expect(
        within(nav).getByRole('button', { name: 'Profile and settings' }),
      ).toHaveTextContent('Profile');
    });

    it('promises no keyboard shortcut on Search', async () => {
      await renderNav({ isMobile: true });

      const nav = screen.getByRole('navigation', { name: 'Main' });
      const search = within(nav).getByRole('link', { name: 'Search' });
      expect(search).not.toHaveAttribute('title');
      expect(search).not.toHaveAttribute('aria-keyshortcuts');
      expect(nav).not.toHaveTextContent(/⌘K|Ctrl\+K/);
    });

    it('leaves Usage and the Platform Portal out of the bar', async () => {
      await renderNav({ isMobile: true });

      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(within(nav).queryByRole('link', { name: 'Usage' })).toBeNull();
      expect(
        within(nav).queryByRole('link', { name: 'Platform Portal' }),
      ).toBeNull();
    });

    it('moves Usage and the Platform Portal into the Profile menu', async () => {
      await renderNav({ isMobile: true });

      await userEvent.click(
        screen.getByRole('button', { name: 'Profile and settings' }),
      );
      const menu = await screen.findByRole('menu');
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map(menuItem => menuItem.textContent),
      ).toEqual([
        // The Notification inbox's entry leads (nothing unread here).
        'Notifications',
        'Profile and settings',
        'Usage',
        'Platform Portal',
        'Help and feedback',
        'Sign out',
      ]);
      // Usage stays in the shell; the cross-link leaves it in a new tab.
      const usage = within(menu).getByRole('menuitem', { name: 'Usage' });
      expect(usage).toHaveAttribute('href', '/usage');
      expect(usage).not.toHaveAttribute('target');
      const portal = within(menu).getByRole('menuitem', {
        name: 'Platform Portal',
      });
      expect(portal).toHaveAttribute('href', '/clusters');
      expect(portal).toHaveAttribute('target', '_blank');
    });

    it('leaves the Platform Portal out of the Profile menu on an agent-only deployment', async () => {
      await renderNav({
        isMobile: true,
        portals: { platformPortal: false, agentPlatform: true },
      });

      await userEvent.click(
        screen.getByRole('button', { name: 'Profile and settings' }),
      );
      const menu = await screen.findByRole('menu');
      expect(
        within(menu).queryByRole('menuitem', { name: 'Platform Portal' }),
      ).toBeNull();
      expect(
        within(menu).getByRole('menuitem', { name: 'Usage' }),
      ).toBeInTheDocument();
    });

    it('leaves Usage out of the Profile menu while its route is not bound', async () => {
      await renderNav({ isMobile: true, bound: false });

      await userEvent.click(
        screen.getByRole('button', { name: 'Profile and settings' }),
      );
      const menu = await screen.findByRole('menu');
      expect(
        within(menu).queryByRole('menuitem', { name: 'Usage' }),
      ).toBeNull();
    });

    it.each(['/usage/cost', '/profile'])(
      'marks Profile current on %s, a page only its menu leads to',
      async path => {
        await renderNav({ isMobile: true, path });

        expect(
          screen.getByRole('button', { name: 'Profile and settings' }),
        ).toHaveAttribute('data-current', 'true');
      },
    );

    it('marks the current item, and only it', async () => {
      await renderNav({ isMobile: true, path: '/customize/connectors' });

      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(
        within(nav).getByRole('link', { name: 'Customize' }),
      ).toHaveAttribute('aria-current', 'page');
      expect(
        within(nav).getByRole('link', { name: 'New session' }),
      ).not.toHaveAttribute('aria-current');
      expect(
        screen.getByRole('button', { name: 'Profile and settings' }),
      ).not.toHaveAttribute('data-current');
    });

    // agent-shell.css hides the bar by this class while the soft keyboard is
    // up (T22 C2).
    it('carries the stable class the stylesheet hides it by', async () => {
      await renderNav({ isMobile: true });

      expect(screen.getByRole('navigation', { name: 'Main' })).toHaveClass(
        'agent-shell-mobile-bar',
      );
    });

    it('is not the desktop rail', async () => {
      await renderNav();

      expect(screen.getByRole('navigation', { name: 'Main' })).not.toHaveClass(
        'agent-shell-mobile-bar',
      );
    });
  });

  it('mounts the cluster-access connector that the installation inventory waits on', async () => {
    await renderNav();
    expect(screen.getByTestId('cluster-access-connector')).toBeInTheDocument();
  });

  describe('the notification bell', () => {
    // Two sessions wait for the person, neither seen yet.
    beforeEach(() => {
      fakeInbox.setSessions([
        { sessionId: 's1', title: 'Debug ingress', state: 'input-required' },
        { sessionId: 's2', title: 'Deploy check', state: 'auth-required' },
      ]);
    });

    it('sits on the Profile row of the pinned rail, right of the Profile trigger, with the unread count', async () => {
      await renderNav();

      const nav = screen.getByRole('navigation', { name: 'Main' });
      const bell = within(nav).getByRole('button', {
        name: 'Notifications, 2 unread',
      });
      const profile = within(nav).getByRole('button', {
        name: 'Profile and settings',
      });
      const row = bell.closest('li')!;
      expect(row).toContainElement(profile);
      expect(
        profile.compareDocumentPosition(bell) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(row).toHaveTextContent('2');
    });

    it('stays in the collapsed rail, above the Profile avatar', async () => {
      await renderNav({ isPinned: false });

      const nav = screen.getByRole('navigation', { name: 'Main' });
      const bell = within(nav).getByRole('button', {
        name: 'Notifications, 2 unread',
      });
      const profile = within(nav).getByRole('button', {
        name: 'Profile and settings',
      });
      expect(
        bell.compareDocumentPosition(profile) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('says nothing is unread once everything is seen', async () => {
      fakeInbox.setSessions([]);
      await renderNav();

      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(
        within(nav).getByRole('button', { name: 'Notifications' }),
      ).toBeInTheDocument();
    });

    it('opens the overlay of notifications from the bell', async () => {
      await renderNav();

      await userEvent.click(
        screen.getByRole('button', { name: 'Notifications, 2 unread' }),
      );
      const overlay = await screen.findByRole('dialog', {
        name: 'Notifications',
      });
      expect(
        within(overlay).getByText('SRE Agent needs your input'),
      ).toBeInTheDocument();
      expect(
        within(overlay).getByText('SRE Agent needs your sign-in'),
      ).toBeInTheDocument();
    });

    describe('on a phone', () => {
      let layout: MockedLayout;

      beforeEach(() => {
        layout = mockPhoneLayout();
      });

      afterEach(() => {
        layout.restore();
      });

      it('keeps the bar at five items, with the count on Profile', async () => {
        await renderNav({ isMobile: true });

        const nav = screen.getByRole('navigation', { name: 'Main' });
        expect(within(nav).getAllByRole('listitem')).toHaveLength(5);
        expect(
          within(nav)
            .getAllByRole('button')
            .map(
              button => button.getAttribute('aria-label') ?? button.textContent,
            ),
        ).toEqual(['Profile and settings, 2 unread']);
      });

      it('opens the notifications as a sheet from the first entry of the Profile menu', async () => {
        await renderNav({ isMobile: true });

        await userEvent.click(
          screen.getByRole('button', {
            name: 'Profile and settings, 2 unread',
          }),
        );
        const items = await screen.findAllByRole('menuitem');
        expect(items[0]).toHaveTextContent('Notifications (2)');

        await userEvent.click(items[0]);
        const sheet = await screen.findByRole('dialog');
        expect(
          within(sheet).getByRole('heading', { name: 'Notifications' }),
        ).toBeInTheDocument();
        expect(
          within(sheet).getByText('SRE Agent needs your input'),
        ).toBeInTheDocument();
      });
    });
  });

  it('hides the items whose route is not bound', async () => {
    await renderNav({ bound: false });

    expect(railLinks()).toEqual([
      ['Agent Platform', '/'],
      ['New session', '/'],
      ['Platform Portal', '/clusters'],
    ]);
  });

  it('cross-links to the classic Platform Portal in a new tab', async () => {
    await renderNav();

    const portal = screen.getByRole('link', { name: 'Platform Portal' });
    expect(portal).toHaveAttribute('href', '/clusters');
    expect(portal).toHaveAttribute('target', '_blank');
    // The rail's in-shell items stay in the same tab.
    expect(
      screen.getByRole('link', { name: 'New session' }),
    ).not.toHaveAttribute('target');
  });

  it('leaves the Platform Portal cross-link out on an agent-only deployment', async () => {
    await renderNav({
      portals: { platformPortal: false, agentPlatform: true },
    });

    expect(railLinks()).toEqual([
      ['Agent Platform', '/'],
      ['New session', '/'],
      ['Customize', '/customize'],
      ['Usage', '/usage'],
    ]);
    expect(
      screen.queryByRole('link', { name: 'Platform Portal' }),
    ).not.toBeInTheDocument();
  });

  it('leaves the Platform Portal cross-link out of the mobile bar on an agent-only deployment', async () => {
    await renderNav({
      isMobile: true,
      portals: { platformPortal: false, agentPlatform: true },
    });

    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(
      within(nav).queryByRole('link', { name: 'Platform Portal' }),
    ).not.toBeInTheDocument();
    expect(
      within(nav).getByRole('link', { name: 'New session' }),
    ).toHaveAttribute('href', '/');
  });

  it('keeps the Platform Portal cross-link when the deployment sets no portals', async () => {
    // A person who opted in by flag on a classic-only deployment still has
    // the classic portal to go back to.
    await renderNav({ portals: {} });

    expect(
      screen.getByRole('link', { name: 'Platform Portal' }),
    ).toHaveAttribute('target', '_blank');
  });

  it('links the logo to the home page', async () => {
    await renderNav();

    const logo = screen.getByRole('link', { name: 'Agent Platform' });
    expect(logo).toHaveAttribute('href', '/');
    expect(within(logo).getByText('Agent Platform')).toBeInTheDocument();
  });

  it('keeps only the logo mark when unpinned', async () => {
    await renderNav({ isPinned: false });

    const logo = screen.getByRole('link', { name: 'Agent Platform' });
    expect(logo).toHaveAttribute('href', '/');
    expect(logo).toHaveTextContent('');
  });

  it('scales the logo down to fit the collapsed rail rather than cutting it off', async () => {
    await renderNav({ isPinned: false });

    const logo = screen.getByRole('link', { name: 'Agent Platform' });
    expect(window.getComputedStyle(logo).maxWidth).toBe('100%');
    // The ant here; a branding logo icon is an <img> under the same rule.
    const mark = await waitFor(() => {
      const element = logo.querySelector('svg, img');
      expect(element).not.toBeNull();
      return element!;
    });
    const style = window.getComputedStyle(mark);
    expect(style.maxWidth).toBe('100%');
    expect(style.objectFit).toBe('contain');
  });

  it('highlights the item of the current location', async () => {
    await renderNav({ path: '/usage/cost' });

    expect(screen.getByRole('link', { name: 'Usage' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      screen.getByRole('link', { name: 'New session' }),
    ).not.toHaveAttribute('aria-current');
  });

  it.each([
    '/customize/agents/gazelle/kagent/sre',
    '/customize/skills/giantswarm/agent-skills/triage',
    '/customize/models/hosting',
    '/customize/connectors/gazelle/kubernetes',
    '/customize/workflows/gazelle/deploy',
    '/customize/connectors',
  ])('makes Customize the current item on %s', async path => {
    await renderNav({ path });

    expect(screen.getByRole('link', { name: 'Customize' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('opens with a skip link to the content', async () => {
    const user = userEvent.setup();
    await renderNav();

    await user.tab();

    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute('href', '#content');
  });

  // Live round L1: inside the bottom-anchored mobile bar the hidden skip link
  // floated over the content and took the clicks meant for the wizard's
  // Cancel.
  it('keeps the skip link out of the mobile bar and out of the way of clicks until focused', async () => {
    const user = userEvent.setup();
    await renderNav({ isMobile: true });

    const nav = screen.getByRole('navigation', { name: 'Main' });
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(nav).not.toContainElement(skip);

    const hidden = window.getComputedStyle(skip);
    expect(hidden.position).toBe('fixed');
    expect(hidden.pointerEvents).toBe('none');
    expect(hidden.width).toBe('1px');
    expect(hidden.overflow).toBe('hidden');

    await user.tab();

    expect(skip).toHaveFocus();
    const focused = window.getComputedStyle(skip);
    expect(focused.pointerEvents).toBe('auto');
    expect(focused.width).toBe('auto');
  });

  it('collapses to icons without search or recent sessions when unpinned', async () => {
    await renderNav({ isPinned: false });

    expect(screen.getByRole('link', { name: 'Customize' })).toBeInTheDocument();
    expect(screen.queryByText('Customize')).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByTestId('recent-sessions')).not.toBeInTheDocument();
  });

  it('collapses narrower than the classic sidebar, every icon on one axis', async () => {
    await renderNav({ isPinned: false });

    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav).toHaveStyle({ width: `${RAIL_COLLAPSED_WIDTH}px` });
    expect(RAIL_COLLAPSED_WIDTH).toBeLessThan(sidebarConfig.drawerWidthClosed);

    // Menu items, Search and the profile trigger, which is narrower than the
    // rest: each centred in its row, as the logo and expand button are.
    const rows = nav.querySelectorAll('ul > li');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of Array.from(rows)) {
      const style = window.getComputedStyle(row);
      expect(style.display).toBe('flex');
      expect(style.justifyContent).toBe('center');
    }
    expect(
      within(nav).getByRole('button', { name: 'Profile and settings' }),
    ).toBeInTheDocument();
    expect(
      within(nav).getByRole('button', { name: 'Search' }),
    ).toBeInTheDocument();
  });

  it('keeps the expanded rail items left-aligned', async () => {
    await renderNav();

    const nav = screen.getByRole('navigation', { name: 'Main' });
    const row = screen.getByRole('link', { name: 'Customize' }).parentElement!;
    expect(nav).toContainElement(row);
    expect(window.getComputedStyle(row).justifyContent).not.toBe('center');
  });

  describe('resizing the rail', () => {
    // jsdom's window is 1024px wide, so the rail goes up to 40% of it.
    const maxWidth = Math.floor(1024 * 0.4);

    function rail() {
      return screen.getByRole('navigation', { name: 'Main' });
    }
    function handle() {
      return screen.getByRole('separator', { name: 'Resize sidebar' });
    }

    it('has a handle on the expanded rail that names what it resizes', async () => {
      await renderNav();

      expect(handle()).toHaveAttribute('aria-orientation', 'vertical');
      expect(handle()).toHaveAttribute('aria-controls', rail().id);
      expect(handle()).toHaveAttribute(
        'aria-valuenow',
        String(RAIL_DEFAULT_WIDTH),
      );
      expect(handle()).toHaveAttribute(
        'aria-valuemin',
        String(RAIL_DEFAULT_WIDTH),
      );
      expect(handle()).toHaveAttribute('aria-valuemax', String(maxWidth));
      expect(rail()).toHaveStyle({ width: `${RAIL_DEFAULT_WIDTH}px` });
    });

    it('resizes from the keyboard, within its bounds, and remembers the width', async () => {
      await renderNav();

      // A tab stop of its own, after the rail's items.
      expect(handle()).toHaveAttribute('tabindex', '0');
      handle().focus();
      await userEvent.keyboard('{ArrowRight}{ArrowRight}');
      expect(rail()).toHaveStyle({ width: `${RAIL_DEFAULT_WIDTH + 32}px` });
      expect(handle()).toHaveAttribute(
        'aria-valuenow',
        String(RAIL_DEFAULT_WIDTH + 32),
      );
      expect(window.localStorage.getItem(RAIL_WIDTH_STORAGE_KEY)).toBe(
        String(RAIL_DEFAULT_WIDTH + 32),
      );

      await userEvent.keyboard('{Shift>}{ArrowLeft}{/Shift}');
      expect(rail()).toHaveStyle({ width: `${RAIL_DEFAULT_WIDTH}px` });

      await userEvent.keyboard('{End}');
      expect(rail()).toHaveStyle({ width: `${maxWidth}px` });
      await userEvent.keyboard('{ArrowRight}');
      expect(rail()).toHaveStyle({ width: `${maxWidth}px` });

      await userEvent.keyboard('{Home}');
      expect(rail()).toHaveStyle({ width: `${RAIL_DEFAULT_WIDTH}px` });
      // The default is not stored: a later default change reaches everyone.
      expect(window.localStorage.getItem(RAIL_WIDTH_STORAGE_KEY)).toBeNull();
    });

    it('follows a drag of its edge and returns to the default on a double click', async () => {
      await renderNav();
      const setItem = jest.spyOn(Storage.prototype, 'setItem');

      fireEvent.pointerDown(handle(), { button: 0, clientX: 224 });
      fireEvent.pointerMove(handle(), { clientX: 300 });
      await waitFor(() => expect(rail()).toHaveStyle({ width: '300px' }));
      fireEvent.pointerMove(handle(), { clientX: 2000 });
      await waitFor(() =>
        expect(rail()).toHaveStyle({ width: `${maxWidth}px` }),
      );
      fireEvent.pointerMove(handle(), { clientX: 280 });
      // Remembered on release, not on every frame of the drag.
      expect(setItem).not.toHaveBeenCalledWith(
        RAIL_WIDTH_STORAGE_KEY,
        expect.anything(),
      );
      fireEvent.pointerUp(handle(), { clientX: 280 });
      expect(rail()).toHaveStyle({ width: '280px' });
      expect(setItem.mock.calls).toEqual([[RAIL_WIDTH_STORAGE_KEY, '280']]);
      setItem.mockRestore();
      // Released: moving the pointer no longer resizes.
      fireEvent.pointerMove(handle(), { clientX: 350 });
      await new Promise(resolve => requestAnimationFrame(resolve));
      expect(rail()).toHaveStyle({ width: '280px' });

      fireEvent.doubleClick(handle());
      expect(rail()).toHaveStyle({ width: `${RAIL_DEFAULT_WIDTH}px` });
    });

    it('opens at the remembered width', async () => {
      window.localStorage.setItem(RAIL_WIDTH_STORAGE_KEY, '320');
      await renderNav();
      expect(rail()).toHaveStyle({ width: '320px' });
    });

    it('shows a remembered width too wide for the window as the widest it allows', async () => {
      window.localStorage.setItem(RAIL_WIDTH_STORAGE_KEY, '470');
      await renderNav();
      expect(rail()).toHaveStyle({ width: `${maxWidth}px` });
      // The choice itself is kept for a wider window.
      expect(window.localStorage.getItem(RAIL_WIDTH_STORAGE_KEY)).toBe('470');
    });

    it('keeps a remembered width too wide for the window through a press, a release and End', async () => {
      window.localStorage.setItem(RAIL_WIDTH_STORAGE_KEY, '470');
      await renderNav();

      fireEvent.pointerDown(handle(), { button: 0, clientX: maxWidth });
      fireEvent.pointerMove(handle(), { clientX: maxWidth + 0.4 });
      fireEvent.pointerUp(handle(), { clientX: maxWidth + 0.4 });
      handle().focus();
      await userEvent.keyboard('{End}{ArrowRight}');
      expect(rail()).toHaveStyle({ width: `${maxWidth}px` });
      expect(window.localStorage.getItem(RAIL_WIDTH_STORAGE_KEY)).toBe('470');

      // A real change is remembered.
      await userEvent.keyboard('{ArrowLeft}');
      expect(window.localStorage.getItem(RAIL_WIDTH_STORAGE_KEY)).toBe(
        String(maxWidth - 16),
      );
    });

    it('has no handle on the collapsed rail, which keeps its own width', async () => {
      window.localStorage.setItem(RAIL_WIDTH_STORAGE_KEY, '320');
      await renderNav({ isPinned: false });

      expect(screen.queryByRole('separator')).not.toBeInTheDocument();
      expect(rail()).not.toHaveStyle({ width: '320px' });
    });

    it('has no handle in the mobile bar', async () => {
      await renderNav({ isMobile: true });
      expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    });
  });

  it('heads the profile menu with the email alone when there is no name', async () => {
    await renderNav({
      profile: { displayName: '', email: 'jane@example.com' },
    });

    await userEvent.click(
      screen.getByRole('button', { name: 'Profile and settings' }),
    );

    const menu = await screen.findByRole('menu');
    const group = within(menu).getByRole('group', {
      name: 'jane@example.com',
    });
    expect(group.querySelector('header')?.children).toHaveLength(1);
  });

  it('opens the profile menu with the user name and email, settings link and sign out', async () => {
    await renderNav();

    const trigger = screen.getByRole('button', {
      name: 'Profile and settings',
    });
    expect(await within(trigger).findByText('Jane Doe')).toBeInTheDocument();

    await userEvent.click(trigger);

    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Jane Doe')).toBeInTheDocument();
    expect(within(menu).getByText('jane@example.com')).toBeInTheDocument();
    expect(
      within(menu).getByRole('group', { name: 'Jane Doe jane@example.com' }),
    ).toBeInTheDocument();
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map(menuItem => menuItem.textContent),
    ).toEqual(['Profile and settings', 'Help and feedback', 'Sign out']);
    // The shell's own profile page, same tab — not the classic /settings.
    expect(
      within(menu).getByRole('menuitem', { name: 'Profile and settings' }),
    ).toHaveAttribute('href', '/profile');
    const help = within(menu).getByRole('menuitem', {
      name: 'Help and feedback',
    });
    // Another origin: opens a new tab, so the portal is not navigated away.
    expect(help).toHaveAttribute('href', 'https://docs.giantswarm.io');
    expect(help).toHaveAttribute('target', '_blank');

    await userEvent.click(
      within(menu).getByRole('menuitem', { name: 'Sign out' }),
    );
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
