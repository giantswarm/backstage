import { createHash } from 'crypto';
import { sha256Hex } from './sha256';

describe('sha256Hex', () => {
  it.each([
    '',
    'abc',
    'giantswarm-some-front-appended-namespace-release-with-a-long-name',
    'x'.repeat(55),
    'x'.repeat(56),
    'x'.repeat(64),
    'ünïcödé',
  ])('hashes %j as Node does', text => {
    expect(sha256Hex(text)).toBe(
      createHash('sha256').update(text, 'utf8').digest('hex'),
    );
  });
});
