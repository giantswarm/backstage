import { renderInTestApp } from '@backstage/frontend-test-utils';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShellScopeProvider } from '@giantswarm/backstage-plugin-ui-react';

import { TEST_ORGANIZATION_DIRECTORY } from '../../lib/__fixtures__/organizations';
import { organizationDirectory } from '../../lib/organizations';
import { organizationsRouteRef } from '../../routes';
import type { OrganizationDirectoryValue } from '../OrganizationDirectoryProvider';
import { OwnerValue } from './OwnerValue';

// The organizations agent-manager names for the person
// (`list_organizations`), and the platform's namespace its `get_info` names.
let mockDirectory: OrganizationDirectoryValue;
jest.mock('../OrganizationDirectoryProvider', () => ({
  ...jest.requireActual('../OrganizationDirectoryProvider'),
  useOrganizationDirectory: () => mockDirectory,
}));

beforeEach(() => {
  mockDirectory = TEST_ORGANIZATION_DIRECTORY;
});

describe('OwnerValue', () => {
  it('names an organization by its plain name, with no hint', async () => {
    await renderInTestApp(
      <OwnerValue namespace="org-acme" installation="gazelle" />,
      { mountedRoutes: { '/organizations': organizationsRouteRef } },
    );

    expect(screen.getByText('acme')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it("links an agent's organization to the organization's page", async () => {
    await renderInTestApp(
      <OwnerValue namespace="org-acme" installation="gazelle" />,
      { mountedRoutes: { '/organizations': organizationsRouteRef } },
    );

    expect(screen.getByRole('link', { name: 'acme' })).toHaveAttribute(
      'href',
      '/organizations/gazelle/acme',
    );
  });

  it('says Platform for the platform, with a hint the keyboard reaches', async () => {
    const user = userEvent.setup();
    render(<OwnerValue namespace="kagent" installation="gazelle" />, {
      wrapper: ShellScopeProvider,
    });

    expect(screen.getByText(/^Platform/)).toBeInTheDocument();
    expect(screen.queryByText(/None/)).toBeNull();
    const hint = screen.getByRole('button', { name: 'What Platform means' });
    await user.tab();
    expect(hint).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Available to all organizations',
    );

    // A press (Enter here) opens the same text as a dialog named by the
    // hint, which a screen reader reads; Escape gives the focus back.
    await user.keyboard('{Enter}');
    expect(
      await screen.findByRole('dialog', { name: 'What Platform means' }),
    ).toHaveTextContent('Available to all organizations');
    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('dialog', { name: 'What Platform means' }),
    ).toBeNull();
  });
  // Each installation names its platform namespace in `get_info`: `kagent`
  // before the change-over, `public-agents` after it.
  it.each([
    ['kagent', 'public-agents'],
    ['public-agents', 'kagent'],
  ])(
    'says Platform for %s where get_info names it, and names %s as a namespace',
    (platform, other) => {
      mockDirectory = {
        ...TEST_ORGANIZATION_DIRECTORY,
        platformNamespaceOf: installation =>
          installation === 'graveler' ? platform : undefined,
      };
      const { unmount } = render(
        <OwnerValue namespace={platform} installation="graveler" />,
      );
      expect(screen.getByText(/^Platform/)).toBeInTheDocument();
      unmount();

      render(<OwnerValue namespace={other} installation="graveler" />);
      expect(screen.getByText(`namespace ${other}`)).toBeInTheDocument();
      expect(screen.queryByText(/Platform/)).toBeNull();
    },
  );

  it('shows a placeholder, no owner, while get_info is read', () => {
    mockDirectory = {
      ...TEST_ORGANIZATION_DIRECTORY,
      platformNamespaceOf: () => undefined,
      isLoadingOf: () => true,
    };
    render(<OwnerValue namespace="kagent" installation="gazelle" />);

    expect(
      screen.getByRole('status', { name: 'Reading the owner' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Platform|kagent/)).toBeNull();
  });

  it('names an organization it already knows while get_info is read', async () => {
    mockDirectory = {
      ...TEST_ORGANIZATION_DIRECTORY,
      platformNamespaceOf: () => undefined,
      isLoadingOf: () => true,
    };
    await renderInTestApp(
      <OwnerValue namespace="org-acme" installation="gazelle" />,
      { mountedRoutes: { '/organizations': organizationsRouteRef } },
    );

    expect(screen.getByText('acme')).toBeInTheDocument();
  });

  it('names an organization by its display name, linking to its page', async () => {
    mockDirectory = {
      ...TEST_ORGANIZATION_DIRECTORY,
      directory: organizationDirectory([
        {
          namespace: 'agents-bramble-heather',
          organization: 'bramble-heather',
          displayName: 'Bramble Heather',
        },
      ]),
    };
    await renderInTestApp(
      <OwnerValue namespace="agents-bramble-heather" installation="gazelle" />,
      { mountedRoutes: { '/organizations': organizationsRouteRef } },
    );

    expect(
      screen.getByRole('link', { name: 'Bramble Heather' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('bramble-heather')).toBeNull();
  });

  it.each([
    ['links it for a person its listing names', true],
    ['names it without a link for anyone else', false],
  ])(
    "names a public agent's organization with the Public badge and what it means, and %s",
    async (_case, listed) => {
      mockDirectory = {
        ...TEST_ORGANIZATION_DIRECTORY,
        publicOwnerOf: (installation, namespace) =>
          installation === 'gazelle' && namespace === 'share-3fa'
            ? { organization: 'quince', displayName: 'Quince', member: false }
            : undefined,
        organizationsOf: () => ({
          organizations: listed
            ? [
                {
                  name: 'quince',
                  namespace: 'agents-quince',
                  permissions: { updateOrganization: true, listAgents: false },
                },
              ]
            : [],
        }),
      };
      await renderInTestApp(
        <ShellScopeProvider>
          <OwnerValue namespace="share-3fa" installation="gazelle" />
        </ShellScopeProvider>,
        { mountedRoutes: { '/organizations': organizationsRouteRef } },
      );

      expect(screen.getByText('Public')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Quince' }) !== null).toBe(
        listed,
      );
      expect(screen.getByText(/^Quince/)).toBeInTheDocument();
      await userEvent.click(
        screen.getByRole('button', { name: 'What Public means' }),
      );
      expect(
        await screen.findByRole('dialog', { name: 'What Public means' }),
      ).toHaveTextContent(
        "Public: Quince shares this agent with everyone on the environment. It may use Quince's credentials.",
      );
    },
  );

  it('names the namespace, never Platform, where get_info could not be read', () => {
    mockDirectory = {
      ...TEST_ORGANIZATION_DIRECTORY,
      platformNamespaceOf: () => undefined,
      isLoadingOf: () => false,
    };
    render(<OwnerValue namespace="kagent" installation="gazelle" />);

    expect(screen.getByText('namespace kagent')).toBeInTheDocument();
    expect(screen.queryByText(/Platform/)).toBeNull();
  });
});
