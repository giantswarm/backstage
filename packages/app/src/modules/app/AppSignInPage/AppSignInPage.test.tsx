import type { IdentityApi } from '@backstage/core-plugin-api';
import { FeatureFlagState } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { AGENT_SHELL_FLAG } from '@giantswarm/backstage-plugin-agent-platform-common';
import {
  gsAuthApiRef,
  type GSAuthProvidersApi,
  gsAuthProvidersApiRef,
  gsFallbackSignInAuthApiRef,
  type MainSessionEndReason,
} from '@giantswarm/backstage-plugin-gs-react';
import { fireEvent, screen } from '@testing-library/react';
import { AppSignInPage } from './AppSignInPage';

jest.mock('../../branding/useBranding', () => ({
  useBranding: () => ({
    isLoading: false,
    hasAsset: () => false,
    getAssetUrl: () => undefined,
  }),
}));

const mockGuestIdentity: IdentityApi = {
  getProfileInfo: jest.fn(),
  getBackstageIdentity: jest.fn(),
  getCredentials: jest.fn(),
  signOut: jest.fn(async () => {}),
};

jest.mock('@backstage/core-components', () => ({
  ...jest.requireActual('@backstage/core-components'),
  ProxiedSignInPage: ({
    provider,
    onSignInSuccess,
  }: {
    provider: string;
    onSignInSuccess: (identityApi: IdentityApi) => void;
  }) => (
    <button onClick={() => onSignInSuccess(mockGuestIdentity)}>
      proxied sign-in: {provider}
    </button>
  ),
}));

const authApi = {
  getBackstageIdentity: jest.fn(async () => undefined),
  getProfile: jest.fn(),
  getCredentials: jest.fn(),
  signIn: jest.fn(),
  signOut: jest.fn(),
  sessionState$: jest.fn(),
};

const gs = {
  authProvider: 'oidc-gazelle',
  signInProvider: { title: 'GitHub', message: 'Giant Swarm SSO' },
};

function renderSignIn(
  config: Record<string, unknown>,
  {
    optIn = false,
    sessionEnd,
  }: { optIn?: boolean; sessionEnd?: MainSessionEndReason } = {},
) {
  return renderInTestApp(<AppSignInPage onSignInSuccess={jest.fn()} />, {
    config: { app: { title: 'Giant Swarm Portal' }, ...config } as any,
    apis: [
      mockApis.featureFlags({
        initialStates: {
          [AGENT_SHELL_FLAG]: optIn
            ? FeatureFlagState.Active
            : FeatureFlagState.None,
        },
      }),
      [gsAuthApiRef, authApi],
      [gsFallbackSignInAuthApiRef, authApi],
      [
        gsAuthProvidersApiRef,
        {
          getMainSessionEnd: () => ({
            reason: () => sessionEnd,
            subscribe: () => () => {},
          }),
        } as unknown as GSAuthProvidersApi,
      ],
    ],
  });
}

