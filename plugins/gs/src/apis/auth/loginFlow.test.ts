import { isPopupBlocked, prefersRedirectLogin } from './loginFlow';

describe('prefersRedirectLogin', () => {
  const originalMatchMedia = window.matchMedia;

  function mockDevice(options: {
    userAgent?: string;
    mobileHint?: boolean;
    coarsePointer?: boolean;
  }) {
    jest
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue(
        options.userAgent ??
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      );
    Object.defineProperty(navigator, 'userAgentData', {
      configurable: true,
      value:
        options.mobileHint === undefined
          ? undefined
          : { mobile: options.mobileHint },
    });
    window.matchMedia = jest.fn().mockReturnValue({
      matches: options.coarsePointer ?? false,
    });
  }

  afterEach(() => {
    jest.restoreAllMocks();
    delete (navigator as { userAgentData?: unknown }).userAgentData;
    window.matchMedia = originalMatchMedia;
  });

  it('keeps the popup on a desktop', () => {
    mockDevice({ mobileHint: false });
    expect(prefersRedirectLogin()).toBe(false);
  });

  it('redirects when the browser says it is mobile', () => {
    mockDevice({ mobileHint: true });
    expect(prefersRedirectLogin()).toBe(true);
  });

  it('redirects on a touch-first device with a desktop user agent (iPadOS)', () => {
    mockDevice({ coarsePointer: true });
    expect(prefersRedirectLogin()).toBe(true);
    expect(window.matchMedia).toHaveBeenCalledWith('(pointer: coarse)');
  });

  it.each([
    [
      'iOS Safari',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    ],
    [
      'Android Chrome',
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    ],
  ])('redirects on %s', (_, userAgent) => {
    mockDevice({ userAgent });
    expect(prefersRedirectLogin()).toBe(true);
  });

  it('keeps the popup when the browser has no matchMedia', () => {
    mockDevice({});
    window.matchMedia = undefined as unknown as typeof window.matchMedia;
    expect(prefersRedirectLogin()).toBe(false);
  });
});

describe('isPopupBlocked', () => {
  function named(name: string) {
    const error = new Error('x');
    error.name = name;
    return error;
  }

  it('is true for a popup the browser refused to open', () => {
    expect(isPopupBlocked(named('PopupRejectedError'))).toBe(true);
  });

  it('is false for a popup the person closed', () => {
    expect(isPopupBlocked(named('PopupClosedError'))).toBe(false);
  });

  it('is false for anything else', () => {
    expect(isPopupBlocked(new Error('boom'))).toBe(false);
    expect(isPopupBlocked(undefined)).toBe(false);
  });
});
