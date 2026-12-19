import { describe, it, expect, vi } from 'vitest';
import {
  resolvePeriodBounds,
  computePeriodDelta,
  computeMonthlyChanges,
  computeStats,
  computePace,
  projectSeries,
  projectTargetDate,
  type HistoryPoint,
} from './net-worth-periods';

describe('resolvePeriodBounds', () => {
  // Dec 2025 opening balance + Jan-Jul 2026 (8 entries, oldest first)
  const history: HistoryPoint[] = [
    { month: 'Dec 2025', netWorth: 100000 },
    { month: 'Jan 2026', netWorth: 105000 },
    { month: 'Feb 2026', netWorth: 108000 },
    { month: 'Mar 2026', netWorth: 112000 },
    { month: 'Apr 2026', netWorth: 118000 },
    { month: 'May 2026', netWorth: 120000 },
    { month: 'Jun 2026', netWorth: 125000 },
    { month: 'Jul 2026', netWorth: 130000 },
  ];
  const now = new Date('2026-07-23');

  it('resolves 1M to the last month back one index', () => {
    expect(resolvePeriodBounds('1M', history, now)).toEqual({ startIndex: 6, endIndex: 7 });
  });

  it('resolves 3M to three months back', () => {
    expect(resolvePeriodBounds('3M', history, now)).toEqual({ startIndex: 4, endIndex: 7 });
  });

  it('resolves 6M to six months back when six months of history exist', () => {
    expect(resolvePeriodBounds('6M', history, now)).toEqual({ startIndex: 1, endIndex: 7 });
  });

  it('returns null for 6M when fewer than six months of history is available', () => {
    const shortHistory: HistoryPoint[] = [
      { month: 'Apr 2026', netWorth: 100 },
      { month: 'May 2026', netWorth: 105 },
      { month: 'Jun 2026', netWorth: 108 },
      { month: 'Jul 2026', netWorth: 110 },
    ];
    expect(resolvePeriodBounds('6M', shortHistory, now)).toBeNull();
  });

  it('resolves YEAR to the December entry of the previous calendar year', () => {
    expect(resolvePeriodBounds('YEAR', history, now)).toEqual({ startIndex: 0, endIndex: 7 });
  });

  it('returns null for 1Y when 12 months of history is not available', () => {
    expect(resolvePeriodBounds('1Y', history, now)).toBeNull();
  });

  it('never clamps a missing start to index 0', () => {
    const shortHistory: HistoryPoint[] = [
      { month: 'Jun 2026', netWorth: 100 },
      { month: 'Jul 2026', netWorth: 105 },
    ];
    expect(resolvePeriodBounds('3M', shortHistory, now)).toBeNull();
  });

  it('returns null for every period with a 1-entry history', () => {
    const single: HistoryPoint[] = [{ month: 'Jul 2026', netWorth: 100 }];
    expect(resolvePeriodBounds('1M', single, now)).toBeNull();
    expect(resolvePeriodBounds('3M', single, now)).toBeNull();
    expect(resolvePeriodBounds('6M', single, now)).toBeNull();
    expect(resolvePeriodBounds('YEAR', single, now)).toBeNull();
    expect(resolvePeriodBounds('1Y', single, now)).toBeNull();
  });

  it('returns null for an empty history', () => {
    expect(resolvePeriodBounds('1M', [], now)).toBeNull();
  });

  it('locates the previous-December anchor when it is not at index 0', () => {
    // Series that opens earlier than Dec 2025, so the anchor is mid-array —
    // guards against a findIndex regression that assumed the opening point.
    const longer: HistoryPoint[] = [
      { month: 'Oct 2025', netWorth: 90000 },
      { month: 'Nov 2025', netWorth: 95000 },
      { month: 'Dec 2025', netWorth: 100000 },
      { month: 'Jan 2026', netWorth: 105000 },
      { month: 'Feb 2026', netWorth: 108000 },
    ];
    expect(resolvePeriodBounds('YEAR', longer, now)).toEqual({ startIndex: 2, endIndex: 4 });
  });
});

