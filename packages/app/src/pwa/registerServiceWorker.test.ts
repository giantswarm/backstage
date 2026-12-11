import { registerServiceWorker } from './registerServiceWorker';

const env = process.env;
let register: jest.Mock;
let readyState: DocumentReadyState;

function setSecureContext(secure: boolean) {
  Object.defineProperty(window, 'isSecureContext', {
    configurable: true,
    value: secure,
  });
}

beforeEach(() => {
  process.env = { ...env, NODE_ENV: 'production' };
  register = jest.fn().mockResolvedValue({});
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { register },
  });
  setSecureContext(true);
  readyState = 'complete';
  jest
    .spyOn(document, 'readyState', 'get')
    .mockImplementation(() => readyState);
  document.head.innerHTML =
    '<link rel="manifest" href="https://portal.example.com/manifest.json">';
});

afterEach(() => {
  process.env = env;
  jest.restoreAllMocks();
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  document.head.innerHTML = '';
});

describe('registerServiceWorker', () => {
  it('registers the worker beside the manifest, scoped to its folder', () => {
    registerServiceWorker();

    expect(register).toHaveBeenCalledWith('https://portal.example.com/sw.js', {
      scope: '/',
    });
  });

  it('follows a portal served under a path prefix', () => {
    document.head.innerHTML =
      '<link rel="manifest" href="https://example.com/portal/manifest.json">';

    registerServiceWorker();

    expect(register).toHaveBeenCalledWith('https://example.com/portal/sw.js', {
      scope: '/portal/',
    });
  });

  it('waits for the page’s own load', () => {
    readyState = 'loading';

    registerServiceWorker();
    expect(register).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('load'));
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('does nothing outside a production build', () => {
    process.env = { ...env, NODE_ENV: 'development' };

    registerServiceWorker();

    expect(register).not.toHaveBeenCalled();
  });

  it('does nothing outside a secure context', () => {
    setSecureContext(false);

    registerServiceWorker();

    expect(register).not.toHaveBeenCalled();
  });

  it('does nothing where the browser has no service workers', () => {
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;

    expect(() => registerServiceWorker()).not.toThrow();
  });

  it('does nothing without a manifest link', () => {
    document.head.innerHTML = '';

    registerServiceWorker();

    expect(register).not.toHaveBeenCalled();
  });

  it('leaves a portal working when the registration fails', async () => {
    register.mockRejectedValue(new Error('blocked'));
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);

    registerServiceWorker();
    await new Promise(resolve => setTimeout(resolve, 0));

    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
