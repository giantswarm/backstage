import { manifestsYaml } from './ManifestDocument';

describe('manifestsYaml', () => {
  it('joins the manifests into one multi-document YAML', () => {
    expect(
      manifestsYaml([
        { kind: 'ConfigMap', metadata: { name: 'a' } },
        { kind: 'HelmRelease', metadata: { name: 'b' } },
      ]),
    ).toBe(
      'kind: ConfigMap\nmetadata:\n  name: a\n---\nkind: HelmRelease\nmetadata:\n  name: b\n',
    );
  });
});
