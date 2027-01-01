import { LastSignInAttempt, withPostLoginRedirect } from './signInRedirect';

describe('withPostLoginRedirect', () => {
  it("sets the page to return to on muster's sign-in start, keeping the state", () => {
    const url = new URL(
      withPostLoginRedirect(
        'https://muster.example.com/oauth/proxy/start?state=abc%3Dd',
        'https://portal/x?a=1',
      ),
    );
    expect(url.searchParams.get('state')).toBe('abc=d');
    expect(url.searchParams.get('redirect')).toBe('https://portal/x?a=1');
  });
});

describe('LastSignInAttempt', () => {
  beforeEach(() => window.sessionStorage.clear());
  afterEach(() => jest.restoreAllMocks());

  it('is recent for two minutes after it is recorded, or until cleared', () => {
    let now = 1_000_000;
    const attempt = new LastSignInAttempt('test.sign-in-attempt', () => now);

    expect(attempt.isRecent()).toBe(false);
    attempt.record();
    expect(attempt.isRecent()).toBe(true);
    now += 3 * 60_000;
    expect(attempt.isRecent()).toBe(false);
    attempt.record();
    attempt.clear();
    expect(attempt.isRecent()).toBe(false);
  });

  it('keeps the attempts of different keys apart', () => {
    new LastSignInAttempt('one').record();
    expect(new LastSignInAttempt('one').isRecent()).toBe(true);
    expect(new LastSignInAttempt('two').isRecent()).toBe(false);
  });

  it('is never recent when storage is unavailable', () => {
    jest.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new Error('denied');
    });
    const attempt = new LastSignInAttempt('test.sign-in-attempt');
    attempt.record();
    expect(attempt.isRecent()).toBe(false);
  });
});
