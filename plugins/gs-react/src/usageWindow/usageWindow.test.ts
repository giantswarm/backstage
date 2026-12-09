import {
  DEFAULT_USAGE_WINDOW_DAYS,
  formatUsageWindowParam,
  parseUsageWindowParam,
  usageDataStart,
} from './usageWindow';

describe('usageDataStart', () => {
  const window = ['2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11'];

  it('says nothing when the data covers the window’s first day', () => {
    expect(usageDataStart(window, '2026-09-08')).toBeUndefined();
    expect(usageDataStart(window, '2026-08-01')).toBeUndefined();
  });

  it('says nothing without data, which the empty states cover', () => {
    expect(usageDataStart(window, undefined)).toBeUndefined();
    expect(usageDataStart([], '2026-09-09')).toBeUndefined();
  });

  it('names the first day with data and the days it covers', () => {
    expect(usageDataStart(window, '2026-09-10')).toEqual({
      day: '2026-09-10',
      coveredDays: 2,
    });
    expect(usageDataStart(window, '2026-09-11')).toEqual({
      day: '2026-09-11',
      coveredDays: 1,
    });
  });
});

describe('parseUsageWindowParam', () => {
  it('reads the values the control writes', () => {
    expect(parseUsageWindowParam('7d')).toBe(7);
    expect(parseUsageWindowParam('30d')).toBe(30);
    expect(parseUsageWindowParam('90d')).toBe(90);
  });

  it('accepts a bare number of days', () => {
    expect(parseUsageWindowParam('7')).toBe(7);
    expect(parseUsageWindowParam('90')).toBe(90);
  });

  it('defaults when the parameter is absent', () => {
    expect(parseUsageWindowParam(null)).toBe(DEFAULT_USAGE_WINDOW_DAYS);
    expect(parseUsageWindowParam(undefined)).toBe(DEFAULT_USAGE_WINDOW_DAYS);
    expect(parseUsageWindowParam('')).toBe(DEFAULT_USAGE_WINDOW_DAYS);
  });

  it('defaults for a window the control does not offer, rather than erroring', () => {
    // A hand-edited URL must not leave the control claiming one window while
    // the page shows another.
    expect(parseUsageWindowParam('14d')).toBe(DEFAULT_USAGE_WINDOW_DAYS);
    expect(parseUsageWindowParam('-7d')).toBe(DEFAULT_USAGE_WINDOW_DAYS);
    expect(parseUsageWindowParam('7dd')).toBe(DEFAULT_USAGE_WINDOW_DAYS);
    expect(parseUsageWindowParam('forever')).toBe(DEFAULT_USAGE_WINDOW_DAYS);
  });
});

describe('formatUsageWindowParam', () => {
  it('keeps the default window out of the URL', () => {
    expect(formatUsageWindowParam(DEFAULT_USAGE_WINDOW_DAYS)).toBeUndefined();
  });

  it('writes what parse reads', () => {
    expect(parseUsageWindowParam(formatUsageWindowParam(7))).toBe(7);
    expect(parseUsageWindowParam(formatUsageWindowParam(90))).toBe(90);
  });
});