describe('AppSignInPage', () => {
  afterEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.agentShell;
  });

  it('removes the persisted query caches when the person signs out', async () => {
    const onSignInSuccess = jest.fn();
    await renderInTestApp(<AppSignInPage onSignInSuccess={onSignInSuccess} />, {
      config: { app: { title: 'Giant Swarm Portal' } } as any,
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'proxied sign-in: guest' }),
    );
    localStorage.setItem('gs-react-query-cache:user:default/alice', '{}');
    localStorage.setItem(
      'agent-platform-react-query-cache:user:default/alice',
      '{}',
    );
    localStorage.setItem('@backstage/core:SignInPage:provider', 'guest');

    const identityApi: IdentityApi = onSignInSuccess.mock.calls[0][0];
    await identityApi.signOut();

    expect(
      localStorage.getItem('gs-react-query-cache:user:default/alice'),
    ).toBeNull();
    expect(
      localStorage.getItem(
        'agent-platform-react-query-cache:user:default/alice',
      ),
    ).toBeNull();
    expect(localStorage.getItem('@backstage/core:SignInPage:provider')).toBe(
      'guest',
    );
    expect(mockGuestIdentity.signOut).toHaveBeenCalledTimes(1);
  });

  it('signs out when the browser denies localStorage access', async () => {
    jest.mocked(mockGuestIdentity.signOut).mockClear();
    const onSignInSuccess = jest.fn();
    await renderInTestApp(<AppSignInPage onSignInSuccess={onSignInSuccess} />, {
      config: { app: { title: 'Giant Swarm Portal' } } as any,
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'proxied sign-in: guest' }),
    );
    const identityApi: IdentityApi = onSignInSuccess.mock.calls[0][0];
    const storage = jest
      .spyOn(window, 'localStorage', 'get')
      .mockImplementation(() => {
        throw new DOMException('Storage denied', 'SecurityError');
      });

    try {
      await identityApi.signOut();
      expect(mockGuestIdentity.signOut).toHaveBeenCalledTimes(1);
    } finally {
      storage.mockRestore();
    }
  });

  it('keeps the classic sign-in page on a classic-only deployment', async () => {
    renderSignIn({ gs });

    // Upstream SignInPage: the app title as page header, a card per provider.
    expect(
      await screen.findByRole('heading', { name: 'Giant Swarm Portal' }),
    ).toBeInTheDocument();
    expect(screen.getByText('GitHub')).toBeInTheDocument();
    expect(screen.getByText('Giant Swarm SSO')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Giant Swarm' }),
    ).not.toBeInTheDocument();
    expect(document.documentElement).not.toHaveAttribute('data-agent-shell');
  });

  it('stays classic for a person who opted into the shell on a classic deployment', async () => {
    renderSignIn({ gs }, { optIn: true });

    expect(
      await screen.findByRole('button', { name: 'Sign In' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Sign in with/ }),
    ).not.toBeInTheDocument();
  });

  it('shows the shell-style sign-in where the deployment serves the Agent Platform', async () => {
    renderSignIn({
      gs: {
        ...gs,
        signInFallbackProvider: {
          connectorId: 'giantswarm-ad',
          title: 'Microsoft',
          message: 'Entra ID account',
        },
      },
      app: { title: 'Giant Swarm Portal', portals: { agentPlatform: true } },
    });

    expect(
      await screen.findByRole('heading', { name: 'Giant Swarm' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign in with GitHub' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign in with Microsoft' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Giant Swarm Portal' }),
    ).not.toBeInTheDocument();
  });

  it('leaves the default message out of the shell-style sign-in', async () => {
    renderSignIn({
      gs: { authProvider: 'oidc-gazelle' },
      app: { title: 'Giant Swarm Portal', portals: { agentPlatform: true } },
    });
    expect(
      await screen.findByRole('button', { name: 'Sign in with Dex' }),
    ).not.toHaveAccessibleDescription();
    expect(screen.queryByText('Sign in using Dex')).not.toBeInTheDocument();
  });

  it('uses the shell style for an Agent-Platform-only deployment too', async () => {
    renderSignIn({
      gs,
      app: {
        title: 'Giant Swarm Portal',
        portals: { agentPlatform: true, platformPortal: false },
      },
    });

    expect(
      await screen.findByRole('button', { name: 'Sign in with GitHub' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['the classic', {}, 'Sign In'],
    [
      'the shell-style',
      { portals: { agentPlatform: true } },
      'Sign in with GitHub',
    ],
  ])(
    'says on %s sign-in page that a sign-in elsewhere ended the session',
    async (_page, app, button) => {
      renderSignIn(
        { gs, app: { title: 'Giant Swarm Portal', ...app } },
        { sessionEnd: 'signed-in-elsewhere' },
      );

      expect(
        await screen.findByRole('button', { name: button }),
      ).toBeInTheDocument();
      const notice = screen.getByRole('alert');
      expect(notice).toHaveTextContent('You signed in somewhere else');
      expect(notice).toHaveTextContent('Sign in again here to keep working.');
    },
  );

  it.each([
    ['the classic', {}, 'Sign In'],
    [
      'the shell-style',
      { portals: { agentPlatform: true } },
      'Sign in with GitHub',
    ],
  ])(
    'adds no notice to %s sign-in page without a reason',
    async (_page, app, button) => {
      renderSignIn({ gs, app: { title: 'Giant Swarm Portal', ...app } });

      expect(
        await screen.findByRole('button', { name: button }),
      ).toBeInTheDocument();
      expect(
        screen.queryByText('You signed in somewhere else'),
      ).not.toBeInTheDocument();
    },
  );

  it.each([
    ['classic-only', {}],
    ['Agent Platform', { portals: { agentPlatform: true } }],
  ])(
    'signs in as guest through the proxy without gs.authProvider (%s)',
    async (_mode, app) => {
      renderSignIn({ app: { title: 'Giant Swarm Portal', ...app } });

      expect(
        await screen.findByText('proxied sign-in: guest'),
      ).toBeInTheDocument();
    },
  );

  // Back from a redirect sign-in, the page finds the provider it started with
  // remembered. Without a session (the refresh failed), it must wait for a
  // click rather than start another sign-in, which would leave for Dex again.
  it.each([
    ['the classic', {}, 'Sign In'],
    [
      'the shell-style',
      { portals: { agentPlatform: true } },
      'Sign in with GitHub',
    ],
  ])(
    'starts no sign-in on load on %s page, back from a redirect without a session',
    async (_page, app, button) => {
      authApi.getBackstageIdentity.mockClear();
      localStorage.setItem(
        '@backstage/core:SignInPage:provider',
        'dex-auth-provider',
      );

      renderSignIn({ gs, app: { title: 'Giant Swarm Portal', ...app } });

      expect(
        await screen.findByRole('button', { name: button }),
      ).toBeInTheDocument();
      expect(authApi.getBackstageIdentity).toHaveBeenCalledWith({
        optional: true,
      });
      expect(authApi.getBackstageIdentity).not.toHaveBeenCalledWith(
        expect.objectContaining({ instantPopup: true }),
      );
    },
  );
});
