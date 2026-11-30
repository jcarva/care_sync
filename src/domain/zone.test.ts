import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_INSTANT, MIN_INSTANT } from './constants';
import { supportedInstant } from './testing/arbitraries';
import { addDays, firstInstantAt, localDateTime, weekdayOf } from './zone';

const MIN = 60_000;

describe('localDateTime', () => {
  it('reads the Toronto date and minute of the day, winter and summer', () => {
    expect(localDateTime(Date.UTC(2027, 0, 15, 5, 0))).toEqual({
      date: '2027-01-15',
      minuteOfDay: 0,
    });
    expect(localDateTime(Date.UTC(2027, 5, 15, 4, 0))).toEqual({
      date: '2027-06-15',
      minuteOfDay: 0,
    });
    expect(localDateTime(Date.UTC(2027, 5, 16, 3, 59))).toEqual({
      date: '2027-06-15',
      minuteOfDay: 23 * 60 + 59,
    });
  });

  it('shows the hour before and after the spring-forward change', () => {
    expect(localDateTime(Date.UTC(2027, 2, 14, 6, 30))).toEqual({
      date: '2027-03-14',
      minuteOfDay: 90,
    }); // 01:30
    expect(localDateTime(Date.UTC(2027, 2, 14, 7, 30))).toEqual({
      date: '2027-03-14',
      minuteOfDay: 210,
    }); // 03:30
  });

  it('gives the same local time twice across the fall-back change', () => {
    expect(localDateTime(Date.UTC(2027, 10, 7, 5, 30)).minuteOfDay).toBe(90); // 01:30 EDT
    expect(localDateTime(Date.UTC(2027, 10, 7, 6, 30)).minuteOfDay).toBe(90); // 01:30 EST
  });
});

describe('firstInstantAt', () => {
  it.each([
    ['midnight on the spring-forward day', '2027-03-14', 0, Date.UTC(2027, 2, 14, 5)],
    ['midnight on the fall-back day', '2027-11-07', 0, Date.UTC(2027, 10, 7, 4)],
    ['midnight in summer', '2027-06-20', 0, Date.UTC(2027, 5, 20, 4)],
    ['01:30 before the spring-forward change', '2027-03-14', 90, Date.UTC(2027, 2, 14, 6, 30)],
    ['03:30 after the spring-forward change', '2027-03-14', 210, Date.UTC(2027, 2, 14, 7, 30)],
    ['01:59, the last minute before the gap', '2027-03-14', 119, Date.UTC(2027, 2, 14, 6, 59)],
    ['03:00, the first minute after the gap', '2027-03-14', 180, Date.UTC(2027, 2, 14, 7, 0)],
    ['02:30, which does not exist', '2027-03-14', 150, Date.UTC(2027, 2, 14, 7, 0)],
    ['02:00, the start of the gap', '2027-03-14', 120, Date.UTC(2027, 2, 14, 7, 0)],
    ['01:00 in the repeated hour', '2027-11-07', 60, Date.UTC(2027, 10, 7, 5)],
    ['01:30 in the repeated hour (the first one)', '2027-11-07', 90, Date.UTC(2027, 10, 7, 5, 30)],
  ])('%s', (_name, date, minuteOfDay, expected) => {
    expect(firstInstantAt(date, minuteOfDay)).toBe(expected);
  });

  it('puts every instant inside its own local day, and days last 23, 24 or 25 hours', () => {
    fc.assert(
      fc.property(supportedInstant(), (t) => {
        const { date } = localDateTime(t);
        const start = firstInstantAt(date, 0);
        const end = firstInstantAt(addDays(date, 1), 0);
        expect(start).toBeLessThanOrEqual(t);
        expect(t).toBeLessThan(end);
        expect([1380, 1440, 1500]).toContain((end - start) / MIN);
      }),
    );
  });

  it('round-trips wall times that exist', () => {
    fc.assert(
      fc.property(supportedInstant(), (t) => {
        const { date, minuteOfDay } = localDateTime(t);
        const first = firstInstantAt(date, minuteOfDay);
        expect(first).toBeLessThanOrEqual(t);
        expect(localDateTime(first)).toEqual({ date, minuteOfDay });
      }),
    );
  });

  it('works at both ends of the supported range', () => {
    expect(localDateTime(MIN_INSTANT).date).toBe('1999-12-31');
    expect(localDateTime(MAX_INSTANT).date).toBe('2099-12-31');
    expect(firstInstantAt('2099-12-31', 0)).toBeLessThanOrEqual(MAX_INSTANT);
  });
});

describe('calendar helpers', () => {
  it('adds days across month, year and leap-day boundaries', () => {
    expect(addDays('2027-03-14', 7)).toBe('2027-03-21');
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('gives the weekday with Sunday as 0', () => {
    expect(weekdayOf('2027-03-14')).toBe(0);
    expect(weekdayOf('2027-03-20')).toBe(6);
  });
});
