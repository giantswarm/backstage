import { createSecretRedacter } from './secretRedacter';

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
});
