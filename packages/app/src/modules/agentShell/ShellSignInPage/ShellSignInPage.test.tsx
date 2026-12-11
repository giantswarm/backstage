import { createApiRef } from '@backstage/core-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShellSignInPage } from './ShellSignInPage';
import {
  PROFILE_STORAGE_KEY,
  PROVIDER_STORAGE_KEY,
  type ShellSignInProvider,
} from './useProviderSignIn';

const mockReloadPage = jest.fn();
jest.mock('./reloadPage', () => ({ reloadPage: () => mockReloadPage() }));

const mockBrandingAssets: string[] = [];
jest.mock('../../branding/useBranding', () => ({
  useBranding: () => ({
    isLoading: false,
    hasAsset: (name: string) => mockBrandingAssets.includes(name),
    getAssetUrl: (name: string) => `/api/branding/${name}?v=1`,
  }),
}));

const identity = {
  type: 'user' as const,
  userEntityRef: 'user:default/jane',
  ownershipEntityRefs: ['user:default/jane'],
};

function mockAuthApi() {
  return {
    getBackstageIdentity: jest.fn(async () => ({
      id: 'jane',
      token: 'token',
      identity,
    })),
    getProfile: jest.fn(async () => ({ email: 'jane@example.com' })),
    getCredentials: jest.fn(),
    signIn: jest.fn(),
    signOut: jest.fn(async () => {}),
    sessionState$: jest.fn(),
  };
}

const mainRef = createApiRef<any>({ id: 'test.auth.main' });
const fallbackRef = createApiRef<any>({ id: 'test.auth.fallback' });

const providers = [
  {
    id: 'dex-auth-provider',
    title: 'GitHub',
    message: 'Giant Swarm SSO',
    apiRef: mainRef,
  },
  {
    id: 'dex-fallback-auth-provider',
    title: 'Microsoft',
    message: 'Entra ID account',
    apiRef: fallbackRef,
  },
];

function renderPage({
  path = '/',
  main = mockAuthApi(),
  fallback = mockAuthApi(),
  onSignInSuccess = jest.fn(),
  analytics = mockApis.analytics(),
  only,
  options = only === undefined ? providers : [providers[only]],
}: {
  path?: string;
  main?: ReturnType<typeof mockAuthApi>;
  fallback?: ReturnType<typeof mockAuthApi>;
  onSignInSuccess?: jest.Mock;
  analytics?: ReturnType<typeof mockApis.analytics>;
  only?: number;
  options?: ShellSignInProvider[];
} = {}) {
  const result = renderInTestApp(
    <ShellSignInPage onSignInSuccess={onSignInSuccess} providers={options} />,
    {
      initialRouteEntries: [path],
      config: {
        app: { title: 'Acme Portal', portals: { agentPlatform: true } },
      },
      apis: [analytics, [mainRef, main], [fallbackRef, fallback]],
    },
  );
  return { result, main, fallback, onSignInSuccess, analytics };
}

