import { mockServices } from '@backstage/backend-test-utils';
import { ConfigReader } from '@backstage/config';
import { AuthLoginResult } from './authLogin';
import { MusterAuthRequiredError, MusterMcpClient } from './MusterMcpClient';
import {
  asConnected,
  MusterServerClient,
  MusterServerGateway,
  MusterServerNotConnectedError,
  readMusterServerRef,
} from './serverGateway';

jest.mock('./MusterMcpClient', () => ({
  ...jest.requireActual('./MusterMcpClient'),
  MusterMcpClient: jest.fn(),
}));

describe('MusterServerClient.fromConfig', () => {
  const logger = mockServices.logger.mock();
  const plans = { muster: { installation: 'gazelle', server: 'github' } };

  it('resolves a named fleet installation without an explicit muster list', () => {
    const config = new ConfigReader({
      plans,
      gs: {
        installations: {
          gazelle: {
            baseDomain: 'gazelle.example.test',
            agentPlatform: { muster: { enabled: true } },
          },
        },
      },
    });

    expect(MusterServerClient.fromConfig(config, logger, 'plans')?.server).toBe(
      'github',
    );
    expect(MusterMcpClient).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: 'https://muster.gazelle.example.test/mcp',
      }),
      logger,
    );
  });

  it('resolves a private tunnel with a credential provider override', () => {
    const config = new ConfigReader({
      plans,
      gs: {
        installations: {
          gazelle: {
            baseDomain: 'gazelle.example.test',
            agentPlatform: {
              agentgateway: { origin: 'https://tunnel.example.test:8443' },
            },
          },
        },
      },
      muster: {
        installations: [{ name: 'gazelle', authProvider: 'oidc-gazelle' }],
      },
    });

    expect(
      MusterServerClient.fromConfig(config, logger, 'plans'),
    ).toBeDefined();
    expect(MusterMcpClient).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: 'https://tunnel.example.test:8443/mcp',
        authProvider: 'oidc-gazelle',
        requiresUserToken: true,
      }),
      logger,
    );
  });

  it('resolves the legacy name alongside derived endpoints', () => {
    const config = new ConfigReader({
      plans,
      gs: { installations: { other: { baseDomain: 'other.example.test' } } },
      muster: { serverName: 'gazelle' },
      aiChat: {
        mcp: [{ name: 'gazelle', url: 'https://legacy.example.test/mcp' }],
      },
    });

    expect(
      MusterServerClient.fromConfig(config, logger, 'plans'),
    ).toBeDefined();
    expect(MusterMcpClient).toHaveBeenLastCalledWith(
      expect.objectContaining({ url: 'https://legacy.example.test/mcp' }),
      logger,
    );
  });

  it('respects disabled routing even when the legacy name matches', () => {
    const config = new ConfigReader({
      plans,
      gs: {
        installations: {
          gazelle: {
            baseDomain: 'gazelle.example.test',
            agentPlatform: { muster: { enabled: false } },
          },
        },
      },
      muster: { serverName: 'gazelle' },
      aiChat: {
        mcp: [{ name: 'gazelle', url: 'https://legacy.example.test/mcp' }],
      },
    });

    expect(() =>
      MusterServerClient.fromConfig(config, logger, 'plans'),
    ).toThrow('has no resolved Muster endpoint');
  });

  it('rejects a name without a resolved endpoint', () => {
    const config = new ConfigReader({
      plans,
      gs: { installations: { other: { baseDomain: 'other.example.test' } } },
    });

    expect(() =>
      MusterServerClient.fromConfig(config, logger, 'plans'),
    ).toThrow(
      "plans.muster.installation 'gazelle' has no resolved Muster endpoint",
    );
  });
});

/** Muster's refusal to open a connection for a session without a grant. */
const NOT_AUTHENTICATED =
  'Tool execution failed: failed to connect to server github: user not authenticated to server github';

class FakeGateway implements MusterServerGateway {
  readonly server = 'github';
  logins = 0;
  loginResult: AuthLoginResult = {
    status: 'connected',
    message: 'Already Connected',
  };

  async call(): Promise<unknown> {
    throw new Error('not used');
  }

  async callContent() {
    return [];
  }

