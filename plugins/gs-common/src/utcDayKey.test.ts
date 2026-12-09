import { utcDayKey } from './utcDayKey';

describe('utcDayKey', () => {
  it('buckets by UTC day, not by local day', () => {
    expect(utcDayKey(Date.parse('2026-07-23T23:59:59Z'))).toBe('2026-07-23');
    expect(utcDayKey(Date.parse('2026-07-24T00:00:01Z'))).toBe('2026-07-24');
  });
});
