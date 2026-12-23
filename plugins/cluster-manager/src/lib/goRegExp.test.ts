import { goRegExp } from './goRegExp';

describe('goRegExp', () => {
  // What Go's regexp answers for each.
  it.each<[string, string, boolean]>([
    ['^\\p{L}+$', 'abcä', true],
    ['^\\pL+$', 'a1', false],
    ['^\\p{Greek}+$', 'λ', true],
    ['^\\P{L}+$', '12', true],
    ['\\Aabc\\z', 'abc', true],
    ['\\Aabc\\z', 'abcd', false],
    ['^[[:alpha:]_]+$', 'a_b', true],
    ['^[[:alpha:]]+$', 'a1', false],
    ['^[a-z\\-\\_]+$', 'a-_', true],
    ['^[]a]+$', ']a', true],
    ['^[^]]$', ']', false],
    ['^a\\-b\\/c\\@$', 'a-b/c@', true],
    ['^\\s$', '\u00a0', false],
    ['^[\\s]$', '\t', true],
    ['^\\S$', '\u00a0', true],
    ['^.$', '😀', true],
    ['^.$', '\r', true],
    ['^{a}$', '{a}', true],
    ['^a{2,3}$', 'aaa', true],
    ['^\\x{1F600}\\x41$', '😀A', true],
    ['^(?P<x>a)(?:b)$', 'ab', true],
    ['(?i)^AbC$', 'aBc', true],
  ])('%s on %j: %s', (pattern, text, matches) => {
    expect(goRegExp(pattern)?.test(text)).toBe(matches);
  });

  it.each(['\\Qa.b\\E', 'a(?i)b', '[[:^alpha:]]', '(?s).', '\\141', '[\\S]'])(
    'does not guess %s',
    pattern => {
      expect(goRegExp(pattern)).toBeUndefined();
    },
  );
});
