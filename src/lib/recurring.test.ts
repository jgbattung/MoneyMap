import { describe, it, expect } from 'vitest';
import {
  phToday,
  isOccurrence,
  nextOccurrenceOnOrAfter,
  occurrencesBetween,
  describeSchedule,
  monthlyRecurringTotal,
  type Schedule,
} from './recurring';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (dates: Date[]) => dates.map((x) => x.toISOString().slice(0, 10));

const monthly = (dayOfMonth: number): Schedule => ({
  frequency: 'MONTHLY',
  dayOfWeek: null,
  dayOfMonth,
  monthOfYear: null,
});
const weekly = (dayOfWeek: number): Schedule => ({
  frequency: 'WEEKLY',
  dayOfWeek,
  dayOfMonth: null,
  monthOfYear: null,
});
const yearly = (monthOfYear: number, dayOfMonth: number): Schedule => ({
  frequency: 'YEARLY',
  dayOfWeek: null,
  dayOfMonth,
  monthOfYear,
});

// Every day in [from, to] that isOccurrence accepts, as a brute-force oracle.
function bruteForce(schedule: Schedule, from: Date, to: Date): string[] {
  const out: string[] = [];
  for (let t = from.getTime(); t <= to.getTime(); t += 86400000) {
    if (isOccurrence(schedule, new Date(t))) out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

describe('schedule occurrences (AC3)', () => {
  it('monthly day 31 clamps per month from the stored day and returns to the 31st after short months', () => {
    expect(iso(occurrencesBetween(monthly(31), d('2027-01-01'), d('2027-04-30')))).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
  });

  it('monthly day 31 falls on Feb 29 in a leap year', () => {
    expect(iso(occurrencesBetween(monthly(31), d('2028-02-01'), d('2028-03-31')))).toEqual([
      '2028-02-29',
      '2028-03-31',
    ]);
  });

  it('yearly Feb 29 falls on Feb 28 in non-leap years and Feb 29 in leap years', () => {
    expect(iso(occurrencesBetween(yearly(2, 29), d('2027-01-01'), d('2028-12-31')))).toEqual([
      '2027-02-28',
      '2028-02-29',
    ]);
  });

  it('weekly lands on the chosen weekday', () => {
    // 2027-01-04 is a Monday.
    expect(iso(occurrencesBetween(weekly(1), d('2027-01-01'), d('2027-01-20')))).toEqual([
      '2027-01-04',
      '2027-01-11',
      '2027-01-18',
    ]);
  });

  it('nextOccurrenceOnOrAfter returns the date itself when it is an occurrence, else the next one', () => {
    expect(iso([nextOccurrenceOnOrAfter(monthly(15), d('2027-03-15'))])).toEqual(['2027-03-15']);
    expect(iso([nextOccurrenceOnOrAfter(monthly(15), d('2027-03-16'))])).toEqual(['2027-04-15']);
    expect(iso([nextOccurrenceOnOrAfter(yearly(3, 15), d('2027-03-16'))])).toEqual(['2028-03-15']);
    expect(iso([nextOccurrenceOnOrAfter(monthly(31), d('2027-12-31'))])).toEqual(['2027-12-31']);
  });

  it.each([
    ['monthly 31', monthly(31)],
    ['monthly 30', monthly(30)],
    ['monthly 1', monthly(1)],
    ['weekly Sunday', weekly(0)],
    ['weekly Saturday', weekly(6)],
    ['yearly Feb 29', yearly(2, 29)],
    ['yearly Dec 31', yearly(12, 31)],
  ])('occurrencesBetween agrees with isOccurrence over four years (%s)', (_label, schedule) => {
    const from = d('2027-01-01');
    const to = d('2030-12-31');
    expect(iso(occurrencesBetween(schedule, from, to))).toEqual(bruteForce(schedule, from, to));
  });
});

describe('phToday (AC2)', () => {
  it('returns the PH calendar day at UTC midnight on both sides of 16:00 UTC', () => {
    expect(phToday(new Date('2026-12-20T15:59:59.999Z')).toISOString()).toBe('2026-12-20T00:00:00.000Z');
    expect(phToday(new Date('2026-12-20T16:00:00.000Z')).toISOString()).toBe('2026-12-21T00:00:00.000Z');
  });

  it('rolls over the year at 16:00 UTC on Dec 31', () => {
    expect(phToday(new Date('2026-12-31T16:30:00.000Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('describeSchedule (AC7)', () => {
  it.each([
    [weekly(1), 'Weekly on Monday'],
    [monthly(1), 'Monthly on the 1st'],
    [monthly(2), 'Monthly on the 2nd'],
    [monthly(3), 'Monthly on the 3rd'],
    [monthly(11), 'Monthly on the 11th'],
    [monthly(12), 'Monthly on the 12th'],
    [monthly(13), 'Monthly on the 13th'],
    [monthly(15), 'Monthly on the 15th'],
    [monthly(22), 'Monthly on the 22nd'],
    [monthly(31), 'Monthly on the 31st'],
    [yearly(3, 15), 'Yearly on Mar 15'],
  ])('describes %o as "%s"', (schedule, expected) => {
    expect(describeSchedule(schedule)).toBe(expected);
  });
});

describe('monthlyRecurringTotal (AC7)', () => {
  it('sums active rules only (monthly x1, weekly x52/12, yearly /12) rounded once to 2 dp', () => {
    const total = monthlyRecurringTotal([
      { amount: '1000.00', frequency: 'MONTHLY', isPaused: false },
      { amount: '100.00', frequency: 'WEEKLY', isPaused: false }, // 433.333...
      { amount: '1200.00', frequency: 'YEARLY', isPaused: false }, // 100
      { amount: '99999.00', frequency: 'MONTHLY', isPaused: true },
    ]);
    expect(total).toBe('1533.33');
  });

  it('rounds the sum once, not each rule', () => {
    // Each weekly 1.00 is 4.3333...; rounding per rule would give 3 x 4.33 = 12.99.
    const total = monthlyRecurringTotal([
      { amount: '1.00', frequency: 'WEEKLY', isPaused: false },
      { amount: '1.00', frequency: 'WEEKLY', isPaused: false },
      { amount: '1.00', frequency: 'WEEKLY', isPaused: false },
    ]);
    expect(total).toBe('13.00');
  });

  it('rounds an exact half-cent up (yearly 1201.86 is 100.155 a month)', () => {
    // Regression F13: (1201.86 / 12) * 100 is 10015.4999... in floating point and rounded down to 100.15.
    expect(monthlyRecurringTotal([{ amount: '1201.86', frequency: 'YEARLY', isPaused: false }])).toBe('100.16');
  });

  it('is exact at the largest Decimal(15,2) amount (weekly 9999999999999.99 is 43333333333333.29 a month)', () => {
    // Regression F18: 999999999999999 centavos x 52 exceeds Number.MAX_SAFE_INTEGER, so Number
    // arithmetic loses the last digits and displays 43333333333333.30.
    const total = monthlyRecurringTotal([{ amount: '9999999999999.99', frequency: 'WEEKLY', isPaused: false }]);
    expect(total).toBe('43333333333333.29');
  });

  it('is exact for a sum of valid rules beyond double precision (two weekly 9999999999999.98)', () => {
    // Regression F20: the rounded centavos converted through Number give 86666666666666.48.
    const total = monthlyRecurringTotal([
      { amount: '9999999999999.98', frequency: 'WEEKLY', isPaused: false },
      { amount: '9999999999999.98', frequency: 'WEEKLY', isPaused: false },
    ]);
    expect(total).toBe('86666666666666.49');
  });

  it('reads Decimal strings without trailing zeros as whole pesos and tenths', () => {
    // Prisma Decimal serializes 100.50 as "100.5" and 200.00 as "200": 100.50 + 200.00 = 300.50.
    const total = monthlyRecurringTotal([
      { amount: '100.5', frequency: 'MONTHLY', isPaused: false },
      { amount: '200', frequency: 'MONTHLY', isPaused: false },
    ]);
    expect(total).toBe('300.50');
  });

  it('is zero when every rule is paused', () => {
    expect(monthlyRecurringTotal([{ amount: '500.00', frequency: 'MONTHLY', isPaused: true }])).toBe('0.00');
  });
});