describe('ShellSignInPage', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockReloadPage.mockClear();
    delete document.documentElement.dataset.agentShell;
    mockBrandingAssets.length = 0;
  });

  it('makes the full Giant Swarm logo the title, without "Agent Platform"', async () => {
    renderPage();

    const heading = await screen.findByRole('heading', {
      level: 1,
      name: 'Giant Swarm',
    });
    const logo = within(heading).getByRole('img', { name: 'Giant Swarm' });
    expect(heading.firstElementChild).toBe(logo);
    // The lockup, not the ant alone: its wordmark is drawn in `currentColor`.
    expect(logo.querySelector('[fill="currentColor"]')).not.toBeNull();
    expect(heading).toHaveTextContent(/^$/);
    expect(screen.queryByText('Agent Platform')).not.toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Giant Swarm' }),
    ).toBeInTheDocument();
  });

  it('names the title and the card after the portal for a custom logo', async () => {
    mockBrandingAssets.push('home-logo.svg');
    renderPage();

    const heading = await screen.findByRole('heading', {
      level: 1,
      name: 'Acme Portal',
    });
    expect(within(heading).getByRole('img')).toHaveAttribute(
      'src',
      '/api/branding/home-logo.svg?v=1',
    );
    expect(
      screen.getByRole('region', { name: 'Acme Portal' }),
    ).toBeInTheDocument();
  });

  it('holds the logo’s row, so the buttons do not move when it arrives', async () => {
    renderPage();

    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading).toHaveStyle({ minHeight: '40px' });
  });

  it('shows one card with a button and message per sign-in option', async () => {
    renderPage();

    expect(
      await screen.findByRole('heading', { name: 'Giant Swarm' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign in with GitHub' }),
    ).toHaveAccessibleDescription('Giant Swarm SSO');
    expect(
      screen.getByRole('button', { name: 'Sign in with Microsoft' }),
    ).toHaveAccessibleDescription('Entra ID account');
  });

  it('shows a bare button for an option without a message', async () => {
    renderPage({
      options: [{ id: 'dex-auth-provider', title: 'Dex', apiRef: mainRef }],
    });

    const button = await screen.findByRole('button', {
      name: 'Sign in with Dex',
    });
    expect(button).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText(/Sign in using/)).not.toBeInTheDocument();
  });

  it('offers a single option alone', async () => {
    renderPage({ only: 0 });

    expect(
      await screen.findByRole('button', { name: 'Sign in with GitHub' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Microsoft/ }),
    ).not.toBeInTheDocument();
  });

  it('signs in through the chosen provider’s popup and remembers it', async () => {
    const { fallback, main, onSignInSuccess, analytics } = renderPage();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Sign in with Microsoft' }),
    );

    await waitFor(() => expect(onSignInSuccess).toHaveBeenCalledTimes(1));
    expect(fallback.getBackstageIdentity).toHaveBeenCalledWith({
      instantPopup: true,
    });
    expect(main.getBackstageIdentity).not.toHaveBeenCalled();
    expect(localStorage.getItem(PROVIDER_STORAGE_KEY)).toBe(
      'dex-fallback-auth-provider',
    );
    const signedIn = onSignInSuccess.mock.calls[0][0];
    await expect(signedIn.getBackstageIdentity()).resolves.toEqual(identity);
    expect(
      analytics.getEvents().filter(event => event.action === 'signIn'),
    ).toEqual([expect.objectContaining({ subject: 'success' })]);
  });

  it('forgets the remembered provider on sign-out', async () => {
    const { main, onSignInSuccess } = renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Sign in with GitHub' }),
    );
    await waitFor(() => expect(onSignInSuccess).toHaveBeenCalled());

    await onSignInSuccess.mock.calls[0][0].signOut();

    expect(main.signOut).toHaveBeenCalled();
    expect(localStorage.getItem(PROVIDER_STORAGE_KEY)).toBeNull();
  });

  it('picks up the remembered provider’s session silently', async () => {
    localStorage.setItem(PROVIDER_STORAGE_KEY, 'dex-fallback-auth-provider');
    const { fallback, main, onSignInSuccess } = renderPage();

    await waitFor(() => expect(onSignInSuccess).toHaveBeenCalledTimes(1));
    expect(fallback.getBackstageIdentity).toHaveBeenCalledWith({
      optional: true,
    });
    expect(main.getBackstageIdentity).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: /Sign in with/ }),
    ).not.toBeInTheDocument();
    await expect(
      onSignInSuccess.mock.calls[0][0].getBackstageIdentity(),
    ).resolves.toEqual(identity);
  });

  it('draws the portal before the remembered session is confirmed', async () => {
    localStorage.setItem(PROVIDER_STORAGE_KEY, 'dex-auth-provider');
    const main = mockAuthApi();
    let confirm: (value: unknown) => void = () => {};
    main.getBackstageIdentity.mockReturnValueOnce(
      new Promise(resolve => {
        confirm = resolve;
      }) as any,
    );
    const { onSignInSuccess } = renderPage({ main });

    await waitFor(() => expect(onSignInSuccess).toHaveBeenCalledTimes(1));
    const credentials = jest.fn();
    onSignInSuccess.mock.calls[0][0].getBackstageIdentity().then(credentials);
    await Promise.resolve();
    expect(credentials).not.toHaveBeenCalled();

    confirm({ id: 'jane', token: 'token', identity });
    await waitFor(() => expect(credentials).toHaveBeenCalledWith(identity));
  });

  it('greets with the remembered profile before the session is confirmed', async () => {
    localStorage.setItem(PROVIDER_STORAGE_KEY, 'dex-auth-provider');
    localStorage.setItem(
      PROFILE_STORAGE_KEY,
      JSON.stringify({ displayName: 'Jane Doe' }),
    );
    const main = mockAuthApi();
    main.getBackstageIdentity.mockReturnValueOnce(new Promise(() => {}) as any);
    const { onSignInSuccess } = renderPage({ main });

    await waitFor(() => expect(onSignInSuccess).toHaveBeenCalledTimes(1));
    await expect(
      onSignInSuccess.mock.calls[0][0].getProfileInfo(),
    ).resolves.toEqual({ displayName: 'Jane Doe' });
  });

  it('forgets the remembered profile on sign-out', async () => {
    const { onSignInSuccess } = renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Sign in with GitHub' }),
    );
    await waitFor(() => expect(onSignInSuccess).toHaveBeenCalled());
    expect(JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY)!)).toEqual({
      email: 'jane@example.com',
    });

    await onSignInSuccess.mock.calls[0][0].signOut();

    expect(localStorage.getItem(PROFILE_STORAGE_KEY)).toBeNull();
  });

  it('reloads into the sign-in page when the remembered session is gone', async () => {
    localStorage.setItem(PROVIDER_STORAGE_KEY, 'dex-auth-provider');
    const main = mockAuthApi();
    main.getBackstageIdentity.mockResolvedValueOnce(undefined as any);
    renderPage({ main });

    await waitFor(() => expect(mockReloadPage).toHaveBeenCalledTimes(1));
    expect(sessionStorage.length).toBe(1);
  });

  it('forgets the provider before reloading when the mark cannot be kept', async () => {
    localStorage.setItem(PROVIDER_STORAGE_KEY, 'dex-auth-provider');
    const main = mockAuthApi();
    main.getBackstageIdentity.mockResolvedValueOnce(undefined as any);
    const setItem = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function blockSessionStorage(this: Storage) {
        if (this === sessionStorage) {
          throw new Error('blocked');
        }
        return undefined;
      });
    try {
      renderPage({ main });
      await waitFor(() => expect(mockReloadPage).toHaveBeenCalledTimes(1));
    } finally {
      setItem.mockRestore();
    }
    expect(localStorage.getItem(PROVIDER_STORAGE_KEY)).toBeNull();
  });

  it('shows the options after the reload for a session that is gone', async () => {
    localStorage.setItem(PROVIDER_STORAGE_KEY, 'dex-auth-provider');
    sessionStorage.setItem('agent-shell:session-restore-failed', '1');
    const main = mockAuthApi();
    main.getBackstageIdentity.mockResolvedValueOnce(undefined as any);
    const { onSignInSuccess } = renderPage({ main });

    expect(
      await screen.findByRole('button', { name: 'Sign in with GitHub' }),
    ).toBeInTheDocument();
    expect(onSignInSuccess).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it('shows a failed sign-in on the page and forgets the provider', async () => {
    const main = mockAuthApi();
    main.getBackstageIdentity.mockRejectedValueOnce(
      Object.assign(new Error('Login failed, popup was closed'), {
        name: 'PopupClosedError',
      }),
    );
    const { onSignInSuccess } = renderPage({ main });

    await userEvent.click(
      await screen.findByRole('button', { name: 'Sign in with GitHub' }),
    );

    expect(
      await screen.findByText('Sign-in did not complete'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Login failed, popup was closed'),
    ).toBeInTheDocument();
    expect(onSignInSuccess).not.toHaveBeenCalled();
    expect(localStorage.getItem(PROVIDER_STORAGE_KEY)).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Sign in with GitHub' }),
    ).toBeEnabled();
  });

  it('explains a blocked popup', async () => {
    const main = mockAuthApi();
    main.getBackstageIdentity.mockRejectedValueOnce(
      Object.assign(new Error('Failed to open auth popup.'), {
        name: 'PopupRejectedError',
      }),
    );
    renderPage({ main });

    await userEvent.click(
      await screen.findByRole('button', { name: 'Sign in with GitHub' }),
    );

    expect(
      await screen.findByText('The sign-in window was blocked'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Sign-in did not complete'),
    ).not.toBeInTheDocument();
  });

  it('shows the error the auth backend redirected back with', async () => {
    renderPage({ path: '/?error=Access%20denied' });

    expect(await screen.findByText('Access denied')).toBeInTheDocument();
  });

  it('marks the document as the shell while it shows on a classic URL', async () => {
    const { result } = renderPage({ path: '/catalog' });
    await screen.findByRole('heading', { name: 'Giant Swarm' });

    expect(document.documentElement).toHaveAttribute('data-agent-shell', '');
    result.unmount();
    expect(document.documentElement).not.toHaveAttribute('data-agent-shell');
  });

  it('leaves the mark to the theme root on the agent area', async () => {
    // AgentShellThemeRoot owns the mark on `/` and keeps it after sign-in.
    document.documentElement.dataset.agentShell = '';
    const { result } = renderPage({ path: '/' });
    await screen.findByRole('heading', { name: 'Giant Swarm' });

    result.unmount();
    expect(document.documentElement).toHaveAttribute('data-agent-shell', '');
  });

  it('fills the dynamic viewport, so a phone does not scroll the card page (T22 P5)', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Giant Swarm' });

    const css = Array.from(document.querySelectorAll('style'))
      .map(style => style.textContent ?? '')
      .join('\n');
    // vh first, as the fallback a browser without dvh keeps.
    expect(css).toMatch(
      /\.[\w-]*page[\w-]* \{[^}]*min-height: 100vh;[^}]*min-height: 100dvh;/,
    );
  });
});
