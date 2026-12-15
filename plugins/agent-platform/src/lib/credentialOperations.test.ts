import { finishedWrite, KeyNotSavedError } from './credentialOperations';

describe('finishedWrite', () => {
  it('passes a finished write through', () => {
    const result = {
      kind: 'model' as const,
      name: 'helper',
      credentials: [
        { secret: 'helper-key', key: 'apiKey', state: 'present' as const },
      ],
    };
    expect(finishedWrite(result)).toBe(result);
  });

  it('refuses a write whose key was not saved', () => {
    expect(() => finishedWrite({ kind: 'model', pending: true })).toThrow(
      KeyNotSavedError,
    );
    expect(() => finishedWrite({ kind: 'model', pending: true })).toThrow(
      'The key was not saved, so nothing was written.',
    );
  });
});
