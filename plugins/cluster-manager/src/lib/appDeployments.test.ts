import {
  deployableChartsOf,
  isPrerelease,
  isRegistryNotAllowed,
  namespaceProblem,
  offersAppDeployment,
  parseAppValues,
  releaseNameProblem,
  versionArgumentsOf,
  versionSettingsProblem,
  type VersionSettings,
} from './appDeployments';

const SETTINGS: VersionSettings = {
  version: '1.2.3',
  upgradePolicy: 'none',
  includePrereleases: false,
  range: '',
  semverFilter: '',
};

describe('deployableChartsOf', () => {
  const entity = (tags: string[], charts?: string) => ({
    metadata: {
      name: 'x',
      tags,
      annotations: (charts
        ? { 'giantswarm.io/helmcharts': charts }
        : {}) as Record<string, string>,
    },
  });

  it('names the charts of an entity tagged helmchart-deployable, each once', () => {
    expect(
      deployableChartsOf(
        entity(
          ['helmchart-deployable'],
          'gsoci.azurecr.io/charts/giantswarm/a, oci://gsoci.azurecr.io/charts/giantswarm/a,registry.example/b',
        ),
      ),
    ).toEqual([
      {
        ref: 'gsoci.azurecr.io/charts/giantswarm/a',
        url: 'oci://gsoci.azurecr.io/charts/giantswarm/a',
        registry: 'gsoci.azurecr.io',
        name: 'a',
      },
      {
        ref: 'registry.example/b',
        url: 'oci://registry.example/b',
        registry: 'registry.example',
        name: 'b',
      },
    ]);
  });

  it('names none without the tag or the annotation', () => {
    expect(deployableChartsOf(entity(['helmchart'], 'r.example/a'))).toEqual(
      [],
    );
    expect(deployableChartsOf(entity(['helmchart-deployable']))).toEqual([]);
  });
});

describe('versionArgumentsOf', () => {
  it('pins the version without automatic upgrades', () => {
    expect(versionArgumentsOf(SETTINGS)).toEqual({
      version: '1.2.3',
      upgradePolicy: 'none',
    });
  });

  it('sends a policy with its filter and pre-releases', () => {
    expect(
      versionArgumentsOf({
        ...SETTINGS,
        upgradePolicy: 'minor',
        semverFilter: '^1\\.',
        includePrereleases: true,
      }),
    ).toEqual({
      version: '1.2.3',
      upgradePolicy: 'minor',
      semverFilter: '^1\\.',
      includePrereleases: true,
    });
  });

  it('sends a range of the person’s own as custom, without a version', () => {
    expect(
      versionArgumentsOf({ ...SETTINGS, range: ' >=1.0.0 <2.0.0 ' }),
    ).toEqual({ upgradePolicy: 'custom', range: '>=1.0.0 <2.0.0' });
  });
});

describe('versionSettingsProblem', () => {
  it('asks for a version, and refuses a filter on a pinned version or one that is no expression', () => {
    expect(versionSettingsProblem({ ...SETTINGS, version: '' })).toMatch(
      /Choose a version/,
    );
    expect(versionSettingsProblem({ ...SETTINGS, semverFilter: 'x' })).toMatch(
      /automatic upgrades/,
    );
    expect(
      versionSettingsProblem({
        ...SETTINGS,
        upgradePolicy: 'patch',
        semverFilter: '(',
      }),
    ).toMatch(/no regular expression/);
    expect(
      versionSettingsProblem({ ...SETTINGS, upgradePolicy: 'patch' }),
    ).toBeUndefined();
  });
});

describe('parseAppValues', () => {
  it('takes a mapping, nothing for empty text, and says why otherwise', () => {
    expect(parseAppValues('a: 1')).toEqual({ values: { a: 1 } });
    expect(parseAppValues('  ')).toEqual({});
    expect(parseAppValues('# only a comment')).toEqual({});
    expect(parseAppValues('- a').problem).toMatch(/mapping/);
    expect(parseAppValues('a: [1').problem).toBeDefined();
  });
});

describe('names', () => {
  it('checks release names and namespaces as DNS labels', () => {
    expect(releaseNameProblem('wc1-loki')).toBeUndefined();
    expect(releaseNameProblem('Loki')).toBeDefined();
    expect(releaseNameProblem('a'.repeat(54))).toBeDefined();
    expect(namespaceProblem('monitoring')).toBeUndefined();
    expect(namespaceProblem('-x')).toBeDefined();
  });
});

describe('the rest', () => {
  it('tells pre-releases, allow list refusals and app deployment support', () => {
    expect(isPrerelease('1.0.0-rc.1')).toBe(true);
    expect(isPrerelease('1.0.0')).toBe(false);
    expect(
      isRegistryNotAllowed(new Error('registry x is not on the allow list')),
    ).toBe(true);
    expect(offersAppDeployment({ tools: ['deploy_app'] })).toBe(false);
    expect(
      offersAppDeployment({ tools: ['deploy_app', 'list_chart_versions'] }),
    ).toBe(true);
    expect(offersAppDeployment(undefined)).toBe(false);
  });
});
