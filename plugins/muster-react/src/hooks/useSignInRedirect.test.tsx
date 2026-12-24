import type { ReactNode } from 'react';
import { TestApiProvider } from '@backstage/test-utils';
import { externalUrlConsentApiRef } from '@giantswarm/backstage-plugin-ui-react';
import { act, renderHook } from '@testing-library/react';
import { LastSignInAttempt } from '../lib/signInRedirect';
import { useSignInRedirect } from './useSignInRedirect';

const SIGN_IN_URL = 'https://muster.example.com/oauth/proxy/start?state=abc';
const KEY = 'test.sign-in-attempt';

function render(
  options: Partial<Parameters<typeof useSignInRedirect>[0]> = {},
  answer = 'accept',
) {
  const open = jest.fn().mockResolvedValue(answer);
  const getConnection = jest.fn().mockResolvedValue({ connected: false });
  const onConnected = jest.fn();
  const { result } = renderHook(
    () =>
      useSignInRedirect({
        signInUrl: SIGN_IN_URL,
        getConnection,
        onConnected,
        storageKey: KEY,
        requester: 'Repository manager',
        message: 'Sign in to go on.',
        ...options,
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <TestApiProvider apis={[[externalUrlConsentApiRef, { open }]]}>
          {children}
        </TestApiProvider>
      ),
    },
  );
  return { result, open, getConnection, onConnected };
}

describe('useSignInRedirect', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('opens nothing until asked, then replaces this page with the sign-in that returns to it', async () => {
    const { result, open, getConnection } = render();
    expect(result.current).toMatchObject({
      status: 'idle',
      returnedWithoutGrant: false,
    });
    expect(open).not.toHaveBeenCalled();

    await act(() => result.current.signIn());

    expect(open).toHaveBeenCalledWith({
      url: expect.any(String),
      requester: 'Repository manager',
      message: 'Sign in to go on.',
      target: 'page',
    });
    const url = new URL(open.mock.calls[0][0].url);
    expect(url.searchParams.get('state')).toBe('abc');
    expect(url.searchParams.get('redirect')).toBe(window.location.href);
    expect(getConnection).not.toHaveBeenCalled();
    expect(result.current.status).toBe('leaving');
    expect(new LastSignInAttempt(KEY).isRecent()).toBe(true);
  });

  it.each(['decline', 'cancel'])(
    'stays on the page and records no attempt on %s',
    async answer => {
      const { result } = render({}, answer);
      await act(() => result.current.signIn());
      expect(result.current.status).toBe('idle');
      expect(new LastSignInAttempt(KEY).isRecent()).toBe(false);
    },
  );

  it('says so when the page comes back from a sign-in without a grant', () => {
    new LastSignInAttempt(KEY).record();
    expect(render().result.current.returnedWithoutGrant).toBe(true);
  });

  it('reads the sign-in page when the request carried none', async () => {
    const { result, open } = render({
      signInUrl: undefined,
      getConnection: async () => ({ connected: false, authUrl: SIGN_IN_URL }),
    });
    await act(() => result.current.signIn());
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('asks nothing when that read finds the person signed in', async () => {
    const { result, open, onConnected } = render({
      signInUrl: undefined,
      getConnection: async () => ({ connected: true }),
    });
    await act(() => result.current.signIn());
    expect(onConnected).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
  });

  it.each([
    ['offers none', async () => ({ connected: false })],
    [
      'cannot be reached',
      async () => {
        throw new Error('down');
      },
    ],
  ])('is unavailable when muster %s', async (_, getConnection) => {
    const { result, open } = render({ signInUrl: undefined, getConnection });
    await act(() => result.current.signIn());
    expect(result.current.status).toBe('unavailable');
    expect(open).not.toHaveBeenCalled();
  });
});
