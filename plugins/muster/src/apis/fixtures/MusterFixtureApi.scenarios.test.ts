import { setFixtureScenarioForTests } from '@giantswarm/backstage-plugin-gs-common/fixtures';
import {
  isMusterTokenMintError,
  musterSignInRequiredOf,
  musterUnauthorizedInfoOf,
} from '@giantswarm/backstage-plugin-muster-react';
import { musterFixtureApi } from './MusterFixtureApi';

describe('musterFixtureApi in the fixture scenarios', () => {
  const servers = [
    { server: 'agent-manager', tools: { get_info: async () => ({}) } },
  ];

  afterEach(() => {
    setFixtureScenarioForTests(undefined);
  });

  it('names pending session connectors in list and filter answers, outside filters and pages', async () => {
    setFixtureScenarioForTests('base');
    const api = musterFixtureApi(servers);
    const listed = await api.listTools('meadow');
    expect(listed.connecting?.length).toBeGreaterThan(0);
    const filtered = await api.filterTools({
      installation: 'meadow',
      pattern: 'no-match-*',
      limit: 1,
    });
    expect(filtered.tools).toEqual([]);
    expect(filtered.connecting).toEqual(listed.connecting);
    const runtimes = await api.listServers('meadow');
    expect(
      runtimes.mcpServers?.some(server =>
        listed.connecting?.includes(server.key ?? server.name),
      ),
    ).toBe(true);
    for (const name of listed.connecting ?? []) {
      expect(listed.tools?.some(tool => tool.server === name)).toBe(false);
    }
  });

  it('fails every call in error, in muster’s own words', async () => {
    setFixtureScenarioForTests('error');
    const api = musterFixtureApi(servers);

    // muster-backend's own list answers, so the pages go on to the musters.
    await expect(api.listInstallations()).resolves.toEqual({
      installations: expect.arrayContaining([
        expect.objectContaining({ name: 'meadow' }),
      ]),
    });

    // meadow: muster's 401, a sign-in to the tool's server for a tool call.
    const toolCall = await api
      .callTool('x_agent-manager_get_info', {}, 'meadow')
      .catch(e => e);
    expect(musterSignInRequiredOf(toolCall)).toEqual({
      server: 'agent-manager',
      installation: 'meadow',
    });
    const read = await api.listServers('meadow').catch(e => e);
    expect(musterUnauthorizedInfoOf(read)).toEqual(
      expect.objectContaining({ reason: 'token_rejected' }),
    );
    await expect(api.getAuthStatus('meadow')).rejects.toMatchObject({
      status: 401,
    });

    // fennel: the person is signed out.
    const signedOut = await api
      .filterTools({ installation: 'fennel' })
      .catch(e => e);
    expect(isMusterTokenMintError(signedOut)).toBe(true);
    expect(signedOut.reason).toBe('session-expired');
    await expect(api.listConnectorNames('fennel')).rejects.toBeTruthy();

    // tarragon: not reachable, as always: its reads fail with a 503, its
    // background reads answer `unavailable`.
    await expect(api.listServers('tarragon')).rejects.toMatchObject({
      status: 503,
    });
    await expect(api.getServerInfo('tarragon')).resolves.toEqual({
      unavailable: true,
    });
    await expect(api.listConnectorNames('tarragon')).resolves.toEqual({
      servers: [],
      unavailable: true,
    });
    await expect(api.getAuthStatus('tarragon')).resolves.toMatchObject({
      unavailable: true,
    });

    // As the real client: signIn reports, never throws; authHeaders only
    // resolves a token, which only the signed-out installation lacks.
    await expect(api.signIn('meadow')).resolves.toBe(false);
    await expect(api.signIn('fennel')).resolves.toBe(false);
    await expect(api.authHeaders('meadow')).resolves.toEqual({});
    await expect(api.authHeaders('tarragon')).resolves.toEqual({});
    await expect(api.authHeaders('fennel')).rejects.toMatchObject({
      reason: 'session-expired',
    });
  });

  it('never answers in loading', async () => {
    setFixtureScenarioForTests('loading');
    const api = musterFixtureApi(servers);
    const settled = jest.fn();
    api.listInstallations().then(settled, settled);
    api.listServers('meadow').then(settled, settled);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(settled).not.toHaveBeenCalled();
  });

  it('serves the scenario’s data set', async () => {
    setFixtureScenarioForTests('empty');
    const empty = await musterFixtureApi(servers).listServers('meadow');
    // Only the servers behind muster: the data set has no connectors.
    expect((empty.mcpServers ?? []).map(s => s.name)).toEqual([
      'connector-manager',
      'agent-manager',
    ]);

    setFixtureScenarioForTests('many');
    const many = await musterFixtureApi(servers).listServers('meadow');
    expect(many.mcpServers?.length).toBeGreaterThan(100);
  });
});
