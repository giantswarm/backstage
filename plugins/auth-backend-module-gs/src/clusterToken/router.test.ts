import { HttpAuthService, LoggerService } from '@backstage/backend-plugin-api';
import { ConfigReader } from '@backstage/config';
import express from 'express';
import request from 'supertest';
import { once } from 'node:events';
import { AddressInfo } from 'node:net';
import { SUBJECT_TOKEN_HEADER } from '@giantswarm/backstage-plugin-gs-common';
import { createClusterTokenRouter } from './router';

const logger = {
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
  child: jest.fn(),
} as unknown as LoggerService;

const httpAuth = {
  credentials: jest.fn().mockResolvedValue({
    principal: { type: 'user', userEntityRef: 'user:default/mock' },
  }),
} as unknown as HttpAuthService;

const BROKER_CONFIG = {
  gs: {
    clusterTokenBroker: {
      tokenUrl: 'https://muster.example.com/oauth/token',
      clientId: 'backstage',
      clientSecret: 'secret',
    },
    installations: {
      golem: {},
      gaggle: {
        clusterTokenAudience: 'gaggle-mc',
      },
    },
  },
};

const DEX_TARGET = {
  tokenUrl: 'https://dex.gaggle.example.com/token',
  clientId: 'portal-broker',
  clientSecret: 'dex-secret',
  connectorId: 'portal',
  scopes: 'openid email groups audience:server:client_id:dex-k8s-authenticator',
};

const TOKEN_RESPONSE_FIELDS = {
  issued_token_type: 'urn:ietf:params:oauth:token-type:id_token',
  token_type: 'Bearer',
};

// A portal without muster: only gaggle is reachable, through its own Dex.
const DEX_ONLY_CONFIG = {
  gs: {
    clusterTokenBroker: { targets: { gaggle: DEX_TARGET } },
    installations: BROKER_CONFIG.gs.installations,
  },
};

