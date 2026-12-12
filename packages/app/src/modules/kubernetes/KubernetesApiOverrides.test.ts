import { ApiBlueprint } from '@backstage/frontend-plugin-api';
import {
  createExtensionTester,
  mockApis,
} from '@backstage/frontend-test-utils';
import type {
  KubernetesApi,
  KubernetesAuthProvidersApi,
} from '@backstage/plugin-kubernetes-react';
import { KubernetesClient } from '@giantswarm/backstage-plugin-gs';
import { type GSAuthProvidersApi } from '@giantswarm/backstage-plugin-gs-react';
import { isSessionExpiredError } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  GSKubernetesAuthProviders,
  KubernetesAuthProvidersOverride,
  KubernetesClientOverride,
} from './KubernetesApiOverrides';

function setup(options: { session: boolean; gesture: boolean }) {
  // The provider's id token: the live session's when there is one; without
  // one the interactive path opens the sign-in, the optional one answers none.
  const getIdToken = jest.fn(async (request?: { optional?: boolean }) => {
    if (options.session) {
      return 'session-id-token';
    }
    return request?.optional ? '' : 'token-after-sign-in';
  });
  // The same session's token refreshed to last, for a request that asks.
  const getLastingIdToken = jest.fn(
    async (_minLifetimeLeft: number, request?: { optional?: boolean }) => {
      if (options.session) {
        return 'lasting-id-token';
      }
      return request?.optional ? '' : 'token-after-sign-in';
    },
  );
  const gsAuthProvidersApi = {
    getKubernetesAuthApi: jest.fn(async (name: string) =>
      name === 'oidc-agent-platform'
        ? { getIdToken, getLastingIdToken }
        : undefined,
    ),
  } as unknown as GSAuthProvidersApi;
  const base = {
    getCredentials: jest.fn(async () => ({ token: 'base-token' })),
    decorateRequestBodyForAuth: jest.fn(async (_, body) => body),
  } as unknown as KubernetesAuthProvidersApi;
  const providers = new GSKubernetesAuthProviders(
    base,
    gsAuthProvidersApi,
    () => options.gesture,
  );
  return { providers, getIdToken, getLastingIdToken, base };
}

describe('GSKubernetesAuthProviders', () => {
  it("answers a background read with the live session's token, without prompting", async () => {
    const { providers, getIdToken } = setup({ session: true, gesture: false });
    await expect(
      providers.getCredentials('oidc.oidc-agent-platform'),
    ).resolves.toEqual({ token: 'session-id-token' });
    expect(getIdToken).toHaveBeenCalledWith({ optional: true });
  });

  it('fails a background read as session-expired once the session is gone, never opening the sign-in', async () => {
    const { providers, getIdToken } = setup({ session: false, gesture: false });
    const error = await providers
      .getCredentials('oidc.oidc-agent-platform')
      .catch(e => e);
    expect(isSessionExpiredError(error)).toBe(true);
    expect(getIdToken).toHaveBeenCalledTimes(1);
    expect(getIdToken).toHaveBeenCalledWith({ optional: true });
  });

  it('fails the request body decoration the same way', async () => {
    const { providers } = setup({ session: false, gesture: false });
    const error = await providers
      .decorateRequestBodyForAuth('oidc.oidc-agent-platform', {
        entity: {} as never,
      })
      .catch(e => e);
    expect(isSessionExpiredError(error)).toBe(true);
  });

  it("takes the interactive path for a person's action, which may ask for the sign-in", async () => {
    const { providers, getIdToken } = setup({ session: false, gesture: true });
    await expect(
      providers.getCredentials('oidc.oidc-agent-platform'),
    ).resolves.toEqual({ token: 'token-after-sign-in' });
    expect(getIdToken).toHaveBeenCalledWith();
  });

  it('names the Kubernetes token as the caller while its sign-in waits', async () => {
    const { providers, getIdToken } = setup({ session: false, gesture: true });
    let requestedBy: string | null = null;
    getIdToken.mockImplementationOnce(async () => {
      requestedBy = document.body.getAttribute('data-login-requested-by');
      return 'token-after-sign-in';
    });
    await providers.getCredentials('oidc.oidc-agent-platform');
    expect(requestedBy).toBe('kubernetes-token');
    expect(document.body.getAttribute('data-login-requested-by')).toBeNull();
  });

  describe('with a minimum lifetime', () => {
    it('answers with a lasting token, and asks the session only through it', async () => {
      const { providers, getIdToken, getLastingIdToken } = setup({
        session: true,
        gesture: false,
      });
      await expect(
        providers.getCredentials('oidc.oidc-agent-platform', {
          minLifetimeLeft: 0.8,
        }),
      ).resolves.toEqual({ token: 'lasting-id-token' });
      expect(getLastingIdToken).toHaveBeenCalledWith(0.8, { optional: true });
      expect(getIdToken).not.toHaveBeenCalled();
    });

    it('fails a background request as session-expired once the session is gone', async () => {
      const { providers } = setup({ session: false, gesture: false });
      const error = await providers
        .getCredentials('oidc.oidc-agent-platform', { minLifetimeLeft: 0.8 })
        .catch(e => e);
      expect(isSessionExpiredError(error)).toBe(true);
    });

    it("takes the interactive path for a person's action", async () => {
      const { providers, getLastingIdToken } = setup({
        session: false,
        gesture: true,
      });
      await expect(
        providers.getCredentials('oidc.oidc-agent-platform', {
          minLifetimeLeft: 0.8,
        }),
      ).resolves.toEqual({ token: 'token-after-sign-in' });
      expect(getLastingIdToken).toHaveBeenCalledWith(0.8);
    });
  });

  it('leaves non-OIDC providers to the upstream implementation', async () => {
    const { providers, base } = setup({ session: false, gesture: false });
    await expect(providers.getCredentials('google')).resolves.toEqual({
      token: 'base-token',
    });
    expect(base.getCredentials).toHaveBeenCalledWith('google');
  });
});

