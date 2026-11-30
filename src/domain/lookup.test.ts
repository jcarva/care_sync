import { describe, expect, it } from 'vitest';
import { byStartThenId, clientLocator, indexSchedule, withVisitPlaced } from './lookup';
import { P0, P12, at, caregiverAt, scheduleOf, visitAt } from './testing/fixtures';

const schedule = () =>
  scheduleOf([caregiverAt(P0)], [visitAt('v', 'A', at(9), at(10))], { A: P12 });

describe('client lookup', () => {
  it('finds a known client and throws on an unknown one', () => {
    const s = schedule();
    expect(clientLocator(s)('A')).toEqual(P12);
    expect(() => clientLocator(s)('nobody')).toThrow('Unknown client nobody');
    expect(indexSchedule(s).locate('A')).toEqual(P12);
    expect(() => indexSchedule(s).locate('nobody')).toThrow('Unknown client nobody');
  });
});

describe('indexSchedule', () => {
  it('groups lists and absences per caregiver in order, without touching the input', () => {
    const s = scheduleOf(
      [caregiverAt(P0), caregiverAt(P0, [], 'd')],
      [
        visitAt('b', 'A', at(11), at(12)),
        visitAt('a', 'A', at(9), at(10)),
        visitAt('z', 'A', at(9), at(10)),
        visitAt('free', 'A', at(9), at(10), null),
      ],
      { A: P0 },
    );
    const before = structuredClone(s);
    const index = indexSchedule(s);
    expect(index.lists.get('c')!.map((v) => v.id)).toEqual(['a', 'z', 'b']);
    expect(index.lists.has('d')).toBe(false);
    expect(index.visits.get('free')?.id).toBe('free');
    expect(index.caregivers.get('d')?.id).toBe('d');
    expect(s).toEqual(before);
  });

  it('keeps ids that are property names of objects as plain keys', () => {
    const s = scheduleOf(
      [caregiverAt(P0, [], '__proto__')],
      [visitAt('constructor', 'A', at(9), at(10), '__proto__')],
      { A: P0 },
    );
    const index = indexSchedule(s);
    expect(index.caregivers.get('__proto__')?.id).toBe('__proto__');
    expect(index.lists.get('__proto__')?.map((v) => v.id)).toEqual(['constructor']);
    expect(index.visits.get('constructor')?.id).toBe('constructor');
  });

  it('memoises local days and week bounds inside one index', () => {
    const index = indexSchedule(schedule());
    expect(index.dayOf(at(9))).toBe('2027-06-15');
    expect(index.weekBounds(at(9))).toBe(index.weekBounds(at(20)));
    expect(index.weekBounds(at(9))).not.toBe(index.weekBounds(at(9 + 24 * 6)));
  });
});

describe('memoised sets', () => {
  const s = scheduleOf(
    [{ ...caregiverAt(P0, [], '__proto__'), attributes: ['pet_friendly'] }],
    [visitAt('v', 'A', at(9), at(10), '__proto__')],
    { A: P0 },
  );
  const withClient = {
    ...s,
    clients: s.clients.map((c) => ({
      ...c,
      excludedCaregiverIds: ['__proto__'],
      pastCaregiverIds: ['constructor'],
    })),
  };

  it('returns the same object on every call of one index, and a new one per index', () => {
    const index = indexSchedule(withClient);
    expect(index.clientSets('A')).toBe(index.clientSets('A'));
    expect(index.attributeSet('__proto__')).toBe(index.attributeSet('__proto__'));
    expect(indexSchedule(withClient).clientSets('A')).not.toBe(index.clientSets('A'));
  });

  it('holds ids that are property names of objects as plain members', () => {
    const index = indexSchedule(withClient);
    expect(index.clientSets('A').excluded.has('__proto__')).toBe(true);
    expect(index.clientSets('A').excluded.has('constructor')).toBe(false);
    expect(index.clientSets('A').past.has('constructor')).toBe(true);
    expect(index.attributeSet('__proto__').has('pet_friendly')).toBe(true);
  });

  it('throws for an unknown client or caregiver', () => {
    const index = indexSchedule(withClient);
    expect(() => index.clientSets('nobody')).toThrow('Unknown client nobody');
    expect(() => index.attributeSet('nobody')).toThrow('Unknown caregiver nobody');
  });
});

describe('withVisitPlaced', () => {
  const list = [
    visitAt('a', 'A', at(9), at(10)),
    visitAt('c', 'A', at(11), at(12)),
    visitAt('old', 'A', at(13), at(14)),
  ];

  it('inserts at the assignment-order position and drops the visit own entry', () => {
    const before = structuredClone(list);
    const b = visitAt('b', 'A', at(10), at(11));
    expect(withVisitPlaced(list, b).map((v) => v.id)).toEqual(['a', 'b', 'c', 'old']);
    expect(withVisitPlaced(list, visitAt('old', 'A', at(8), at(8, 30))).map((v) => v.id)).toEqual([
      'old',
      'a',
      'c',
    ]);
    expect(withVisitPlaced(list, visitAt('z', 'A', at(15), at(16))).map((v) => v.id)).toEqual([
      'a',
      'c',
      'old',
      'z',
    ]);
    expect(withVisitPlaced([], b)).toEqual([b]);
    expect(list).toEqual(before);
  });

  it('breaks start ties by id and keeps the result sorted', () => {
    const tie = visitAt('b', 'A', at(9), at(10));
    const placed = withVisitPlaced(list, tie);
    expect(placed.map((v) => v.id)).toEqual(['a', 'b', 'c', 'old']);
    expect([...placed].sort(byStartThenId)).toEqual(placed);
  });
});
