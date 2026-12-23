import { shownDefaults } from './chartDefaults';

describe('shownDefaults', () => {
  it('reads values as Helm does', () => {
    expect(shownDefaults('mode: 0644\non: no\nday: 2026-01-02')).toEqual({
      mode: 420,
      true: false,
      day: '2026-01-02',
    });
    expect(shownDefaults('# nothing\n')).toEqual({});
  });

  it.each([
    ['no file', undefined],
    ['no YAML', 'a: b: c'],
    ['no mapping', '- a'],
    ['an anchor inside itself', 'a: &x\n  b: *x'],
    [
      'aliases that write out to too much',
      `l0: &l0 [x, x]\n${Array.from(
        { length: 30 },
        (_, i) => `l${i + 1}: &l${i + 1} [*l${i}, *l${i}]`,
      ).join('\n')}`,
    ],
  ])('has none for %s', (_, text) => {
    expect(shownDefaults(text)).toEqual({});
  });
});
