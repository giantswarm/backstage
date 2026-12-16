import { setFixtureScenarioForTests } from '@giantswarm/backstage-plugin-gs-common/fixtures';
import { musterFixtureApi } from '../apis/fixtures/MusterFixtureApi';
import {
  getManagedConnector,
  SET_CONNECTOR_APPROVAL_TOOL,
} from './connectorManager';

describe('connector-manager in fixture mode', () => {
  afterEach(() => setFixtureScenarioForTests(undefined));

  it('accepts a current etag and rejects stale ones', async () => {
    const api = musterFixtureApi([]);
    const installation = 'meadow';
    const place = { name: 'moss-aster' };
    const read = () => getManagedConnector(api, place, installation);
    const { etag } = await read();
    const save = (rule: string) =>
      api.callTool(
        SET_CONNECTOR_APPROVAL_TOOL,
        { ...place, approval: { rule }, etag },
        installation,
      );

    await save('Block');
    await expect(save('Ask')).rejects.toThrow(/^conflict: /);
    const current = await read();
    expect(current.spec?.approval?.rule).toBe('Block');
    expect(current.etag).not.toBe(etag);
  });
});
