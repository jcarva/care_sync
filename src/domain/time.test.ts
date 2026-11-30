import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_INSTANT, MIN_INSTANT } from './constants';
import { supportedInstant, validSchedule } from './testing/arbitraries';
import { intervalMinutes, localDay, minutesPerWeek, weekInterval, weekOf } from './time';
import { MINUTE_MS } from './units';
import { addDays } from './zone';

describe('intervalMinutes', () => {
  it('counts a spring-forward hour as 60 minutes', () => {
    expect(
      intervalMinutes({ start: Date.UTC(2027, 2, 14, 6, 30), end: Date.UTC(2027, 2, 14, 7, 30) }),
    ).toBe(60); // 01:30 to 03:30
  });

  it('counts a fall-back hour as 60 minutes', () => {
    expect(
      intervalMinutes({ start: Date.UTC(2027, 10, 7, 5, 30), end: Date.UTC(2027, 10, 7, 6, 30) }),
    ).toBe(60); // 01:30 to 01:30
  });
});

describe('localDay', () => {
  it('uses the Toronto calendar, not UTC', () => {
    expect(localDay(Date.UTC(2027, 5, 16, 0, 30))).toBe('2027-06-15');
    expect(localDay(Date.UTC(2027, 5, 16, 3, 59))).toBe('2027-06-15');
    expect(localDay(Date.UTC(2027, 5, 16, 4, 0))).toBe('2027-06-16');
  });

  it('works at both ends of the supported range', () => {
    expect(localDay(MIN_INSTANT)).toBe('1999-12-31');
    expect(localDay(MAX_INSTANT)).toBe('2099-12-31');
  });
});

describe('weekOf and weekInterval', () => {
  it('names a week by its Sunday', () => {
    expect(weekOf('2027-03-14')).toBe('2027-03-14');
    expect(weekOf('2027-03-20')).toBe('2027-03-14');
    expect(weekOf('2027-03-21')).toBe('2027-03-21');
    expect(weekOf('2027-01-01')).toBe('2026-12-27');
  });

  it('makes the week of the spring-forward change 10 020 minutes long', () => {
    expect(intervalMinutes(weekInterval('2027-03-14'))).toBe(10_020);
  });

  it('makes the week of the fall-back change 10 140 minutes long', () => {
    expect(intervalMinutes(weekInterval('2027-11-07'))).toBe(10_140);
  });

  it('makes an ordinary week 10 080 minutes long', () => {
    expect(intervalMinutes(weekInterval('2027-06-13'))).toBe(10_080);
  });

  it('contains every instant in its own week, which lasts 10 020, 10 080 or 10 140 minutes', () => {
    fc.assert(
      fc.property(supportedInstant(), (t) => {
        const week = weekOf(localDay(t));
        const bounds = weekInterval(week);
        expect(bounds.start).toBeLessThanOrEqual(t);
        expect(t).toBeLessThan(bounds.end);
        expect([10_020, 10_080, 10_140]).toContain(intervalMinutes(bounds));
        expect(weekInterval(addDays(week, 7)).start).toBe(bounds.end);
      }),
    );
  });
});

describe('minutesPerWeek', () => {
  it('splits a visit that crosses Sunday midnight between two weeks', () => {
    // Saturday 23:30 to Sunday 01:00 in Toronto (EDT)
    const visit = { start: Date.UTC(2027, 5, 20, 3, 30), end: Date.UTC(2027, 5, 20, 5, 0) };
    expect(localDay(visit.start)).toBe('2027-06-19');
    expect(minutesPerWeek(visit)).toEqual([
      { week: '2027-06-13', minutes: 30 },
      { week: '2027-06-20', minutes: 60 },
    ]);
  });

  it('gives one entry for an interval inside one week', () => {
    expect(
      minutesPerWeek({ start: Date.UTC(2027, 5, 15, 13), end: Date.UTC(2027, 5, 15, 14) }),
    ).toEqual([{ week: '2027-06-13', minutes: 60 }]);
  });

  it('leaves out the week that starts exactly at the end', () => {
    const sunday = weekInterval('2027-06-20').start;
    expect(minutesPerWeek({ start: sunday - MINUTE_MS, end: sunday })).toEqual([
      { week: '2027-06-13', minutes: 1 },
    ]);
  });

  it('counts the short week of the spring-forward change by its real length', () => {
    const bounds = weekInterval('2027-03-14');
    expect(minutesPerWeek(bounds)).toEqual([{ week: '2027-03-14', minutes: 10_020 }]);
  });

  it('ends correctly at the top of the supported range', () => {
    const result = minutesPerWeek({
      start: MAX_INSTANT - 3 * 24 * 60 * MINUTE_MS,
      end: MAX_INSTANT,
    });
    expect(result.reduce((sum, entry) => sum + entry.minutes, 0)).toBe(3 * 24 * 60);
  });

  it('gives nothing for an empty interval, mid-week or at a week start', () => {
    const midWeek = Date.UTC(2027, 5, 15, 13);
    expect(minutesPerWeek({ start: midWeek, end: midWeek })).toEqual([]);
    const sunday = weekInterval('2027-06-20').start;
    expect(minutesPerWeek({ start: sunday, end: sunday })).toEqual([]);
  });

  it('rejects an interval that is reversed, not a number or outside the supported range', () => {
    const t = Date.UTC(2027, 5, 15, 13);
    expect(() => minutesPerWeek({ start: t, end: t - MINUTE_MS })).toThrow(RangeError);
    expect(() => minutesPerWeek({ start: t, end: Number.NaN })).toThrow(RangeError);
    expect(() => minutesPerWeek({ start: Number.NaN, end: t })).toThrow(RangeError);
    expect(() => minutesPerWeek({ start: MIN_INSTANT - MINUTE_MS, end: t })).toThrow(RangeError);
    expect(() => minutesPerWeek({ start: t, end: MAX_INSTANT + MINUTE_MS })).toThrow(RangeError);
  });

  it('accepts an interval spanning the whole supported range', () => {
    const result = minutesPerWeek({ start: MIN_INSTANT, end: MAX_INSTANT });
    expect(result.reduce((sum, e) => sum + e.minutes, 0)).toBe(
      (MAX_INSTANT - MIN_INSTANT) / MINUTE_MS,
    );
  });

  it('adds up to the interval length with positive entries and consecutive weeks', () => {
    fc.assert(
      fc.property(validSchedule(), (schedule) => {
        for (const visit of schedule.visits) {
          const result = minutesPerWeek(visit);
          expect(result.reduce((sum, entry) => sum + entry.minutes, 0)).toBe(
            intervalMinutes(visit),
          );
          for (const [i, entry] of result.entries()) {
            expect(entry.minutes).toBeGreaterThan(0);
            if (i > 0) expect(entry.week).toBe(addDays(result[i - 1]!.week, 7));
          }
        }
      }),
    );
  }, 30_000);

  it('adds up over arbitrary intervals across the supported range', () => {
    fc.assert(
      fc.property(supportedInstant(), fc.integer({ min: 1, max: 20_000 }), (start, length) => {
        const end = Math.min(start + length * MINUTE_MS, MAX_INSTANT);
        fc.pre(end > start);
        const total = minutesPerWeek({ start, end }).reduce((sum, e) => sum + e.minutes, 0);
        expect(total).toBe((end - start) / MINUTE_MS);
      }),
    );
  });
});
