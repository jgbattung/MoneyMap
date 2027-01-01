/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  db: {
    incomeTransaction: { aggregate: vi.fn() },
    expenseTransaction: { aggregate: vi.fn() },
  },
}));

import { calculateMonthlyChange } from './net-worth';
import { db } from '@/lib/prisma';

describe('calculateMonthlyChange', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('measures the new month as soon as it starts in the Philippines', async () => {
    // 00:30 on 1 January 2027 in the Philippines, still 31 December 2026 in UTC
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T16:30:00.000Z') });
    vi.mocked(db.incomeTransaction.aggregate).mockResolvedValue({ _sum: { amount: 300 } } as any);
    vi.mocked(db.expenseTransaction.aggregate).mockResolvedValue({ _sum: { amount: 100 } } as any);

    expect(await calculateMonthlyChange('user-123', 1200)).toEqual({ change: 200, percentage: 20 });

    const january = { gte: new Date('2027-01-01T00:00:00.000Z'), lt: new Date('2027-02-01T00:00:00.000Z') };
    expect(vi.mocked(db.incomeTransaction.aggregate).mock.calls[0][0].where?.date).toEqual(january);
    expect(vi.mocked(db.expenseTransaction.aggregate).mock.calls[0][0].where?.date).toEqual(january);
  });
});
