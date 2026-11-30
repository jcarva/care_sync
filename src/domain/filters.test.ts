import { describe, expect, it } from 'vitest';
import type { EligibilityCode } from './codes';
import { failingFilters } from './filters';
import { indexSchedule } from './lookup';
import {
  P0,
  P12,
  P21,
  X_END,
  X_START,
  absenceOf,
  at,
  baseCaregiver,
  baseClient,
  baseSchedule,
  targetVisit,
  visitAt,
} from './testing/fixtures';
import { travelMinutes } from './travel';
import type { Absence, Caregiver, Client, Schedule, Visit } from './types';

interface Change {
  caregiver?: Partial<Caregiver>;
  client?: Partial<Client>;
  visit?: Partial<Visit>;
  others?: Visit[];
  absences?: Absence[];
}

const codesFor = ({
  caregiver,
  client,
  visit,
  others = [],
  absences = [],
}: Change): EligibilityCode[] => {
  const s: Schedule = baseSchedule({
    caregivers: [baseCaregiver('k', caregiver)],
    clients: [baseClient(client)],
    visits: [targetVisit(visit), ...others],
    absences,
  });
  const index = indexSchedule(s);
  return failingFilters(index, index.visits.get('x')!, index.caregivers.get('k')!);
};

const other = (startH: number, startM: number, endH: number, endM: number): Visit =>
  visitAt('o', 'X', at(startH, startM), at(endH, endM), 'k');

describe('baseline', () => {
  it('passes every filter, and the client is 12 minutes from home', () => {
    expect(codesFor({})).toEqual([]);
    expect(travelMinutes(P0, baseClient().location)).toBe(12);
  });
});

describe('one failing filter at a time', () => {
  it.each<[EligibilityCode, Change]>([
    ['credential', { caregiver: { credential: 'psw' } }],
    ['outside_availability', { caregiver: { availability: [{ start: at(56), end: at(58, 30) }] } }],
    ['absence', { absences: [absenceOf('k', at(58, 30), at(60))] }],
    ['language', { client: { requiredLanguage: 'fr' } }],
    ['exclusion', { client: { excludedCaregiverIds: ['k'] } }],
    ['overlap', { others: [other(58, 30, 59, 30)] }],
  ])('reports only %s', (code, change) => {
    expect(codesFor(change)).toEqual([code]);
  });

  it('lets a higher credential cover a lower requirement', () => {
    expect(codesFor({ visit: { requiredCredential: 'psw' } })).toEqual([]);
    expect(codesFor({ caregiver: { credential: 'lpn' } })).toEqual([]);
    expect(
      codesFor({ caregiver: { credential: 'psw' }, visit: { requiredCredential: 'psw' } }),
    ).toEqual([]);
  });

  it('accepts a window that exactly equals the visit and rejects one second short', () => {
    expect(codesFor({ caregiver: { availability: [{ start: X_START, end: X_END }] } })).toEqual([]);
    expect(codesFor({ caregiver: { availability: [{ start: X_START + 1, end: X_END }] } })).toEqual(
      ['outside_availability'],
    );
    expect(codesFor({ caregiver: { availability: [{ start: X_START, end: X_END - 1 }] } })).toEqual(
      ['outside_availability'],
    );
  });
});

describe('overlap boundaries', () => {
  it('lets visits that touch end to start, before or after', () => {
    expect(codesFor({ others: [other(57, 0, 58, 0)] })).toEqual([]);
    expect(codesFor({ others: [other(59, 0, 60, 0)] })).toEqual([]);
  });

  it('reports one minute of overlap, before or after', () => {
    expect(codesFor({ others: [other(57, 0, 58, 1)] })).toEqual(['overlap']);
    expect(codesFor({ others: [other(58, 59, 60, 0)] })).toEqual(['overlap']);
  });

  it('does not count the visit itself when the caregiver already holds it', () => {
    expect(codesFor({ visit: { assignedCaregiverId: 'k' } })).toEqual([]);
  });

  it('ignores overlapping visits of other caregivers', () => {
    expect(codesFor({ others: [visitAt('o', 'X', at(58, 30), at(59, 30), 'someone')] })).toEqual(
      [],
    );
  });
});

describe('absence boundaries', () => {
  it('reports a partial absence', () => {
    expect(codesFor({ absences: [absenceOf('k', at(58, 30), at(60))] })).toEqual(['absence']);
  });

  it('lets an absence that ends at the start or starts at the end through', () => {
    expect(codesFor({ absences: [absenceOf('k', at(56), at(58))] })).toEqual([]);
    expect(codesFor({ absences: [absenceOf('k', at(59), at(60))] })).toEqual([]);
  });

  it('ignores absences of other caregivers', () => {
    expect(codesFor({ absences: [absenceOf('someone', at(58), at(59))] })).toEqual([]);
  });
});

describe('several failing filters', () => {
  it('reports every one, in table order', () => {
    expect(
      codesFor({ caregiver: { credential: 'psw' }, client: { excludedCaregiverIds: ['k'] } }),
    ).toEqual(['credential', 'exclusion']);
    expect(
      codesFor({
        caregiver: { credential: 'psw', availability: [] },
        client: { requiredLanguage: 'fr', excludedCaregiverIds: ['k'] },
        others: [other(58, 30, 59, 30)],
        absences: [absenceOf('k', at(58), at(59))],
      }),
    ).toEqual([
      'credential',
      'outside_availability',
      'absence',
      'language',
      'exclusion',
      'overlap',
    ]);
  });
});

describe('a broken buffer', () => {
  it('is not a filter', () => {
    // The previous visit ends at 09:55, five minutes before the visit; the trip takes longer.
    expect(travelMinutes(P21, P12)).toBeGreaterThan(5);
    const s = baseSchedule({
      clients: [baseClient(), { ...baseClient(), id: 'P', location: P21 }],
      visits: [targetVisit(), visitAt('p', 'P', at(57), at(57, 55), 'k')],
    });
    const index = indexSchedule(s);
    expect(failingFilters(index, index.visits.get('x')!, index.caregivers.get('k')!)).toEqual([]);
  });
});

describe('a visit of an unknown client', () => {
  it('is a broken precondition and throws', () => {
    const s = baseSchedule({ visits: [targetVisit({ clientId: 'nobody' })] });
    const index = indexSchedule(s);
    expect(() => failingFilters(index, index.visits.get('x')!, index.caregivers.get('k')!)).toThrow(
      'Unknown client nobody',
    );
  });
});