  async login() {
    this.logins++;
    return this.loginResult;
  }

  logouts = 0;

  async logout() {
    this.logouts++;
    return 'Successfully logged out';
  }
}

describe('asConnected', () => {
  let gateway: FakeGateway;

  beforeEach(() => {
    gateway = new FakeGateway();
  });

  it('passes a successful call through without a login', async () => {
    await expect(
      asConnected(gateway, 'github', 'token', async () => 'ok'),
    ).resolves.toBe('ok');
    expect(gateway.logins).toBe(0);
  });

  it('connects and retries once when the person already consented', async () => {
    let attempts = 0;
    const run = async () => {
      attempts++;
      if (attempts === 1) {
        throw new Error(NOT_AUTHENTICATED);
      }
      return 'ok';
    };

    await expect(asConnected(gateway, 'github', 'token', run)).resolves.toBe(
      'ok',
    );
    expect(gateway.logins).toBe(1);
    expect(attempts).toBe(2);
  });

  it('throws MusterServerNotConnectedError with the sign-in URL when a consent is needed', async () => {
    gateway.loginResult = {
      status: 'auth_required',
      authUrl: 'https://muster.example/oauth/proxy/start?state=x',
      message: 'Authentication required for github.',
    };

    const error = await asConnected(gateway, 'github', 'token', async () => {
      throw new Error(NOT_AUTHENTICATED);
    }).catch(e => e);

    expect(error).toBeInstanceOf(MusterServerNotConnectedError);
    expect(error.name).toBe('MusterServerNotConnectedError');
    expect(error.server).toBe('github');
    expect(error.authUrl).toBe(
      'https://muster.example/oauth/proxy/start?state=x',
    );
    expect(error.message).toMatch(/Connect 'github'/);
    expect(gateway.logins).toBe(1);
  });

  it("takes muster's auth_required answer as the sign-in, without a login of its own", async () => {
    const authUrl = 'https://muster.example/oauth/proxy/start?state=y';

    const error = await asConnected(gateway, 'github', 'token', async () => {
      throw new MusterAuthRequiredError('github', authUrl, [
        "auth_required: server 'github' requires authentication",
      ]);
    }).catch(e => e);

    expect(error).toBeInstanceOf(MusterServerNotConnectedError);
    expect(error.server).toBe('github');
    expect(error.authUrl).toBe(authUrl);
    expect(error.message).toMatch(/Connect 'github'/);
    expect(gateway.logins).toBe(0);
  });

  it('says why when muster could not start a sign-in', async () => {
    const error = await asConnected(gateway, 'github', 'token', async () => {
      throw new MusterAuthRequiredError('github', undefined, [
        'Rate limit exceeded. Too many authentication attempts.',
      ]);
    }).catch(e => e);

    expect(error).toBeInstanceOf(MusterServerNotConnectedError);
    expect(error.authUrl).toBeUndefined();
    expect(error.message).toMatch(/Rate limit exceeded/);
    expect(gateway.logins).toBe(0);
  });

  it('does not mistake other failures for a missing grant', async () => {
    const error = await asConnected(gateway, 'github', 'token', async () => {
      throw new Error('GitHub responded with 500');
    }).catch(e => e);

    expect(error.message).toBe('GitHub responded with 500');
    expect(gateway.logins).toBe(0);
  });
});

describe('readMusterServerRef', () => {
  it('reads <key>.muster with the server name as the default tool prefix', () => {
    const config = new ConfigReader({
      plans: { muster: { installation: 'gazelle', server: 'github' } },
    });
    expect(readMusterServerRef(config, 'plans')).toEqual({
      installation: 'gazelle',
      server: 'github',
      toolPrefix: 'github',
    });
  });

  it('keeps an explicit tool prefix', () => {
    const config = new ConfigReader({
      roadmap: {
        muster: {
          installation: 'gazelle',
          server: 'mcp-pro',
          toolPrefix: 'pro',
        },
      },
    });
    expect(readMusterServerRef(config, 'roadmap')?.toolPrefix).toBe('pro');
  });

  it('is undefined when the plugin is not wired to muster', () => {
    expect(readMusterServerRef(new ConfigReader({}), 'plans')).toBeUndefined();
  });
});
