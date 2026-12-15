import type { OAuthAuthenticator } from '@backstage/plugin-auth-node';
import { reuseUnexpiredSession } from './sessionReuse';

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 11, 15, 9, 0, 0);

function idToken(expMs: number): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none' })}.${encode({ exp: expMs / 1000 })}.sig`;
}

function setup({ tokenLifetimeMs = 30 * MINUTE } = {}) {
  let clock = T0;
  let issued = 0;
  const refresh = jest.fn(async (input: { refreshToken: string }) => {
    issued += 1;
    return {
      fullProfile: { sub: 'jane' },
      session: {
        accessToken: `access-${issued}`,
        tokenType: 'bearer',
        idToken: idToken(clock + tokenLifetimeMs),
        scope: 'openid',
        expiresInSeconds: tokenLifetimeMs / 1000,
        refreshToken: `${input.refreshToken}>${issued}`,
      },
    };
  });
  const logout = jest.fn(async () => undefined);
  const upstream = {
    defaultProfileTransform: jest.fn(),
    initialize: jest.fn(),
    start: jest.fn(),
    authenticate: jest.fn(),
    refresh,
    logout,
  } as unknown as OAuthAuthenticator<unknown, unknown>;
  const authenticator = reuseUnexpiredSession(upstream, { now: () => clock });
  const call = (
    refreshToken: string,
    scope = 'openid',
    scopeAlreadyGranted = true,
  ) =>
    authenticator.refresh(
      { refreshToken, scope, req: {} as any, scopeAlreadyGranted },
      {},
    );
  return {
    authenticator,
    call,
    refresh,
    logout,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

describe('reuseUnexpiredSession', () => {
  it('answers the next page load from the previous refresh', async () => {
    const { call, refresh, advance } = setup();
    const first = await call('rt0');
    expect(first.session.refreshToken).toBe('rt0>1');

    advance(5 * MINUTE);
    const second = await call('rt0>1');

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(second.session.accessToken).toBe('access-1');
    expect(second.session.refreshToken).toBe('rt0>1');
    expect(second.fullProfile).toEqual({ sub: 'jane' });
  });

  it('reports the time the reused tokens have left', async () => {
    const { call, advance } = setup();
    await call('rt0');

    advance(12 * MINUTE);
    const reused = await call('rt0>1');

    expect(reused.session.expiresInSeconds).toBe(18 * 60);
  });

  it('asks the issuer once the tokens have less than 10 minutes left', async () => {
    const { call, refresh, advance } = setup();
    await call('rt0');

    advance(20 * MINUTE + 1);
    const fresh = await call('rt0>1');

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(fresh.session.accessToken).toBe('access-2');
    expect(fresh.session.refreshToken).toBe('rt0>1>2');
  });

  it('never reuses for a refresh token it did not return', async () => {
    const { call, refresh } = setup();
    await call('rt0');

    await call('rt0');
    await call('someone-else');

    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('keeps answers apart per requested scope', async () => {
    const { call, refresh } = setup();
    await call('rt0', 'openid');

    await call('rt0>1', 'openid groups');

    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('leaves a refresh outside the granted scopes to the authenticator', async () => {
    const { call, refresh } = setup();
    await call('rt0');

    await call('rt0>1', 'openid', false);

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(refresh.mock.calls[1][0]).toMatchObject({
      scopeAlreadyGranted: false,
    });
  });

  it('does not keep tokens whose expiry it cannot read', async () => {
    const { call, refresh } = setup();
    refresh.mockResolvedValueOnce({
      fullProfile: {},
      session: {
        accessToken: 'opaque',
        tokenType: 'bearer',
        scope: 'openid',
        refreshToken: 'rt1',
      },
    } as any);
    await call('rt0');

    await call('rt1');

    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('shares one issuer call between concurrent refreshes', async () => {
    const { call, refresh } = setup();

    const [a, b] = await Promise.all([call('rt0'), call('rt0')]);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });

  it('forgets the session on logout', async () => {
    const { authenticator, call, refresh, logout } = setup();
    await call('rt0');

    await authenticator.logout!({ refreshToken: 'rt0>1', req: {} as any }, {});
    await call('rt0>1');

    expect(logout).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('passes a failed refresh through and keeps nothing', async () => {
    const { call, refresh } = setup();
    refresh.mockRejectedValueOnce(new Error('invalid_grant'));

    await expect(call('rt0')).rejects.toThrow('invalid_grant');
    await call('rt0');

    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
