import { setFixtureScenarioForTests } from '@giantswarm/backstage-plugin-gs-common/fixtures';
import { musterFixtureApi } from '../apis/fixtures/MusterFixtureApi';
import {
  connectorSpecOf,
  getConnectorManagerConnector,
  pullRequestOf,
  SET_CONNECTOR_APPROVAL_TOOL,
} from './connectorManager';

describe('connector-manager in fixture mode', () => {
  afterEach(() => setFixtureScenarioForTests(undefined));

  it('accepts a current etag and rejects stale ones', async () => {
    const api = musterFixtureApi([]);
    const installation = 'meadow';
    const location = { name: 'moss-aster' };
    const read = () =>
      getConnectorManagerConnector(api, location, installation);
    const { etag } = await read();
    const save = (rule: string) =>
      api.callTool(
        SET_CONNECTOR_APPROVAL_TOOL,
        { ...location, approval: { rule }, etag },
        installation,
      );

    await save('Block');
    await expect(save('Ask')).rejects.toThrow(/^conflict: /);
    const current = await read();
    expect(current.spec?.approval?.rule).toBe('Block');
    expect(current.etag).not.toBe(etag);
  });
});

describe('connectorSpecOf', () => {
  it("keeps the spec fields of muster's flat definition, without what connector-manager does not take", () => {
    expect(
      connectorSpecOf({
        name: 'jira',
        displayName: 'Jira',
        tags: ['ops'],
        clientCredentials: { clientId: 'id', clientSecret: 'secret' },
        preset: 'recommended',
        approval: { rule: 'Ask' },
        type: 'streamable-http',
        url: 'https://jira.example.com/mcp',
        requestMeta: {},
      }),
    ).toEqual({
      type: 'streamable-http',
      url: 'https://jira.example.com/mcp',
      requestMeta: {},
    });
  });
});

describe('pullRequestOf', () => {
  const commit = { pullRequest: 'https://github.com/example/config/pull/7' };

  it('is the pull request a commit opened', () => {
    expect(pullRequestOf({ mode: 'commit', dryRun: false, commit })).toBe(
      commit.pullRequest,
    );
  });

  it.each([
    ['an applied write', { mode: 'apply' as const, dryRun: false }],
    [
      'a dry run in mode commit',
      { mode: 'commit' as const, dryRun: true, commit },
    ],
    [
      'a commit git already held',
      { mode: 'commit' as const, dryRun: false, commit: {} },
    ],
  ])('is none for %s', (_case, result) => {
    expect(pullRequestOf(result)).toBeUndefined();
  });
});