describe('computePeriodDelta', () => {
  const history: HistoryPoint[] = [
    { month: 'Jan 2026', netWorth: 100000 },
    { month: 'Feb 2026', netWorth: 90000 },
    { month: 'Mar 2026', netWorth: 105000 },
  ];

  it('computes the peso amount as end minus start', () => {
    const delta = computePeriodDelta(history, { startIndex: 0, endIndex: 2 }, 105000);
    expect(delta.amount).toBe(5000);
  });

  it('computes percentage against a balance-derived baseline', () => {
    // amount = 5000, baseline = 105000 - 5000 = 100000, pct = 5%
    const delta = computePeriodDelta(history, { startIndex: 0, endIndex: 2 }, 105000);
    expect(delta.percentage).toBe(5);
  });

  it('handles a negative delta', () => {
    const delta = computePeriodDelta(history, { startIndex: 0, endIndex: 1 }, 90000);
    expect(delta.amount).toBe(-10000);
    // baseline = 90000 - (-10000) = 100000, pct = -10000 / 100000 * 100 = -10%
    expect(delta.percentage).toBe(-10);
  });

  it('guards divide-by-zero baseline to 0', () => {
    // amount = end - start such that currentNetWorth - amount === 0
    const flat: HistoryPoint[] = [
      { month: 'Jan 2026', netWorth: 0 },
      { month: 'Feb 2026', netWorth: 5000 },
    ];
    const delta = computePeriodDelta(flat, { startIndex: 0, endIndex: 1 }, 5000);
    expect(delta.percentage).toBe(0);
  });
});

describe('computeMonthlyChanges', () => {
  it('returns the first-difference series across bounds', () => {
    const history: HistoryPoint[] = [
      { month: 'Jan 2026', netWorth: 100000 },
      { month: 'Feb 2026', netWorth: 90000 },
      { month: 'Mar 2026', netWorth: 105000 },
    ];
    const changes = computeMonthlyChanges(history, { startIndex: 0, endIndex: 2 });
    expect(changes).toEqual([
      { month: 'Feb 2026', change: -10000 },
      { month: 'Mar 2026', change: 15000 },
    ]);
  });

  it('returns a single-entry series for a period of length 1', () => {
    const history: HistoryPoint[] = [
      { month: 'Jun 2026', netWorth: 100000 },
      { month: 'Jul 2026', netWorth: 103000 },
    ];
    const changes = computeMonthlyChanges(history, { startIndex: 0, endIndex: 1 });
    expect(changes).toEqual([{ month: 'Jul 2026', change: 3000 }]);
  });
});

describe('computeStats', () => {
  it('computes peak, average, monthsUp and streak for a mixed period', () => {
    const history: HistoryPoint[] = [
      { month: 'Jan 2026', netWorth: 100000 },
      { month: 'Feb 2026', netWorth: 90000 },
      { month: 'Mar 2026', netWorth: 105000 },
      { month: 'Apr 2026', netWorth: 112000 },
    ];
    const bounds = { startIndex: 0, endIndex: 3 };
    const changes = computeMonthlyChanges(history, bounds);
    const stats = computeStats(changes, history, bounds);

    expect(stats.peak).toEqual({ value: 112000, month: 'Apr 2026' });
    expect(stats.average).toBe(4000); // (-10000 + 15000 + 7000) / 3
    expect(stats.monthsUp).toBe(2);
    expect(stats.monthsTotal).toBe(3);
    expect(stats.streak).toBe(2); // Mar and Apr trailing positive
  });

  it('handles a period containing only negative months', () => {
    const history: HistoryPoint[] = [
      { month: 'Jan 2026', netWorth: 100000 },
      { month: 'Feb 2026', netWorth: 90000 },
      { month: 'Mar 2026', netWorth: 80000 },
    ];
    const bounds = { startIndex: 0, endIndex: 2 };
    const changes = computeMonthlyChanges(history, bounds);
    const stats = computeStats(changes, history, bounds);

    expect(stats.peak).toEqual({ value: 100000, month: 'Jan 2026' });
    expect(stats.average).toBe(-10000);
    expect(stats.monthsUp).toBe(0);
    expect(stats.streak).toBe(0);
  });

  it('handles a period of length 1', () => {
    const history: HistoryPoint[] = [
      { month: 'Jun 2026', netWorth: 100000 },
      { month: 'Jul 2026', netWorth: 103000 },
    ];
    const bounds = { startIndex: 0, endIndex: 1 };
    const changes = computeMonthlyChanges(history, bounds);
    const stats = computeStats(changes, history, bounds);

    expect(stats.monthsTotal).toBe(1);
    expect(stats.monthsUp).toBe(1);
    expect(stats.streak).toBe(1);
    expect(stats.average).toBe(3000);
  });

  it('reports the peak level even when it is not the trailing month', () => {
    // Peak is Feb (mid-period); a later drawdown must not shift peak to the end.
    const history: HistoryPoint[] = [
      { month: 'Jan 2026', netWorth: 100000 },
      { month: 'Feb 2026', netWorth: 130000 },
      { month: 'Mar 2026', netWorth: 90000 },
    ];
    const bounds = { startIndex: 0, endIndex: 2 };
    const changes = computeMonthlyChanges(history, bounds);
    const stats = computeStats(changes, history, bounds);

    expect(stats.peak).toEqual({ value: 130000, month: 'Feb 2026' });
    // Broke the trailing positive streak with March's drawdown.
    expect(stats.streak).toBe(0);
  });
});

