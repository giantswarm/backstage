import {
  checkAppValues,
  deployableChartsOf,
  isPrerelease,
  isRegistryNotAllowed,
  namespaceProblem,
  offersAppDeployment,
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
  it('asks for a version, and refuses a filter on a pinned version', () => {
    expect(versionSettingsProblem({ ...SETTINGS, version: '' })).toMatch(
      /Choose a version/,
    );
    expect(versionSettingsProblem({ ...SETTINGS, semverFilter: 'x' })).toMatch(
      /automatic upgrades/,
    );
    // Go's RE2 has flags JavaScript refuses: the dry run judges the filter.
    expect(
      versionSettingsProblem({
        ...SETTINGS,
        upgradePolicy: 'patch',
        semverFilter: '(?i)^1\\.4\\.',
      }),
    ).toBeUndefined();
    expect(
      versionSettingsProblem({ ...SETTINGS, upgradePolicy: 'patch' }),
    ).toBeUndefined();
  });
});

describe('checkAppValues', () => {
  it.each([
    ['an octal number', 'defaultMode: 0644'],
    ['a YAML 1.1 boolean', 'enabled: no'],
    ['a merge key', 'base: &base { a: 1 }\nother:\n  <<: *base\n  b: 2'],
    ['comments', '# why\na: 1 # one\n'],
  ])('keeps the text as written: %s', (_, text) => {
    expect(checkAppValues(text).values).toBe(text);
  });

  it('takes a mapping, nothing for empty text, and says why otherwise', () => {
    expect(checkAppValues('  ')).toEqual({ parsed: {} });
    expect(checkAppValues('# only a comment')).toEqual({ parsed: {} });
    // YAML all the same, so it is not called invalid.
    expect(checkAppValues('- a').problem).toBe(
      'The values must be a mapping (key: value).',
    );
    expect(checkAppValues('a: [1').problem).toMatch(/no valid YAML/);
  });

  it('never quotes secret values in a problem', () => {
    expect(
      checkAppValues('user: a\npassword: *hunter2', { secret: true }).problem,
    ).toBe('The secret values are no valid YAML at line 2, column 12.');
    expect(checkAppValues('hunter2', { secret: true }).problem).toBe(
      'The secret values must be a mapping (key: value).',
    );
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
