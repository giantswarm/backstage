import { act, renderHook } from '@testing-library/react';

type InstallModule = typeof import('./installApp');

/**
 * The prompt lives in module state (the browser sends it once per load), so
 * every test takes a fresh copy of the module.
 */
function freshModule(): InstallModule {
  // The hooks must run on the React the test renders with, not a second copy
  // the isolated registry would load.
  const react = jest.requireActual('react');
  let module: InstallModule | undefined;
  jest.isolateModules(() => {
    jest.doMock('react', () => react);
    module = require('./installApp');
  });
  return module!;
}

function promptEvent(outcome: 'accepted' | 'dismissed' = 'accepted') {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  return Object.assign(event, {
    prompt: jest.fn().mockResolvedValue(undefined),
    userChoice: Promise.resolve({ outcome }),
  });
}

const userAgent = navigator.userAgent;

function setUserAgent(value: string) {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value,
  });
}

let standalone = false;
beforeEach(() => {
  standalone = false;
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: query === '(display-mode: standalone)' && standalone,
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
  }));
});

afterEach(() => {
  setUserAgent(userAgent);
});

describe('captureInstallPrompt and useInstallApp', () => {
  it('holds the browser’s prompt back and offers it', () => {
    const { captureInstallPrompt, useInstallApp } = freshModule();
    captureInstallPrompt();
    const { result } = renderHook(() => useInstallApp());
    expect(result.current.method).toBe('none');

    const event = promptEvent();
    act(() => {
      window.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(result.current.method).toBe('prompt');
  });

  it('opens the prompt once: accepted, it is used up', async () => {
    const { captureInstallPrompt, useInstallApp } = freshModule();
    captureInstallPrompt();
    const event = promptEvent('accepted');
    window.dispatchEvent(event);
    const { result } = renderHook(() => useInstallApp());

    let accepted = false;
    await act(async () => {
      accepted = await result.current.install();
    });

    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(accepted).toBe(true);
    expect(result.current.method).toBe('none');
  });

  it('reports a dismissed prompt, and uses it up too', async () => {
    const { captureInstallPrompt, useInstallApp } = freshModule();
    captureInstallPrompt();
    window.dispatchEvent(promptEvent('dismissed'));
    const { result } = renderHook(() => useInstallApp());

    let accepted = true;
    await act(async () => {
      accepted = await result.current.install();
    });

    expect(accepted).toBe(false);
    expect(result.current.method).toBe('none');
  });

  it('forgets the prompt once the app is installed', () => {
    const { captureInstallPrompt, useInstallApp } = freshModule();
    captureInstallPrompt();
    window.dispatchEvent(promptEvent());
    const { result } = renderHook(() => useInstallApp());
    expect(result.current.method).toBe('prompt');

    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });

    expect(result.current.method).toBe('none');
  });

  it('listens once however often it is called', () => {
    const { captureInstallPrompt } = freshModule();
    const add = jest.spyOn(window, 'addEventListener');

    captureInstallPrompt();
    captureInstallPrompt();

    expect(
      add.mock.calls.filter(([type]) => type === 'beforeinstallprompt'),
    ).toHaveLength(1);
    add.mockRestore();
  });

  it('resolves false without a prompt to open', async () => {
    const { useInstallApp } = freshModule();
    const { result } = renderHook(() => useInstallApp());

    await expect(result.current.install()).resolves.toBe(false);
  });

  it('points iOS to the Share sheet', () => {
    setUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
    );
    const { useInstallApp } = freshModule();
    const { result } = renderHook(() => useInstallApp());

    expect(result.current.method).toBe('share-sheet');
  });

  it('offers nothing when it runs as the installed app', () => {
    standalone = true;
    const { captureInstallPrompt, useInstallApp } = freshModule();
    captureInstallPrompt();
    window.dispatchEvent(promptEvent());
    const { result } = renderHook(() => useInstallApp());

    expect(result.current.method).toBe('none');
  });
});