describe('computePace', () => {
  const history: HistoryPoint[] = [
    { month: 'Nov 2025', netWorth: 200 },
    { month: 'Dec 2025', netWorth: 500 },
    { month: 'Jan 2026', netWorth: 560 },
    { month: 'Feb 2026', netWorth: 550 },
    { month: 'Mar 2026', netWorth: 540 },
    { month: 'Apr 2026', netWorth: 480 },
    { month: 'May 2026', netWorth: 1000 },
  ];
  const now = new Date(2026, 4, 8);

  it.each([
    ['3M', 150, 3, 'Mar 2026'],
    ['YEAR', 100, 5, 'Jan 2026'],
  ] as const)('averages the period months including the running month for %s', (period, amount, months, fromMonth) => {
    expect(computePace(history, period, now)).toEqual({ amount, months, fromMonth, toMonth: 'May 2026' });

    // The pace is the card's "Avg / month" stat for the same period.
    const bounds = resolvePeriodBounds(period, history, now)!;
    expect(computeStats(computeMonthlyChanges(history, bounds), history, bounds).average).toBe(amount);
  });

  it.each([
    ['3M on a short history', history.slice(-3), '3M'],
    ['1M (one monthly change)', history, '1M'],
    ['1Y without 12 months of history', history, '1Y'],
  ] as const)('has no pace for %s', (_label, series, period) => {
    expect(computePace([...series], period, now)).toBeNull();
  });
});

describe('projectSeries', () => {
  it('projects each falling balance after the anchor across the year boundary', () => {
    expect(projectSeries({ month: 'Nov 2026', netWorth: 100 }, -12.35, 3)).toEqual([
      { month: 'Dec 2026', netWorth: 87.65 },
      { month: 'Jan 2027', netWorth: 75.30 },
      { month: 'Feb 2027', netWorth: 62.95 },
    ]);
  });
});

describe('projectTargetDate', () => {
  it.each([-5.33, 0])('returns not-on-pace for a monthly pace of %s', (pace) => {
    const result = projectTargetDate(pace, 100000, 200000);
    expect(result.kind).toBe('not-on-pace');
  });

  it('returns insufficient-data when there is no pace', () => {
    const result = projectTargetDate(null, 100000, 200000);
    expect(result.kind).toBe('insufficient-data');
  });

  it.each([-5.33, null])('returns met when the target is already reached with pace %s', (pace) => {
    const result = projectTargetDate(pace, 200000, 200000);
    expect(result.kind).toBe('met');
  });

  it('reaches the exact centavo target in two months', () => {
    expect(projectTargetDate(10_000.10, 399_999.80, 420_000)).toMatchObject({
      kind: 'on-pace',
      monthsOut: 2,
    });
  });

  it('gives a date at 1200 months and reports the next month as beyond the horizon', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 8, 12));
      expect(projectTargetDate(1, 100, 1300)).toEqual({
        kind: 'on-pace',
        monthsOut: 1200,
        date: new Date(2126, 11, 1),
      });
      expect(projectTargetDate(1, 100, 1301)).toEqual({ kind: 'beyond-horizon' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('estimates the calendar month reached at the given pace, rounding up partial months', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 0, 31, 12));
      const result = projectTargetDate(5000, 100000, 111000);
      expect(result).toMatchObject({ kind: 'on-pace', monthsOut: 3 });
      if (result.kind === 'on-pace') {
        expect([result.date.getFullYear(), result.date.getMonth() + 1]).toEqual([2026, 4]);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
