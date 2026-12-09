import { ApiBlueprint } from '@backstage/frontend-plugin-api';
import {
  createExtensionTester,
  mockApis,
} from '@backstage/frontend-test-utils';

import type { ClusterAccessStatusApi } from '@giantswarm/backstage-plugin-gs-react';
import {
  __resetInstallationsConfigForTests,
  setInstallationsConfig,
} from '@giantswarm/backstage-plugin-gs-react';
import { gsPlugin } from './plugin';

function createStatusApi(fixtures: boolean): ClusterAccessStatusApi {
  // The plugin's type does not carry its extension ids.
  const extension = gsPlugin.getExtension(
    'api:gs/cluster-access-status' as never,
  ) as unknown as ReturnType<typeof ApiBlueprint.make>;
  const { factory } = createExtensionTester(extension).get(
    ApiBlueprint.dataRefs.factory,
  );
  return factory({
    configApi: mockApis.config({ data: { gs: { fixtures } } }),
  }) as ClusterAccessStatusApi;
}

describe('api:gs/cluster-access-status', () => {
  const nodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = nodeEnv;
    __resetInstallationsConfigForTests();
  });

  it('reports the fixture installations healthy with gs.fixtures, and no other', () => {
    const api = createStatusApi(true);
    setInstallationsConfig([
      { name: 'meadow', pipeline: 'testing', authProvider: 'serviceAccount' },
      { name: 'tarragon', pipeline: 'testing', authProvider: 'serviceAccount' },
      { name: 'elsewhere', pipeline: 'testing', authProvider: 'oidc' },
    ]);

    expect(api.getSnapshot()).toEqual([
      expect.objectContaining({ installation: 'meadow', state: 'healthy' }),
      expect.objectContaining({ installation: 'tarragon', state: 'healthy' }),
    ]);
  });

  it.each([
    ['without gs.fixtures', false, 'test'],
    ['in production', true, 'production'],
  ])('records nothing on its own %s', (_, fixtures, env) => {
    process.env.NODE_ENV = env;
    const api = createStatusApi(fixtures);
    setInstallationsConfig([
      { name: 'meadow', pipeline: 'testing', authProvider: 'serviceAccount' },
    ]);

    expect(api.getSnapshot()).toEqual([]);
  });
});
