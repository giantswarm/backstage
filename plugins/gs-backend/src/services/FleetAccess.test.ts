import { mockCredentials, mockServices } from '@backstage/backend-test-utils';
import { FleetAccessResponse } from '@giantswarm/backstage-plugin-gs-common';
import { FleetAccessService } from './FleetAccess';
import { Cluster, Mint, backend, reader } from './__testUtils__/fleet';

const user = mockCredentials.user('user:default/someone');

function service(
  installations: Record<string, Record<string, string>>,
  auth = mockServices.auth(),
) {
  return new FleetAccessService({
    reader: reader(installations, undefined, auth),
    logger: mockServices.logger.mock(),
  });
}

/** Reads until no installation is `connecting`. */
async function settled(
  fleetAccess: FleetAccessService,
  credentials = user,
): Promise<FleetAccessResponse> {
  for (;;) {
    const answer = fleetAccess.read(credentials, 'subject');
    if (
      Object.values(answer.installations).every(
        access => access.state !== 'connecting',
      )
    ) {
      return answer;
    }
    await new Promise(resolve => setTimeout(resolve, 0));
  }
}

describe('FleetAccessService', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  function useFleet(fleet: Record<string, Cluster>, mint?: Mint) {
    const fetch = backend(fleet, mint);
    global.fetch = fetch as typeof global.fetch;
    return fetch;
  }

  it('answers connecting at once, then each installation’s access', async () => {
    useFleet({ main: { version: 'v1.35.8' }, other: { version: 'v1.34.7' } });
    const fleetAccess = service({ main: {}, other: {} });

    expect(fleetAccess.read(user, 'subject')).toEqual({
      installations: {
        main: { state: 'connecting' },
        other: { state: 'connecting' },
      },
      readInBrowser: [],
    });
    expect(await settled(fleetAccess)).toEqual({
      installations: {
        main: { state: 'healthy' },
        other: { state: 'healthy' },
      },
      readInBrowser: [],
    });
  });

  it('checks each installation with one exchange and one /version', async () => {
    const fetch = useFleet({
      main: { version: 'v1.35.8' },
      other: { version: 'v1.34.7' },
    });
    const fleetAccess = service({ main: {}, other: {} });

    await settled(fleetAccess);

    expect(fetch.mock.calls.map(([url]) => String(url)).sort()).toEqual([
      'http://auth/cluster-token/other',
      'http://kubernetes/proxy/version',
      'http://kubernetes/proxy/version',
    ]);
  });

  it('serves a person’s answer again without asking, but not another person’s', async () => {
    const fetch = useFleet({ main: { version: 'v1.35.8' } });
    const fleetAccess = service({ main: {} });

    await settled(fleetAccess);
    const calls = fetch.mock.calls.length;
    expect(fleetAccess.read(user, 'subject').installations.main).toEqual({
      state: 'healthy',
    });
    expect(fetch.mock.calls.length).toBe(calls);

    const another = mockCredentials.user('user:default/another');
    expect(fleetAccess.read(another, 'subject').installations.main).toEqual({
      state: 'connecting',
    });
    await settled(fleetAccess, another);
    expect(fetch.mock.calls.length).toBeGreaterThan(calls);
  });

  it.each<[string, Cluster, Mint | undefined, unknown]>([
    [
      'a rejected session',
      { version: 'v1.35.8' },
      { status: 502, reason: 'subject_invalid' },
      { state: 'session-expired', reason: 'Not signed in' },
    ],
    [
      'a broker that is down',
      { version: 'v1.35.8' },
      'down',
      { state: 'degraded', reason: 'Token broker unavailable' },
    ],
    [
      'an API server that answers 503',
      { version: 503 },
      undefined,
      { state: 'degraded', reason: 'HTTP 503' },
    ],
    [
      'an API server that does not answer in time',
      { version: 'hang' },
      undefined,
      { state: 'degraded', reason: 'Timed out' },
    ],
  ])('names %s', async (_, cluster, mint, access) => {
    useFleet({ main: { version: 'v1.35.8' }, other: cluster }, mint);
    const fleetAccess = service({ main: {}, other: {} });

    const { installations } = await settled(fleetAccess);

    expect(installations.other).toEqual(access);
    expect(installations.main).toEqual({ state: 'healthy' });
  });

  it('leaves to the browser what only the browser can check as the person', async () => {
    useFleet({ main: { version: 'v1.35.8' } });
    const fleetAccess = service({
      main: {},
      popup: { clusterTokenAudience: '' },
      remote: { backendUrl: 'https://remote.example' },
    });

    const answer = await settled(fleetAccess);

    expect(Object.keys(answer.installations)).toEqual(['main']);
    expect(answer.readInBrowser).toEqual(['popup', 'remote']);
  });

  it('reports a fault of this backend as degraded instead of waiting forever', async () => {
    useFleet({ main: { version: 'v1.35.8' } });
    const auth = mockServices.auth();
    const fleetAccess = service(
      { main: {} },
      {
        ...auth,
        getPluginRequestToken: jest
          .fn()
          .mockRejectedValue(new Error('auth down')),
      },
    );

    const { installations } = await settled(fleetAccess);

    expect(installations.main).toEqual({
      state: 'degraded',
      reason: 'Read failed',
    });
  });
});
