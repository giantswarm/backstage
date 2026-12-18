import { sha256Hex } from './sha256';

// Digests from `sha256sum`: the empty string, the FIPS 180-2 "abc" vector,
// lengths on both sides of a block's padding boundary (55, 56 and 64 bytes),
// and characters of more than one UTF-8 byte.
describe('sha256Hex', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    [
      'giantswarm-some-front-appended-namespace-release-with-a-long-name',
      '14f162b2aaec29da0db60f6ccf6c580b804d01f7bcbf0d2a4228ffd85b381306',
    ],
    [
      'x'.repeat(55),
      'd5e285683cd4efc02d021a5c62014694958901005d6f71e89e0989fac77e4072',
    ],
    [
      'x'.repeat(56),
      '04c26261370ee7541549d16dee320c723e3fd14671e66a099afe0a377c16888e',
    ],
    [
      'x'.repeat(64),
      '7ce100971f64e7001e8fe5a51973ecdfe1ced42befe7ee8d5fd6219506b5393c',
    ],
    [
      'ünïcödé',
      'b09ad3e278dfb341468394a32f732467e2245b4b2876c3e15e0aaf1aa5ac242a',
    ],
  ])('hashes %j', (text, digest) => {
    expect(sha256Hex(text)).toBe(digest);
  });
});
