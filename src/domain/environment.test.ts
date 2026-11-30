import { describe, expect, it } from 'vitest';

const zone = process.env.TZ;
const expectedOffsets: Record<string, number> = {
  UTC: 0,
  'Europe/Paris': -120,
  'America/Toronto': 240,
};

describe('test environment', () => {
  it.runIf(process.env.DOMAIN_TZ_RUN === '1' && zone !== undefined)(
    `runs under the time zone ${zone}`,
    () => {
      expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
      const expected = expectedOffsets[zone ?? ''];
      if (expected !== undefined) {
        expect(new Date(Date.UTC(2026, 6, 1)).getTimezoneOffset()).toBe(expected);
      }
    },
  );
});
