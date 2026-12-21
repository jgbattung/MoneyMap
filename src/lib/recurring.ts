export type Frequency = 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface Schedule {
  frequency: Frequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  monthOfYear: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const PH_OFFSET_MS = 8 * 60 * 60 * 1000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * UTC midnight of the Philippine calendar day of `now` (PH = UTC+8, no DST).
 * Every date in this module is UTC midnight of a PH calendar day, read with UTC getters only.
 */
export function phToday(now: Date = new Date()): Date {
  const ph = new Date(now.getTime() + PH_OFFSET_MS);
  return new Date(Date.UTC(ph.getUTCFullYear(), ph.getUTCMonth(), ph.getUTCDate()));
}

/** 'YYYY-MM-DD' that is also a real calendar day. Never throws. */
export function isDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = parseDateOnly(value);
  if (Number.isNaN(d.getTime())) return false;
  return toDateOnly(d) === value;
}

/** 'YYYY-MM-DD' -> UTC midnight. Callers validate with `isDateOnly` first. */
export function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/**
 * The occurrence in a given month: `min(day, daysInMonth)`, computed per month from the
 * stored day and never from the previous occurrence, so day 31 returns to the 31st after
 * February and Feb 29 falls back to Feb 28 in non-leap years.
 */
function clampedDate(year: number, month0: number, day: number): Date {
  return new Date(Date.UTC(year, month0, Math.min(day, daysInMonth(year, month0))));
}

export function isOccurrence(schedule: Schedule, date: Date): boolean {
  switch (schedule.frequency) {
    case 'WEEKLY':
      return date.getUTCDay() === schedule.dayOfWeek;
    case 'MONTHLY':
      return (
        date.getTime() ===
        clampedDate(date.getUTCFullYear(), date.getUTCMonth(), schedule.dayOfMonth ?? 1).getTime()
      );
    case 'YEARLY':
      return (
        date.getUTCMonth() === (schedule.monthOfYear ?? 1) - 1 &&
        date.getTime() ===
          clampedDate(date.getUTCFullYear(), date.getUTCMonth(), schedule.dayOfMonth ?? 1).getTime()
      );
  }
}

export function nextOccurrenceOnOrAfter(schedule: Schedule, date: Date): Date {
  const year = date.getUTCFullYear();
  const month0 = date.getUTCMonth();
  switch (schedule.frequency) {
    case 'WEEKLY':
      return addDays(date, (((schedule.dayOfWeek ?? 0) - date.getUTCDay()) % 7 + 7) % 7);
    case 'MONTHLY': {
      const day = schedule.dayOfMonth ?? 1;
      const thisMonth = clampedDate(year, month0, day);
      return thisMonth.getTime() >= date.getTime() ? thisMonth : clampedDate(year, month0 + 1, day);
    }
    case 'YEARLY': {
      const m0 = (schedule.monthOfYear ?? 1) - 1;
      const day = schedule.dayOfMonth ?? 1;
      const thisYear = clampedDate(year, m0, day);
      return thisYear.getTime() >= date.getTime() ? thisYear : clampedDate(year + 1, m0, day);
    }
  }
}

/** Every occurrence from `from` to `to`, both inclusive, oldest first. */
export function occurrencesBetween(schedule: Schedule, from: Date, to: Date): Date[] {
  const result: Date[] = [];
  let next = nextOccurrenceOnOrAfter(schedule, from);
  while (next.getTime() <= to.getTime()) {
    result.push(next);
    next = nextOccurrenceOnOrAfter(schedule, addDays(next, 1));
  }
  return result;
}

/** First charge on or after today, and strictly after the last posted charge. */
export function firstChargeDate(schedule: Schedule, today: Date, lastPostedDate: Date | null): Date {
  const earliest =
    lastPostedDate && addDays(lastPostedDate, 1).getTime() > today.getTime()
      ? addDays(lastPostedDate, 1)
      : today;
  return nextOccurrenceOnOrAfter(schedule, earliest);
}

export function nextChargeDateError(
  schedule: Schedule,
  date: Date,
  today: Date,
  lastPostedDate: Date | null,
): string | null {
  if (date.getTime() < today.getTime()) return 'Next charge date cannot be in the past';
  if (!isOccurrence(schedule, date)) return 'Next charge date is not on the schedule';
  if (lastPostedDate && date.getTime() <= lastPostedDate.getTime()) {
    return 'Next charge date must be after the last charge';
  }
  return null;
}

/** Compares the frequency and only the day fields that frequency uses. */
export function scheduleEquals(a: Schedule, b: Schedule): boolean {
  if (a.frequency !== b.frequency) return false;
  switch (a.frequency) {
    case 'WEEKLY':
      return a.dayOfWeek === b.dayOfWeek;
    case 'MONTHLY':
      return a.dayOfMonth === b.dayOfMonth;
    case 'YEARLY':
      return a.monthOfYear === b.monthOfYear && a.dayOfMonth === b.dayOfMonth;
  }
}

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function describeSchedule(schedule: Schedule): string {
  switch (schedule.frequency) {
    case 'WEEKLY':
      return `Weekly on ${WEEKDAYS[schedule.dayOfWeek ?? 0]}`;
    case 'MONTHLY':
      return `Monthly on the ${ordinal(schedule.dayOfMonth ?? 1)}`;
    case 'YEARLY':
      return `Yearly on ${MONTHS[(schedule.monthOfYear ?? 1) - 1]} ${schedule.dayOfMonth ?? 1}`;
  }
}

/** Unrounded monthly cost: weekly x 52/12, monthly x 1, yearly / 12. */
export function monthlyEquivalent(amount: number, frequency: Frequency): number {
  switch (frequency) {
    case 'WEEKLY':
      return (amount * 52) / 12;
    case 'MONTHLY':
      return amount;
    case 'YEARLY':
      return amount / 12;
  }
}

/**
 * Sum over active rules in whole centavos as BigInt (weekly x52, monthly x12, yearly x1
 * over a common denominator of 12), so the sum is exact for every Decimal(15,2) amount
 * and rounded half-up once to 2 dp. Returns a fixed 2 dp decimal string so no Number
 * conversion can lose centavos.
 */
export function monthlyRecurringTotal(
  rules: Array<{ amount: string; frequency: Frequency; isPaused: boolean }>,
): string {
  const weights: Record<Frequency, number> = { MONTHLY: 12, WEEKLY: 52, YEARLY: 1 };
  const sum = rules
    .filter((r) => !r.isPaused)
    .reduce((acc, r) => {
      const [whole, fraction = ''] = r.amount.split('.');
      const centavos = BigInt(whole + fraction.padEnd(2, '0').slice(0, 2));
      return acc + centavos * BigInt(weights[r.frequency]);
    }, BigInt(0));
  const q = (sum + BigInt(6)) / BigInt(12);
  return `${q / BigInt(100)}.${(q % BigInt(100)).toString().padStart(2, '0')}`;
}

// Stored dates are UTC midnight of a PH calendar day, so format them in UTC.
export function formatStoredDay(value: string | Date): string {
  return new Date(value).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