function buildApp(configData: object = BROKER_CONFIG) {
  const router = createClusterTokenRouter({
    config: new ConfigReader(configData),
    logger,
    httpAuth,
  });
  if (!router) {
    return undefined;
  }
  const app = express();
  app.use(router);
  // Minimal error handler mirroring Backstage's middleware status mapping.
  app.use(
    (
      err: Error & { name: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const statusByErrorName: Record<string, number> = {
        NotFoundError: 404,
        InputError: 400,
      };
      const status = statusByErrorName[err.name] ?? 500;
      res.status(status).json({ error: err.message });
    },
  );
  return app;
}

function mockBrokerResponse(
  body: object,
  init: { status?: number } = {},
): jest.SpyInstance {
  return jest.spyOn(global, 'fetch').mockResolvedValue(
    new Response(
      JSON.stringify({
        ...TOKEN_RESPONSE_FIELDS,
        ...body,
      }),
      {
        status: init.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      },
    ),
  );
}

describe('createClusterTokenRouter', () => {
  beforeEach(() => {
    // Clear accumulated call records (but keep mock implementations) so each
    // test can assert on logger calls in isolation.
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns undefined when no broker is configured', () => {
    expect(buildApp({ gs: {} })).toBeUndefined();
  });

  it('returns 404 for an unknown installation', async () => {
    const res = await request(buildApp()!)
      .post('/cluster-token/unknown')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');
    expect(res.status).toBe(404);
  });

  it('returns 400 when the subject token header is missing', async () => {
    const res = await request(buildApp()!).post('/cluster-token/golem');
    expect(res.status).toBe(400);
  });

  it('exchanges the subject token at the broker and returns the cluster token', async () => {
    const fetchSpy = mockBrokerResponse({
      access_token: 'mc-token',
      token_type: 'Bearer',
      expires_in: 1800,
    });

    const res = await request(buildApp()!)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ token: 'mc-token', expiresInSeconds: 1800 });
    expect(res.headers['cache-control']).toBe('no-store');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://muster.example.com/oauth/token');
    expect(init.headers.Authorization).toBe(
      `Basic ${Buffer.from('backstage:secret').toString('base64')}`,
    );
    const params = new URLSearchParams(init.body);
    expect(params.get('grant_type')).toBe(
      'urn:ietf:params:oauth:grant-type:token-exchange',
    );
    expect(params.get('subject_token')).toBe('subject-token');
    expect(params.get('subject_token_type')).toBe(
      'urn:ietf:params:oauth:token-type:id_token',
    );
    expect(params.get('audience')).toBe('golem');
    expect(params.get('scope')).toBeNull();
  });

  it('uses the configured audience override and scope', async () => {
    const fetchSpy = mockBrokerResponse({
      access_token: 'mc-token',
      expires_in: 1800,
    });

    const configWithScope = JSON.parse(JSON.stringify(BROKER_CONFIG));
    configWithScope.gs.clusterTokenBroker.scope =
      'openid audience:server:client_id:dex-k8s-authenticator';

    const res = await request(buildApp(configWithScope)!)
      .post('/cluster-token/gaggle')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(res.status).toBe(200);
    const params = new URLSearchParams(fetchSpy.mock.calls[0][1].body);
    expect(params.get('audience')).toBe('gaggle-mc');
    expect(params.get('scope')).toBe(
      'openid audience:server:client_id:dex-k8s-authenticator',
    );
  });

  it('form-encodes each Basic authentication credential', async () => {
    const fetchSpy = mockBrokerResponse({ access_token: 'mc-token' });
    const app = buildApp({
      gs: {
        ...BROKER_CONFIG.gs,
        clusterTokenBroker: {
          ...BROKER_CONFIG.gs.clusterTokenBroker,
          clientId: 'portal:client +',
          clientSecret: 'secret:&=+ /é',
        },
      },
    })!;

    await request(app)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(fetchSpy.mock.calls[0][1].headers.Authorization).toBe(
      `Basic ${Buffer.from('portal%3Aclient+%2B:secret%3A%26%3D%2B+%2F%C3%A9').toString('base64')}`,
    );
  });

  it.each([
    null,
    [],
    { ...TOKEN_RESPONSE_FIELDS, access_token: 42 },
    { ...TOKEN_RESPONSE_FIELDS, access_token: 'token', expires_in: -1 },
    { ...TOKEN_RESPONSE_FIELDS, access_token: 'token', expires_in: '1800' },
    { access_token: 'token' },
    { ...TOKEN_RESPONSE_FIELDS, access_token: 'token', token_type: 'DPoP' },
  ])('rejects malformed token response %j', async body => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify(body)));
    const response = await request(buildApp()!)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(response.status).toBe(502);
    expect(response.body.reason).toBe('exchange_failed');
  });

  it('does not log broker response bodies containing credentials or identity', async () => {
    mockBrokerResponse(
      {
        error: 'invalid_grant',
        error_description: 'Rejected subject-token for ada@example.com',
        access_token: 'credential-value',
      },
      { status: 400 },
    );

    await request(buildApp()!)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(
      JSON.stringify([
        ...(logger.info as jest.Mock).mock.calls,
        ...(logger.warn as jest.Mock).mock.calls,
      ]),
    ).not.toMatch(/subject-token|ada@example.com|credential-value/);
  });

  it('serves cached tokens until close to expiry', async () => {
    const fetchSpy = mockBrokerResponse({
      access_token: 'mc-token',
      expires_in: 1800,
    });
    const app = buildApp()!;

    const first = await request(app)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');
    const second = await request(app)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.token).toBe('mc-token');
    expect(second.body.expiresInSeconds).toBeLessThanOrEqual(1800);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('re-exchanges when the cached token is close to expiry', async () => {
    const fetchSpy = mockBrokerResponse({
      access_token: 'short-lived',
      expires_in: 60,
    });
    const app = buildApp()!;

    await request(app)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');
    await request(app)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  describe('with minLifetimeLeft', () => {
    /**
     * A 30-minute JWT issued `ageSeconds` ago by an issuer whose clock runs
     * `issuerBehindSeconds` behind this backend's; only `iat` and `exp` are
     * read.
     */
    function jwtIssued(ageSeconds: number, issuerBehindSeconds = 0): string {
      const iat =
        Math.floor(Date.now() / 1000) - ageSeconds - issuerBehindSeconds;
      const payload = Buffer.from(
        JSON.stringify({ iat, exp: iat + 1800 }),
      ).toString('base64url');
      return `header.${payload}.signature`;
    }

    it('serves a cached token that still has that share of its lifetime', async () => {
      const fetchSpy = mockBrokerResponse({
        access_token: 'mc-token',
        expires_in: 1800,
      });
      const app = buildApp()!;

      await request(app)
        .post('/cluster-token/golem')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');
      const res = await request(app)
        .post('/cluster-token/golem')
        .query({ minLifetimeLeft: '0.8' })
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');

      expect(res.status).toBe(200);
      expect(res.body.token).toBe('mc-token');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('re-exchanges a cached token with less of its lifetime left', async () => {
      // 30 minutes of lifetime, issued 10 minutes ago: 20 left, beyond the
      // default margin but short of 25.
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              ...TOKEN_RESPONSE_FIELDS,
              access_token: jwtIssued(600),
              expires_in: 1200,
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              ...TOKEN_RESPONSE_FIELDS,
              access_token: 'fresh-token',
              expires_in: 1800,
            }),
            { status: 200 },
          ),
        );
      const app = buildApp()!;

      await request(app)
        .post('/cluster-token/golem')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');
      const defaultMargin = await request(app)
        .post('/cluster-token/golem')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(defaultMargin.body.token).not.toBe('fresh-token');

      const res = await request(app)
        .post('/cluster-token/golem')
        .query({ minLifetimeLeft: String(25 / 30) })
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(res.body).toEqual({
        token: 'fresh-token',
        expiresInSeconds: 1800,
      });
    });

    it("measures the lifetime on the issuer's clock alone", async () => {
      // Just issued, by an issuer 10 minutes behind: its iat looks 10 minutes
      // old here, which must not make it look short.
      const fetchSpy = mockBrokerResponse({
        access_token: jwtIssued(0, 600),
        expires_in: 1800,
      });
      const app = buildApp()!;

      await request(app)
        .post('/cluster-token/golem')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');
      await request(app)
        .post('/cluster-token/golem')
        .query({ minLifetimeLeft: String(25 / 30) })
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');

      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it.each(['0', '1.5', 'soon', ''])(
      'refuses minLifetimeLeft=%p',
      async value => {
        const fetchSpy = mockBrokerResponse({ access_token: 'mc-token' });
        const res = await request(buildApp()!)
          .post('/cluster-token/golem')
          .query({ minLifetimeLeft: value })
          .set(SUBJECT_TOKEN_HEADER, 'subject-token');
        expect(res.status).toBe(400);
        expect(fetchSpy).not.toHaveBeenCalled();
      },
    );
  });

  it('maps broker errors to 502 without leaking details', async () => {
    mockBrokerResponse(
      { error: 'invalid_target', error_description: 'unknown audience' },
      { status: 400 },
    );

    const res = await request(buildApp()!)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(res.status).toBe(502);
    expect(res.body).toEqual({
      error: 'Token exchange failed',
      reason: 'exchange_failed',
    });
    // A broker that does not serve the installation is a registration gap
    // someone must fix, so it reaches Sentry.
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.info).not.toHaveBeenCalled();
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a token store outage',
      'The server could not reach its token store; retry the same request\n',
    ],
    ['pending OIDC discovery', 'OIDC discovery in progress, please retry\n'],
    ['an empty body', ''],
  ])(
    'maps a 503 for %s to a broker_unavailable reason',
    async (_case, body) => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(new Response(body, { status: 503 }));

      const res = await request(buildApp()!)
        .post('/cluster-token/golem')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');

      expect(res.status).toBe(502);
      expect(res.body).toEqual({
        error: 'Token broker is temporarily unavailable',
        reason: 'broker_unavailable',
      });
      expect(logger.warn).toHaveBeenCalledWith(
        'Cluster token exchange failed: token broker temporarily unavailable',
        expect.objectContaining({ installation: 'golem', status: 503 }),
      );
    },
  );

  it('maps a rejected subject token to a subject_invalid reason', async () => {
    mockBrokerResponse(
      { error: 'invalid_grant', error_description: 'subject token expired' },
      { status: 400 },
    );

    const res = await request(buildApp()!)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(res.status).toBe(502);
    expect(res.body).toEqual({
      error: 'Token exchange failed',
      reason: 'subject_invalid',
    });
    // A rejected subject token is a routine, already-handled outcome; it must
    // NOT reach Sentry (which the winston bridge forwards at `warn`).
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      'Cluster token exchange rejected: subject token invalid or expired',
      expect.objectContaining({
        installation: 'golem',
        reason: 'subject_invalid',
      }),
    );
  });

  it('maps a broker client-auth failure to a broker_client_invalid reason', async () => {
    mockBrokerResponse(
      {
        error: 'invalid_client',
        error_description: 'client authentication failed',
      },
      { status: 401 },
    );

    const res = await request(buildApp()!)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(res.status).toBe(502);
    expect(res.body).toEqual({
      error: 'Token exchange failed',
      reason: 'broker_client_invalid',
    });
    expect(logger.info).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.not.stringContaining('golem'),
      expect.objectContaining({ installation: 'golem' }),
    );
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it('still maps a non-invalid_client 401 to subject_invalid', async () => {
    mockBrokerResponse(
      { error: 'invalid_token', error_description: 'subject token rejected' },
      { status: 401 },
    );

    const res = await request(buildApp()!)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(res.status).toBe(502);
    expect(res.body).toEqual({
      error: 'Token exchange failed',
      reason: 'subject_invalid',
    });
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledTimes(1);
  });

  it('maps muster’s RFC 8693 invalid_request to subject_invalid', async () => {
    // What mcp-oauth answers for a subject token it rejects
    // (handler/token_exchange.go), as RFC 8693 §2.2.2 requires.
    mockBrokerResponse(
      {
        error: 'invalid_request',
        error_description: 'subject token invalid or rejected',
      },
      { status: 400 },
    );
    const response = await request(buildApp()!)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(response.body.reason).toBe('subject_invalid');
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('maps a rate-limited exchange to broker_unavailable', async () => {
    mockBrokerResponse({ error: 'rate_limit_exceeded' }, { status: 429 });
    const response = await request(buildApp()!)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(response.body.reason).toBe('broker_unavailable');
  });

  it('never hands a cluster token minted for one session to another', async () => {
    const fetchSpy = mockBrokerResponse({
      access_token: 'mc-token',
      expires_in: 1800,
    });
    const app = buildApp()!;

    await request(app)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'first-session');
    await request(app)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'second-session');

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it.each([
    [DEX_ONLY_CONFIG, 'gaggle', { error: 'invalid_request' }, 400],
    [BROKER_CONFIG, 'golem', { error: 'unknown' }, 401],
  ])(
    'does not infer an expired subject from an ambiguous error (%#)',
    async (configData, installation, body, status) => {
      mockBrokerResponse(body, { status });
      const response = await request(buildApp(configData)!)
        .post(`/cluster-token/${installation}`)
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');

      expect(response.status).toBe(502);
      expect(response.body.reason).toBe('exchange_failed');
      expect(logger.warn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ reason: 'exchange_failed' }),
      );
    },
  );

  it('does not read access_denied from muster as an expired subject', async () => {
    mockBrokerResponse({ error: 'access_denied' }, { status: 401 });
    const response = await request(buildApp()!)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(response.body.reason).toBe('exchange_failed');
  });

  it('maps an unreachable broker to 502', async () => {
    // Mirror an undici fetch rejection: the actionable code lives on
    // `error.cause`, not the top-level "TypeError: fetch failed" message.
    jest.spyOn(global, 'fetch').mockRejectedValue(
      new TypeError('fetch failed', {
        cause: Object.assign(new Error('connect failed'), {
          code: 'ECONNREFUSED',
        }),
      }),
    );

    const res = await request(buildApp()!)
      .post('/cluster-token/golem')
      .set(SUBJECT_TOKEN_HEADER, 'subject-token');

    expect(res.status).toBe(502);
    expect(res.body).toEqual({
      error: 'Token broker is unreachable',
      reason: 'broker_unreachable',
    });
    // A genuine broker outage must reach Sentry with the underlying cause
    // preserved, not just the opaque "fetch failed" wrapper.
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.not.stringContaining('golem'),
      expect.objectContaining({
        installation: 'golem',
        cause: expect.stringContaining('ECONNREFUSED'),
      }),
    );
  });

  describe('sharing exchanges', () => {
    const brokerAnswers = (
      answer: () => Response,
      delayMs = 0,
    ): jest.SpyInstance =>
      jest
        .spyOn(global, 'fetch')
        .mockImplementation(
          () =>
            new Promise(resolve =>
              setTimeout(() => resolve(answer()), delayMs),
            ),
        );
    const minted = () =>
      new Response(
        JSON.stringify({
          ...TOKEN_RESPONSE_FIELDS,
          access_token: 'mc-token',
          expires_in: 1800,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    const rejected = () =>
      new Response(JSON.stringify({ error: 'invalid_target' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    const exchangeAs = (
      app: express.Express,
      user: string,
      subjectToken = 'subject-token',
    ) => {
      (httpAuth.credentials as jest.Mock).mockImplementationOnce(async () => ({
        principal: { type: 'user', userEntityRef: user },
      }));
      return request(app)
        .post('/cluster-token/golem')
        .set(SUBJECT_TOKEN_HEADER, subjectToken);
    };
    const withFailedExchangeTtl = (failedExchangeTtl: string) =>
      buildApp({
        gs: {
          ...BROKER_CONFIG.gs,
          clusterTokenBroker: {
            ...BROKER_CONFIG.gs.clusterTokenBroker,
            failedExchangeTtl,
          },
        },
      })!;

    it('makes one broker call for concurrent exchanges of one person and installation', async () => {
      const fetchSpy = brokerAnswers(minted, 20);
      const app = buildApp()!;

      const answers = await Promise.all([
        exchangeAs(app, 'user:default/ada'),
        exchangeAs(app, 'user:default/ada'),
      ]);

      expect(answers.map(res => res.body)).toEqual([
        { token: 'mc-token', expiresInSeconds: 1800 },
        { token: 'mc-token', expiresInSeconds: 1800 },
      ]);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('makes one broker call per person', async () => {
      const fetchSpy = brokerAnswers(minted, 20);
      const app = buildApp()!;

      await Promise.all([
        exchangeAs(app, 'user:default/ada'),
        exchangeAs(app, 'user:default/grace'),
      ]);

      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('answers a failed exchange from the failure cache for 30 seconds', async () => {
      let now = 1_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
      const fetchSpy = brokerAnswers(rejected);
      const app = buildApp()!;

      const first = await exchangeAs(app, 'user:default/ada');
      now += 29_999;
      const kept = await exchangeAs(app, 'user:default/ada');

      expect(kept.status).toBe(502);
      expect(kept.body).toEqual(first.body);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      now += 1;
      await exchangeAs(app, 'user:default/ada');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('asks the broker again for a new subject token', async () => {
      const fetchSpy = brokerAnswers(rejected);
      const app = buildApp()!;

      await exchangeAs(app, 'user:default/ada', 'old-session');
      fetchSpy.mockImplementation(async () => minted());
      const res = await exchangeAs(app, 'user:default/ada', 'new-session');

      expect(res.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it("does not answer one person with another's failure", async () => {
      const fetchSpy = brokerAnswers(rejected);
      const app = buildApp()!;

      await exchangeAs(app, 'user:default/ada');
      await exchangeAs(app, 'user:default/grace');

      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('answers a broker that does not answer in time with broker_timeout, and does not keep it', async () => {
      const controller = new AbortController();
      controller.abort(new DOMException('Deadline exceeded', 'TimeoutError'));
      jest.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockRejectedValue(
          new DOMException(
            'The operation was aborted due to timeout',
            'TimeoutError',
          ),
        );
      const app = buildApp()!;

      const res = await exchangeAs(app, 'user:default/ada');

      expect(res.status).toBe(502);
      expect(res.body).toEqual({
        error: 'Token broker did not answer in time',
        reason: 'broker_timeout',
      });
      expect(fetchSpy.mock.calls[0][1]).toEqual(
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(logger.warn).toHaveBeenCalledWith(
        'Cluster token exchange failed: token broker timed out',
        expect.objectContaining({
          installation: 'golem',
          reason: 'broker_timeout',
        }),
      );

      await exchangeAs(app, 'user:default/ada');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('keeps no failure when failedExchangeTtl is 0s', async () => {
      const fetchSpy = brokerAnswers(rejected);
      const app = withFailedExchangeTtl('0s');

      await exchangeAs(app, 'user:default/ada');
      await exchangeAs(app, 'user:default/ada');

      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('does not cache transport failures without a broker response', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockRejectedValueOnce(new TypeError('fetch failed'))
        .mockResolvedValueOnce(minted());
      const app = buildApp()!;

      expect((await exchangeAs(app, 'user:default/ada')).body.reason).toBe(
        'broker_unreachable',
      );
      expect((await exchangeAs(app, 'user:default/ada')).status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it.each([200, 400])(
      'does not cache a deadline abort while reading a %s response body',
      async status => {
        const controller = new AbortController();
        jest.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
        const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(
          async () =>
            new Response(
              new ReadableStream({
                start(stream) {
                  controller.abort(
                    new DOMException('Deadline exceeded', 'TimeoutError'),
                  );
                  stream.error(
                    new DOMException('The operation was aborted', 'AbortError'),
                  );
                },
              }),
              { status },
            ),
        );
        const app = buildApp()!;

        const response = await exchangeAs(app, 'user:default/ada');
        expect(response.status).toBe(502);
        expect(response.body.reason).toBe('broker_timeout');
        await exchangeAs(app, 'user:default/ada');
        expect(fetchSpy).toHaveBeenCalledTimes(2);
      },
    );

    it('keeps a failure for the configured failedExchangeTtl', async () => {
      let now = 1_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
      const fetchSpy = brokerAnswers(rejected);
      const app = withFailedExchangeTtl('2m');

      await exchangeAs(app, 'user:default/ada');
      now += 119_999;
      await exchangeAs(app, 'user:default/ada');
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      now += 1;
      await exchangeAs(app, 'user:default/ada');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('with a Dex target', () => {
    it('maps the access_denied of a refused subject token to subject_invalid', async () => {
      // What Dex's token exchange answers when the connector refuses the
      // subject token (server/grants/tokenexchange.go).
      mockBrokerResponse({ error: 'access_denied' }, { status: 401 });
      const response = await request(buildApp(DEX_ONLY_CONFIG)!)
        .post('/cluster-token/gaggle')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');

      expect(response.status).toBe(502);
      expect(response.body.reason).toBe('subject_invalid');
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('rejects a token representation different from the requested ID token', async () => {
      mockBrokerResponse({
        access_token: 'access-token',
        issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
        expires_in: 1800,
      });
      const response = await request(buildApp(DEX_ONLY_CONFIG)!)
        .post('/cluster-token/gaggle')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');

      expect(response.status).toBe(502);
      expect(response.body.reason).toBe('exchange_failed');
    });

    it('accepts an ID token with the RFC 8693 N_A usage type', async () => {
      mockBrokerResponse({
        access_token: 'id-token',
        token_type: 'N_A',
        expires_in: 1800,
      });
      const response = await request(buildApp(DEX_ONLY_CONFIG)!)
        .post('/cluster-token/gaggle')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');

      expect(response.status).toBe(200);
      expect(response.body.token).toBe('id-token');
    });

    it("exchanges at the installation's Dex for an id_token", async () => {
      const fetchSpy = mockBrokerResponse({
        access_token: 'dex-id-token',
        issued_token_type: 'urn:ietf:params:oauth:token-type:id_token',
        token_type: 'bearer',
        expires_in: 3600,
      });

      const res = await request(buildApp(DEX_ONLY_CONFIG)!)
        .post('/cluster-token/gaggle')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        token: 'dex-id-token',
        expiresInSeconds: 3600,
      });
      const [url, init] = fetchSpy.mock.calls[0];
      expect(url).toBe('https://dex.gaggle.example.com/token');
      expect(init.headers.Authorization).toBe(
        `Basic ${Buffer.from('portal-broker:dex-secret').toString('base64')}`,
      );
      const params = new URLSearchParams(init.body);
      expect(params.get('grant_type')).toBe(
        'urn:ietf:params:oauth:grant-type:token-exchange',
      );
      expect(params.get('subject_token')).toBe('subject-token');
      expect(params.get('connector_id')).toBe('portal');
      expect(params.get('scope')).toBe(DEX_TARGET.scopes);
      expect(params.get('requested_token_type')).toBe(
        'urn:ietf:params:oauth:token-type:id_token',
      );
      expect(params.get('audience')).toBeNull();
    });

    it('returns 404 for an installation without a target and no muster', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');
      const res = await request(buildApp(DEX_ONLY_CONFIG)!)
        .post('/cluster-token/golem')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');
      expect(res.status).toBe(404);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('prefers the target over muster for its installation', async () => {
      const fetchSpy = mockBrokerResponse({
        access_token: 'token',
        expires_in: 1800,
      });
      const config = JSON.parse(JSON.stringify(BROKER_CONFIG));
      config.gs.clusterTokenBroker.targets = { gaggle: DEX_TARGET };
      const app = buildApp(config)!;

      await request(app)
        .post('/cluster-token/gaggle')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');
      await request(app)
        .post('/cluster-token/golem')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');

      expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
        'https://dex.gaggle.example.com/token',
        'https://muster.example.com/oauth/token',
      ]);
    });

    it('maps a wrong target client secret to broker_client_invalid', async () => {
      mockBrokerResponse({ error: 'invalid_client' }, { status: 401 });
      const res = await request(buildApp(DEX_ONLY_CONFIG)!)
        .post('/cluster-token/gaggle')
        .set(SUBJECT_TOKEN_HEADER, 'subject-token');
      expect(res.status).toBe(502);
      expect(res.body.reason).toBe('broker_client_invalid');
      expect(logger.warn).toHaveBeenCalledWith(
        expect.not.stringContaining('gaggle'),
        expect.objectContaining({ installation: 'gaggle', broker: 'dex' }),
      );
    });

    it('refuses a target without its required fields at startup', () => {
      const { scopes: _scopes, ...incomplete } = DEX_TARGET;
      expect(() =>
        buildApp({
          gs: { clusterTokenBroker: { targets: { gaggle: incomplete } } },
        }),
      ).toThrow(/scopes/);
    });

    it('refuses a broker with neither a tokenUrl nor targets', () => {
      expect(() =>
        buildApp({ gs: { clusterTokenBroker: { scope: 'openid' } } }),
      ).toThrow(/tokenUrl.*targets/);
    });
  });

  describe('over HTTP', () => {
    it.each([false, true])(
      'exchanges with the broker and rejects redirects=%s',
      async redirect => {
        const brokerRequests: {
          authorization: string | undefined;
          form: unknown;
        }[] = [];
        const redirected = jest.fn(
          (_request: express.Request, response: express.Response) =>
            response.sendStatus(500),
        );
        const broker = express();
        broker.use(express.urlencoded({ extended: false }));
        broker.post('/token', (incoming, outgoing) => {
          brokerRequests.push({
            authorization: incoming.header('authorization'),
            form: incoming.body,
          });
          if (redirect) {
            outgoing.redirect(307, '/redirected');
          } else {
            outgoing.json({
              ...TOKEN_RESPONSE_FIELDS,
              access_token: 'cluster-token',
              expires_in: 1800,
            });
          }
        });
        broker.post('/redirected', redirected);
        const server = broker.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;
        const app = buildApp({
          gs: {
            ...BROKER_CONFIG.gs,
            clusterTokenBroker: {
              ...BROKER_CONFIG.gs.clusterTokenBroker,
              tokenUrl: `http://127.0.0.1:${port}/token`,
            },
          },
        })!;

        try {
          const responses = await Promise.all(
            [0, 1].map(() =>
              request(app)
                .post('/cluster-token/golem')
                .set(SUBJECT_TOKEN_HEADER, 'subject-token'),
            ),
          );

          expect(responses.map(response => response.status)).toEqual(
            redirect ? [502, 502] : [200, 200],
          );
          expect(brokerRequests).toEqual([
            {
              authorization: `Basic ${Buffer.from('backstage:secret').toString('base64')}`,
              form: {
                grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
                subject_token: 'subject-token',
                subject_token_type: 'urn:ietf:params:oauth:token-type:id_token',
                audience: 'golem',
              },
            },
          ]);
          expect(redirected).not.toHaveBeenCalled();
          expect(responses[0].body).toEqual(
            redirect
              ? {
                  error: 'Token broker is unreachable',
                  reason: 'broker_unreachable',
                }
              : {
                  token: 'cluster-token',
                  expiresInSeconds: 1800,
                },
          );
          expect(responses[0].headers['cache-control']).toBe('no-store');
        } finally {
          server.closeAllConnections();
          await new Promise<void>((resolve, reject) =>
            server.close(error => (error ? reject(error) : resolve())),
          );
        }
      },
    );
  });
});
