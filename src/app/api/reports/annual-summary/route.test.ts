/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({ headers: vi.fn(() => Promise.resolve(new Headers())) }));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: vi.fn() } } }));
vi.mock('@/lib/prisma', () => ({ db: { $queryRaw: vi.fn() } }));

import { GET } from './route';
import { auth } from '@/lib/auth';
import { db } from '@/lib/prisma';

describe('GET /api/reports/annual-summary', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the new month as soon as it starts in the Philippines, and no later month', async () => {
    // 00:30 on 1 January 2027 in the Philippines, still 31 December 2026 in UTC
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T16:30:00.000Z') });
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'user-123' } } as any);
    vi.mocked(db.$queryRaw)
      .mockResolvedValueOnce([{ year: 2027, month: 1, total: 500 }] as any)
      .mockResolvedValueOnce([
        { year: 2026, month: 12, total: 40 },
        { year: 2027, month: 2, total: 99 },
      ] as any);

    const { years } = await (await GET()).json();

    expect(years.map((y: any) => [y.year, y.months.map((m: any) => m.month)])).toEqual([
      [2027, [1]],
      [2026, [12]],
    ]);
  });
});
