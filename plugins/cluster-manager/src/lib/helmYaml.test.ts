import { loadHelmYaml, SelfReferenceError, yamlErrorPlace } from './helmYaml';

describe('loadHelmYaml', () => {
  // What cluster-manager's reader (sigs.k8s.io/yaml v1.6.0) gives for each.
  it.each<[string, unknown]>([
    ['0644', 420],
    ['-0644', -420],
    ['no', false],
    ['On', true],
    ['y', true],
    ['2001-01-01', '2001-01-01'],
    ['2001-01-01T10:00:00Z', '2001-01-01T10:00:00Z'],
    ['0o17', 15],
    ['1:30', '1:30'],
    ['190:20:30.15', '190:20:30.15'],
    ['1_000', 1000],
    ['1_0.5', 10.5],
    ['.5', 0.5],
    ['1.', 1],
    ['1e3', 1000],
    ['1.5E+2', 150],
    ['08', 8],
    ['0x1F', 31],
    ['0b11', 3],
    ['~', null],
    ['1.2.3', '1.2.3'],
    ['100m', '100m'],
    ['"0644"', '0644'],
  ])('reads %s as Helm does', (written, read) => {
    expect(loadHelmYaml(`a: ${written}`)).toEqual({ a: read });
  });

  it.each(['a: &x\n  b: *x', 'a: &x [1, *x]', 'a: &x\n  b: [{ c: *x }]'])(
    'refuses an anchor that refers to itself: %j',
    text => {
      expect(() => loadHelmYaml(text)).toThrow(SelfReferenceError);
    },
  );

  it('takes an anchor used more than once', () => {
    expect(loadHelmYaml('a: &x { b: 1 }\nc: [*x, *x]')).toEqual({
      a: { b: 1 },
      c: [{ b: 1 }, { b: 1 }],
    });
  });

  it('merges << keys', () => {
    expect(
      loadHelmYaml('base: &b { cpu: 1 }\nworker:\n  <<: *b\n  memory: 2'),
    ).toEqual({ base: { cpu: 1 }, worker: { cpu: 1, memory: 2 } });
  });

  it('gives the place of an error without the text', () => {
    let error: unknown;
    try {
      loadHelmYaml('a: 1\nb: *hunter2');
    } catch (e) {
      error = e;
    }
    expect((error as Error).message).toContain('hunter2');
    expect(yamlErrorPlace(error)).toBe(' at line 2, column 5');
  });
});
