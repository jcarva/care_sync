import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { geoPoint, validSchedule } from './testing/arbitraries';
import { distanceMetres, travelMinutes } from './travel';

const MAX_MINUTES = 48_037;

describe('distanceMetres and travelMinutes', () => {
  it('measures a tenth of a degree of latitude as 11 119 m and 27 minutes', () => {
    const a = { lat: 45.5, lon: -73.57 };
    const b = { lat: 45.6, lon: -73.57 };
    expect(distanceMetres(a, b)).toBe(11_119);
    expect(travelMinutes(a, b)).toBe(27);
  });

  it('measures antipodal points without leaving the safe integers', () => {
    const a = { lat: 0, lon: 0 };
    const b = { lat: 0, lon: 180 };
    expect(distanceMetres(a, b)).toBe(20_015_087);
    expect(travelMinutes(a, b)).toBe(MAX_MINUTES);
    expect(Number.isSafeInteger(travelMinutes(a, b))).toBe(true);
    expect(travelMinutes({ lat: 90, lon: 0 }, { lat: -90, lon: 0 })).toBe(MAX_MINUTES);
  });

  it('gives zero for the same point', () => {
    const a = { lat: 43.65, lon: -79.38 };
    expect(distanceMetres(a, a)).toBe(0);
    expect(travelMinutes(a, a)).toBe(0);
  });

  it('rounds any non-zero distance up to at least one minute', () => {
    const origin = { lat: 0, lon: 0 };
    expect(distanceMetres(origin, { lat: 0, lon: 0.0001 })).toBe(11);
    expect(travelMinutes(origin, { lat: 0, lon: 0.0001 })).toBe(1);
    expect(distanceMetres(origin, { lat: 0, lon: 0.0002 })).toBe(22);
    expect(travelMinutes(origin, { lat: 0, lon: 0.0002 })).toBe(1);
  });

  it('rounds up exactly at a whole number of minutes', () => {
    // 25 km/h is 416.67 m per minute: 2 500 m is exactly 6 minutes, 2 501 m needs 7
    expect(travelMinutes({ lat: 0, lon: 0 }, { lat: 0, lon: 0.0224832 })).toBe(6);
  });

  it('is zero for equal points, symmetric, and within range for any points', () => {
    fc.assert(
      fc.property(geoPoint(), geoPoint(), (a, b) => {
        expect(travelMinutes(a, a)).toBe(0);
        expect(travelMinutes(a, b)).toBe(travelMinutes(b, a));
        expect(Number.isSafeInteger(travelMinutes(a, b))).toBe(true);
        expect(travelMinutes(a, b)).toBeGreaterThanOrEqual(0);
        expect(travelMinutes(a, b)).toBeLessThanOrEqual(MAX_MINUTES);
      }),
    );
  });

  it('is symmetric and in range between the homes and clients of generated schedules', () => {
    fc.assert(
      fc.property(validSchedule(), (schedule) => {
        for (const caregiver of schedule.caregivers) {
          for (const client of schedule.clients) {
            const there = travelMinutes(caregiver.homeLocation, client.location);
            expect(there).toBe(travelMinutes(client.location, caregiver.homeLocation));
            expect(there).toBeGreaterThanOrEqual(0);
            expect(there).toBeLessThanOrEqual(MAX_MINUTES);
          }
        }
      }),
    );
  }, 30_000);
});
