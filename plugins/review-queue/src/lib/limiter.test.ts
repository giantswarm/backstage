import { createLimiter } from './limiter';

describe('createLimiter', () => {
  it('rejects a task that throws at once, and frees its turn', async () => {
    const limit = createLimiter(1);
    let release!: () => void;
    const first = limit(
      () =>
        new Promise<void>(resolve => {
          release = resolve;
        }),
    );
    // Queued behind the first, then throws when its turn comes, as a read
    // whose query was cancelled while it waited does.
    const thrown = limit(() => {
      throw new Error('aborted');
    });
    const third = limit(async () => 'ran');

    release();
    await first;
    await expect(thrown).rejects.toThrow('aborted');
    await expect(third).resolves.toBe('ran');
  });

  it('rejects a task that throws when it starts at once', async () => {
    const limit = createLimiter(1);
    await expect(
      limit(() => {
        throw new Error('aborted');
      }),
    ).rejects.toThrow('aborted');
    await expect(limit(async () => 'ran')).resolves.toBe('ran');
  });
});
