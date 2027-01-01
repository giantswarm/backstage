import {
  GithubGrantAuthConnector,
  type GithubGrantAuthConnectorOptions,
  GithubTokenError,
} from './GithubGrantAuthConnector';

type LastAttempt = NonNullable<GithubGrantAuthConnectorOptions['lastAttempt']>;

class MemoryAttempt implements LastAttempt {
  recorded = 0;
  cleared = 0;
  constructor(private recent = false) {}
  isRecent() {
    return this.recent;
  }
  record() {
    this.recorded++;
    this.recent = true;
  }
  clear() {
    this.cleared++;
  }
}

const mainAuthApi = {
  getIdToken: jest.fn().mockResolvedValue('dex-id-token'),
  getBackstageIdentity: jest.fn().mockResolvedValue({
    token: 'backstage-token',
    identity: {
      type: 'user',
      userEntityRef: 'user:default/alice',
      ownershipEntityRefs: [],
    },
  }),
  getProfile: jest.fn().mockResolvedValue({ email: 'alice@example.com' }),
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createConnector(
  fetchMock: jest.Mock,
  options: { lastAttempt?: LastAttempt; open?: jest.Mock } = {},
) {
  return new GithubGrantAuthConnector({
    backendBaseUrl: 'http://backend',
    mainAuthApi: mainAuthApi as any,
    fetch: fetchMock as unknown as typeof fetch,
    externalUrlConsentApi: {
      open: options.open ?? jest.fn().mockResolvedValue('accept'),
    },
    currentUrl: () =>
      'https://portal.example.com/catalog/default/component/x/ci-cd',
    lastAttempt: options.lastAttempt ?? new MemoryAttempt(),
  });
}

describe('GithubGrantAuthConnector', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('refreshSession', () => {
    it('mints the session from the github-token route with the Backstage token and the Dex ID token, echoing the scopes', async () => {
      const fetchMock = jest
        .fn()
        .mockResolvedValue(
          jsonResponse({ token: 'ghu_live', expiresInSeconds: 27000 }),
        );
      const lastAttempt = new MemoryAttempt();
      const before = Date.now();

      const session = await createConnector(fetchMock, {
        lastAttempt,
      }).refreshSession({
        scopes: new Set(['repo', 'read:org', 'read:user']),
      });

      expect(fetchMock).toHaveBeenCalledWith(
        'http://backend/api/auth/github-token',
        expect.objectContaining({
          method: 'POST',
          headers: {
            Authorization: 'Bearer backstage-token',
            'gs-subject-token': 'dex-id-token',
          },
        }),
      );
      expect(session.providerInfo.accessToken).toBe('ghu_live');
      expect(session.providerInfo.idToken).toBe('');
      expect([...session.providerInfo.scopes].sort()).toEqual([
        'read:org',
        'read:user',
        'repo',
      ]);
      expect(session.providerInfo.expiresAt!.getTime()).toBeGreaterThanOrEqual(
        before + 27000 * 1000 - 1000,
      );
      expect(session.profile).toEqual({ email: 'alice@example.com' });
      // A minted token proves the connect worked; the recorded attempt is cleared.
      expect(lastAttempt.cleared).toBe(1);
    });

    it("surfaces a missing grant as a typed no_grant error carrying muster's connect URL and never navigates", async () => {
      const open = jest.fn().mockResolvedValue('accept');
      const fetchMock = jest.fn().mockResolvedValue(
        jsonResponse(
          {
            error:
              "Connect GitHub in muster (server 'github') to use this page.",
            reason: 'no_grant',
            authUrl: 'https://muster.example.com/oauth/proxy/start?state=abc',
          },
          401,
        ),
      );

      await expect(
        createConnector(fetchMock, { open }).refreshSession({
          scopes: new Set(['repo']),
        }),
      ).rejects.toMatchObject({
        name: 'GithubTokenError',
        reason: 'no_grant',
        authUrl: 'https://muster.example.com/oauth/proxy/start?state=abc',
      });
      expect(open).not.toHaveBeenCalled();
    });

    it('maps broker faults to their reasons', async () => {
      const fetchMock = jest.fn().mockResolvedValue(
        jsonResponse(
          {
            error: 'Token broker is unreachable',
            reason: 'broker_unreachable',
          },
          502,
        ),
      );
      await expect(
        createConnector(fetchMock).refreshSession(),
      ).rejects.toMatchObject({
        reason: 'broker_unreachable',
      });

      const failing = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));
      await expect(
        createConnector(failing).refreshSession(),
      ).rejects.toMatchObject({
        reason: 'broker_unreachable',
      });
    });

    it('reports a gone main session as session-expired without calling the backend', async () => {
      mainAuthApi.getIdToken.mockRejectedValueOnce(new Error('login declined'));
      const fetchMock = jest.fn();

      await expect(
        createConnector(fetchMock).refreshSession(),
      ).rejects.toMatchObject({
        reason: 'session-expired',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('createSession', () => {
    it("asks to open muster's connect, back to the current page, when there is no grant", async () => {
      const open = jest.fn().mockResolvedValue('accept');
      const lastAttempt = new MemoryAttempt();
      const fetchMock = jest.fn().mockResolvedValue(
        jsonResponse(
          {
            reason: 'no_grant',
            authUrl: 'https://muster.example.com/oauth/proxy/start?state=abc',
          },
          401,
        ),
      );

      const pending = createConnector(fetchMock, {
        open,
        lastAttempt,
      }).createSession({
        scopes: new Set(['repo']),
      });
      // The promise never settles: the page is navigating away.
      const settled = await Promise.race([
        pending.then(
          () => 'settled',
          () => 'settled',
        ),
        new Promise(resolve => setTimeout(() => resolve('pending'), 20)),
      ]);
      expect(settled).toBe('pending');

      expect(open).toHaveBeenCalledTimes(1);
      const target = new URL(open.mock.calls[0][0].url);
      expect(target.origin + target.pathname).toBe(
        'https://muster.example.com/oauth/proxy/start',
      );
      expect(target.searchParams.get('state')).toBe('abc');
      expect(target.searchParams.get('redirect')).toBe(
        'https://portal.example.com/catalog/default/component/x/ci-cd',
      );
      expect(lastAttempt.recorded).toBe(1);
    });

    it.each(['decline', 'cancel'])(
      'opens nothing, reports no_grant and does not ask again when the person answers %s',
      async answer => {
        const open = jest.fn().mockResolvedValue(answer);
        const lastAttempt = new MemoryAttempt();
        const fetchMock = jest.fn().mockImplementation(async () =>
          jsonResponse(
            {
              reason: 'no_grant',
              authUrl: 'https://muster.example.com/oauth/proxy/start?state=abc',
            },
            401,
          ),
        );

        const connector = createConnector(fetchMock, { open, lastAttempt });
        await expect(
          connector.createSession({ scopes: new Set(['repo']) }),
        ).rejects.toMatchObject({
          reason: 'no_grant',
          authUrl: 'https://muster.example.com/oauth/proxy/start?state=abc',
        });
        await expect(
          connector.createSession({ scopes: new Set(['repo']) }),
        ).rejects.toMatchObject({ reason: 'no_grant' });
        expect(open).toHaveBeenCalledTimes(1);
        expect(lastAttempt.recorded).toBe(1);
      },
    );

    it('asks once for concurrent sessions, and a decline answers all of them', async () => {
      let answer: (value: string) => void = () => {};
      const open = jest.fn().mockReturnValue(
        new Promise(resolve => {
          answer = resolve;
        }),
      );
      const lastAttempt = new MemoryAttempt();
      const fetchMock = jest
        .fn()
        .mockResolvedValueOnce(
          jsonResponse(
            {
              reason: 'no_grant',
              authUrl: 'https://muster.example.com/oauth/proxy/start?state=one',
            },
            401,
          ),
        )
        .mockResolvedValueOnce(
          jsonResponse(
            {
              reason: 'no_grant',
              authUrl: 'https://muster.example.com/oauth/proxy/start?state=two',
            },
            401,
          ),
        );

      const connector = createConnector(fetchMock, { open, lastAttempt });
      const sessions = Promise.allSettled([
        connector.createSession({ scopes: new Set(['repo']) }),
        connector.createSession({ scopes: new Set(['read:org']) }),
      ]);
      await new Promise(resolve => setTimeout(resolve, 0));
      answer('decline');

      const [first, second] = await sessions;
      expect(first).toMatchObject({
        status: 'rejected',
        reason: { reason: 'no_grant' },
      });
      expect(second).toMatchObject({
        status: 'rejected',
        reason: { reason: 'no_grant' },
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(open).toHaveBeenCalledTimes(1);
      expect(lastAttempt.recorded).toBe(1);
    });

    it('does not ask again when the last attempt came back without a grant', async () => {
      const open = jest.fn().mockResolvedValue('accept');
      const fetchMock = jest.fn().mockResolvedValue(
        jsonResponse(
          {
            reason: 'no_grant',
            authUrl: 'https://muster.example.com/oauth/proxy/start?state=abc',
          },
          401,
        ),
      );

      await expect(
        createConnector(fetchMock, {
          open,
          lastAttempt: new MemoryAttempt(true),
        }).createSession({
          scopes: new Set(['repo']),
        }),
      ).rejects.toMatchObject({ reason: 'no_grant' });
      expect(open).not.toHaveBeenCalled();
    });

    it('mints directly when a grant exists', async () => {
      const open = jest.fn().mockResolvedValue('accept');
      const fetchMock = jest
        .fn()
        .mockResolvedValue(
          jsonResponse({ token: 'ghu_live', expiresInSeconds: 100 }),
        );

      const session = await createConnector(fetchMock, {
        open,
      }).createSession({
        scopes: new Set(['repo']),
      });
      expect(session.providerInfo.accessToken).toBe('ghu_live');
      expect(open).not.toHaveBeenCalled();
    });

    it('does not ask to connect on other failures', async () => {
      const open = jest.fn().mockResolvedValue('accept');
      const fetchMock = jest
        .fn()
        .mockResolvedValue(jsonResponse({ reason: 'exchange_failed' }, 502));
      await expect(
        createConnector(fetchMock, { open }).createSession({
          scopes: new Set(['repo']),
        }),
      ).rejects.toBeInstanceOf(GithubTokenError);
      expect(open).not.toHaveBeenCalled();
    });
  });

  describe('removeSession', () => {
    it('signs out through the logout route', async () => {
      const fetchMock = jest
        .fn()
        .mockResolvedValue(jsonResponse({ signedOut: true }));

      await createConnector(fetchMock).removeSession();

      expect(fetchMock).toHaveBeenCalledWith(
        'http://backend/api/auth/github-token/logout',
        expect.objectContaining({
          method: 'POST',
          headers: {
            Authorization: 'Bearer backstage-token',
            'gs-subject-token': 'dex-id-token',
          },
        }),
      );
    });

    it('fails loudly when the logout route fails', async () => {
      const fetchMock = jest
        .fn()
        .mockResolvedValue(
          new Response('nope', { status: 502, statusText: 'Bad Gateway' }),
        );
      await expect(createConnector(fetchMock).removeSession()).rejects.toThrow(
        /sign-out request failed/,
      );
    });
  });
});
