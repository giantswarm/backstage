import { ExternalUrlConsentManager } from './ExternalUrlConsentManager';

describe('ExternalUrlConsentManager', () => {
  it('opens nothing until the person accepts, then opens the serialized address', async () => {
    const openUrl = jest.fn();
    const manager = new ExternalUrlConsentManager(openUrl);

    const answered = manager.open({
      url: 'https://аpple.com/x',
      requester: 'miro',
    });
    expect(openUrl).not.toHaveBeenCalled();

    manager.answer(manager.current()!.id, 'accept');

    await expect(answered).resolves.toBe('accept');
    expect(openUrl).toHaveBeenCalledWith('https://xn--pple-43d.com/x', 'tab');
    expect(manager.current()).toBeUndefined();
  });

  it.each(['decline', 'cancel'] as const)(
    'opens nothing on %s',
    async answer => {
      const openUrl = jest.fn();
      const manager = new ExternalUrlConsentManager(openUrl);
      const answered = manager.open({
        url: 'https://example.com',
        requester: 'miro',
        target: 'page',
      });

      manager.answer(manager.current()!.id, answer);

      await expect(answered).resolves.toBe(answer);
      expect(openUrl).not.toHaveBeenCalled();
    },
  );

  it('never opens an address that is no web page, even on accept', async () => {
    const openUrl = jest.fn();
    const manager = new ExternalUrlConsentManager(openUrl);
    const answered = manager.open({
      // eslint-disable-next-line no-script-url
      url: 'javascript:alert(1)',
      requester: 'miro',
    });

    manager.answer(manager.current()!.id, 'accept');

    await expect(answered).resolves.toBe('cancel');
    expect(openUrl).not.toHaveBeenCalled();
  });

  it.each([
    ['the same requester', 'first server'],
    ['another requester', 'second server'],
  ])(
    'asks separately, in order, when %s opens the same address',
    async (_, requester) => {
      const openUrl = jest.fn();
      const manager = new ExternalUrlConsentManager(openUrl);
      const url = 'https://a.example';
      const secondAnswered = jest.fn();

      const first = manager.open({ url, requester: 'first server' });
      const second = manager.open({ url, requester });
      second.then(secondAnswered);

      expect(manager.current()?.requester).toBe('first server');
      manager.answer(manager.current()!.id, 'accept');
      await expect(first).resolves.toBe('accept');
      expect(secondAnswered).not.toHaveBeenCalled();
      expect(manager.current()).toMatchObject({ url, requester });

      manager.answer(manager.current()!.id, 'decline');
      await expect(second).resolves.toBe('decline');
      expect(openUrl).toHaveBeenCalledTimes(1);
      expect(manager.current()).toBeUndefined();
    },
  );

  it('answers retry on a waiting request with accept, opening nothing', async () => {
    const openUrl = jest.fn();
    const manager = new ExternalUrlConsentManager(openUrl);
    const first = manager.open({
      url: 'https://a.example',
      requester: 'a',
      target: 'popup',
    });
    const waiting = manager.open({
      url: 'https://a.example',
      requester: 'a',
      target: 'popup',
      waiting: true,
    });

    manager.answer(manager.current()!.id, 'accept');
    await expect(first).resolves.toBe('accept');
    expect(manager.current()?.waiting).toBe(true);

    manager.answer(manager.current()!.id, 'retry');
    await expect(waiting).resolves.toBe('accept');
    expect(openUrl).toHaveBeenCalledTimes(1);
  });

  it('answers retry on a request that is not waiting with cancel', async () => {
    const openUrl = jest.fn();
    const manager = new ExternalUrlConsentManager(openUrl);
    const answered = manager.open({ url: 'https://a.example', requester: 'a' });

    manager.answer(manager.current()!.id, 'retry');

    await expect(answered).resolves.toBe('cancel');
    expect(openUrl).not.toHaveBeenCalled();
  });
});