describe('api:kubernetes', () => {
  const nodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = nodeEnv;
  });

  function createKubernetesApi(fixtures: boolean) {
    const { factory } = createExtensionTester(KubernetesClientOverride).get(
      ApiBlueprint.dataRefs.factory,
    );
    return factory({
      configApi: mockApis.config({ data: { gs: { fixtures } } }),
      discoveryApi: mockApis.discovery(),
      fetchApi: { fetch: jest.fn() },
      kubernetesAuthProvidersApi: {},
    }) as KubernetesApi;
  }

  it('serves the fixture installations with gs.fixtures outside production', async () => {
    const api = createKubernetesApi(true);

    expect(api).not.toBeInstanceOf(KubernetesClient);
    await expect(api.getClusters()).resolves.toEqual([
      expect.objectContaining({ name: 'meadow' }),
      expect.objectContaining({ name: 'fennel' }),
      expect.objectContaining({ name: 'tarragon' }),
    ]);
  });

  it('ignores gs.fixtures in production', () => {
    process.env.NODE_ENV = 'production';

    expect(createKubernetesApi(true)).toBeInstanceOf(KubernetesClient);
  });

  it('reads the clusters without gs.fixtures', () => {
    expect(createKubernetesApi(false)).toBeInstanceOf(KubernetesClient);
  });
});

describe('api:kubernetes-auth-providers', () => {
  const nodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = nodeEnv;
  });

  function createAuthProvidersApi(fixtures: boolean) {
    const { factory } = createExtensionTester(
      KubernetesAuthProvidersOverride,
    ).get(ApiBlueprint.dataRefs.factory);
    return factory({
      configApi: mockApis.config({ data: { gs: { fixtures } } }),
      microsoftAuthApi: {},
      googleAuthApi: {},
      gsAuthProvidersApi: {},
    }) as KubernetesAuthProvidersApi;
  }

  it('gives the guest a staff token with gs.fixtures outside production', async () => {
    const api = createAuthProvidersApi(true);

    expect(api).not.toBeInstanceOf(GSKubernetesAuthProviders);
    const { token } = await api.getCredentials('serviceAccount');
    const payload = JSON.parse(atob(token!.split('.')[1]));
    expect(payload.groups).toEqual(['fixture-giantswarm-staff']);
  });

  it('ignores gs.fixtures in production', () => {
    process.env.NODE_ENV = 'production';

    expect(createAuthProvidersApi(true)).toBeInstanceOf(
      GSKubernetesAuthProviders,
    );
  });

  it('resolves the providers without gs.fixtures', () => {
    expect(createAuthProvidersApi(false)).toBeInstanceOf(
      GSKubernetesAuthProviders,
    );
  });
});
