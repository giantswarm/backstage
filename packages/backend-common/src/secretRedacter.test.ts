import { format } from 'winston';
import { createSecretRedacter, redactingFormat } from './secretRedacter';

describe('createSecretRedacter', () => {
  it('leaves values untouched while it knows no secret', () => {
    const value = { message: 'nothing to hide' };
    expect(createSecretRedacter().redact(value)).toBe(value);
  });

  it('replaces secrets in nested strings without changing the original', () => {
    const redacter = createSecretRedacter();
    redacter.add(['s3cr3t-token']);
    const original = {
      message: 'failed with s3cr3t-token',
      list: ['s3cr3t-token', 1, null, true],
      nested: { deeper: { value: 'Bearer s3cr3t-token' } },
    };

    expect(redacter.redact(original)).toEqual({
      message: 'failed with ***',
      list: ['***', 1, null, true],
      nested: { deeper: { value: 'Bearer ***' } },
    });
    expect(original.nested.deeper.value).toBe('Bearer s3cr3t-token');
  });

  it('turns an error and its causes into redacted plain objects', () => {
    const redacter = createSecretRedacter();
    redacter.add(['s3cr3t-token']);
    const error = new Error('outer s3cr3t-token', {
      cause: new Error('inner s3cr3t-token'),
    });

    const redacted = redacter.redact({ error }).error as any;
    expect(redacted.message).toBe('outer ***');
    expect(redacted.stack).not.toContain('s3cr3t-token');
    expect(redacted.cause.message).toBe('inner ***');
  });

  it('keeps cycles without recursing forever', () => {
    const redacter = createSecretRedacter();
    redacter.add(['s3cr3t-token']);
    const value: any = { message: 's3cr3t-token' };
    value.self = value;

    const redacted = redacter.redact(value);
    expect(redacted.message).toBe('***');
    expect(redacted.self).toBe(redacted);
  });

  it('skips secrets of one character, as the logger does', () => {
    const redacter = createSecretRedacter();
    redacter.add(['a', ' ']);
    expect(redacter.redact('a b')).toBe('a b');
  });

  it.each([
    ['the shorter first', ['abc123', 'abc123-xyz']],
    ['the longer first', ['abc123-xyz', 'abc123']],
  ])('redacts the whole of overlapping secrets added %s', (_, secrets) => {
    const redacter = createSecretRedacter();
    redacter.add(secrets);
    expect(redacter.redactString('a abc123-xyz b abc123 c')).toBe(
      'a *** b *** c',
    );
  });

  it('redacts the whole of a longer secret a config change adds later', () => {
    const redacter = createSecretRedacter();
    redacter.add(['abc123']);
    redacter.add(['abc123-xyz']);
    expect(redacter.redactString('abc123-xyz')).toBe('***');
  });

  it('redacts secrets in object keys', () => {
    const redacter = createSecretRedacter();
    redacter.add(['s3cr3t-token']);
    expect(
      redacter.redact({
        'https://example.com/?token=s3cr3t-token': 'failed',
        headers: { 's3cr3t-token': true },
      }),
    ).toEqual({
      'https://example.com/?token=***': 'failed',
      headers: { '***': true },
    });
  });

  it('redacts secrets with regular expression characters as text', () => {
    const redacter = createSecretRedacter();
    redacter.add(['a.b*c', '(x|y)']);
    expect(redacter.redactString('a.b*c axbbc (x|y) x')).toBe(
      '*** axbbc *** x',
    );
  });
});

describe('redactingFormat', () => {
  it('redacts the formatted line with the same secrets', () => {
    const redacter = createSecretRedacter();
    const logFormat = redactingFormat(format.json(), redacter);
    redacter.add(['abc123', 'abc123-xyz']);

    const info = logFormat.transform({
      level: 'warn',
      message: 'token abc123-xyz',
      [Symbol.for('level')]: 'warn',
    });
    expect(info[Symbol.for('message')]).toBe(
      '{"level":"warn","message":"token ***"}',
    );
  });
});
