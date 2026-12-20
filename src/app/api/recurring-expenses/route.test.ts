/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next/headers', () => ({
  headers: vi.fn(() => Promise.resolve(new Headers())),
}));

vi.mock('@/lib/auth', () => ({
  auth: { api: { getSession: vi.fn() } },
}));

vi.mock('@/lib/prisma', () => ({
  db: {
    recurringExpense: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    financialAccount: { count: vi.fn() },
    expenseType: { count: vi.fn() },
    expenseSubcategory: { findUnique: vi.fn() },
  },
}));

import { GET, POST } from './route';
import { PATCH, DELETE } from './[id]/route';
import { auth } from '@/lib/auth';
import { db } from '@/lib/prisma';

// 2027-03-09 16:30 UTC is 2027-03-10 00:30 in the Philippines: the UTC day and the PH day differ,
// so a route that used the UTC day as "today" would accept 2027-03-09 and compute different defaults.
// 2027-03-10 is a Wednesday.
const NOW = new Date('2027-03-09T16:30:00.000Z');
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

const mockSession = { user: { id: 'user-123' }, session: { id: 's' } };
const CLIENT_ID = '3f2b8c4e-6d1a-4b7f-9e2c-8a5d0f1b2c3d';

const createBody = {
  name: 'Netflix',
  amount: '549.00',
  accountId: 'acc-1',
  expenseTypeId: 'etype-1',
  expenseSubcategoryId: null,
  description: null,
  frequency: 'MONTHLY',
  dayOfWeek: null,
  dayOfMonth: 15,
  monthOfYear: null,
};

// Full edit body matching storedRule's schedule (monthly on the 15th).
const editBody = { ...createBody };

function storedRule(overrides: Record<string, unknown> = {}) {
  return {
    id: 'rule-1',
    userId: 'user-123',
    accountId: 'acc-1',
    expenseTypeId: 'etype-1',
    expenseSubcategoryId: null,
    name: 'Netflix',
    amount: '549.00',
    description: null,
    frequency: 'MONTHLY',
    dayOfWeek: null,
    dayOfMonth: 15,
    monthOfYear: null,
    nextChargeDate: day('2027-01-15'), // in the past: the cron has not caught up
    lastPostedDate: null,
    isPaused: false,
    ...overrides,
  };
}

function req(method: string, body?: unknown) {
  return new NextRequest('http://localhost/api/recurring-expenses', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const idParams = { params: Promise.resolve({ id: 'rule-1' }) };

const createData = () => vi.mocked(db.recurringExpense.create).mock.calls[0][0].data as any;
const updateArgs = () => vi.mocked(db.recurringExpense.update).mock.calls[0][0] as any;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.mocked(auth.api.getSession).mockResolvedValue(mockSession as any);
  vi.mocked(db.financialAccount.count as any).mockResolvedValue(1);
  vi.mocked(db.expenseType.count as any).mockResolvedValue(1);
  vi.mocked(db.recurringExpense.create as any).mockImplementation(async (args: any) => ({
    id: 'rule-new',
    ...args.data,
  }));
  vi.mocked(db.recurringExpense.update as any).mockImplementation(async (args: any) => ({
    id: 'rule-1',
    ...args.data,
  }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('session checks (AC17)', () => {
  it.each([
    ['GET', () => GET()],
    ['POST', () => POST(req('POST', createBody))],
    ['PATCH', () => PATCH(req('PATCH', editBody), idParams)],
    ['DELETE', () => DELETE(req('DELETE'), idParams)],
  ])('%s returns 401 without a session and touches no rule', async (_method, call) => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
    expect((await call()).status).toBe(401);
    expect(db.recurringExpense.findMany).not.toHaveBeenCalled();
    expect(db.recurringExpense.create).not.toHaveBeenCalled();
    expect(db.recurringExpense.update).not.toHaveBeenCalled();
    expect(db.recurringExpense.delete).not.toHaveBeenCalled();
  });
});

describe('GET /api/recurring-expenses', () => {
  it('reads only the signed-in user rules and returns exactly that query result', async () => {
    const rows = [{ id: 'r1', name: 'Netflix' }, { id: 'r2', name: 'Gym' }];
    vi.mocked(db.recurringExpense.findMany as any).mockResolvedValue(rows);

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(rows);
    expect(vi.mocked(db.recurringExpense.findMany).mock.calls[0][0]).toMatchObject({
      where: { userId: 'user-123' },
    });
  });
});

describe('POST /api/recurring-expenses (AC1, AC2)', () => {
  it('creates the rule with an explicitly chosen occurrence stored as sent', async () => {
    const res = await POST(req('POST', { ...createBody, nextChargeDate: '2027-04-15' }));

    expect(res.status).toBe(201);
    expect(createData()).toMatchObject({
      userId: 'user-123',
      accountId: 'acc-1',
      expenseTypeId: 'etype-1',
      name: 'Netflix',
      amount: '549.00',
      frequency: 'MONTHLY',
      dayOfMonth: 15,
      dayOfWeek: null,
      monthOfYear: null,
      nextChargeDate: day('2027-04-15'),
      lastPostedDate: null,
      isPaused: false,
    });
    expect((await res.json()).id).toBe('rule-new');
  });

  it.each([
    [
      'weekly on Friday',
      { frequency: 'WEEKLY', dayOfWeek: 5, dayOfMonth: null, monthOfYear: null },
      { frequency: 'WEEKLY', dayOfWeek: 5, dayOfMonth: null, monthOfYear: null, nextChargeDate: day('2027-03-12') },
    ],
    [
      'yearly on Jun 30',
      { frequency: 'YEARLY', dayOfWeek: null, dayOfMonth: 30, monthOfYear: 6 },
      { frequency: 'YEARLY', dayOfWeek: null, dayOfMonth: 30, monthOfYear: 6, nextChargeDate: day('2027-06-30') },
    ],
  ])('creates a %s rule with its owned subcategory and notes', async (_label, schedule, expected) => {
    vi.mocked(db.expenseSubcategory.findUnique as any).mockResolvedValue({
      id: 'sub-1',
      expenseTypeId: 'etype-1',
      userId: 'user-123',
    });

    const res = await POST(
      req('POST', { ...createBody, ...schedule, expenseSubcategoryId: 'sub-1', description: 'Family plan' })
    );

    expect(res.status).toBe(201);
    expect(createData()).toMatchObject({
      ...expected,
      userId: 'user-123',
      expenseSubcategoryId: 'sub-1',
      description: 'Family plan',
    });
    expect(await res.json()).toMatchObject({ id: 'rule-new', expenseSubcategoryId: 'sub-1', description: 'Family plan' });
  });

  it('defaults the next charge date to the first occurrence on or after today in PH', async () => {
    // PH today is Mar 10; the UTC day is still Mar 9.
    await POST(req('POST', { ...createBody, dayOfMonth: 10 }));
    expect(createData().nextChargeDate).toEqual(day('2027-03-10'));
  });

  it('defaults to next month when this month occurrence has passed', async () => {
    await POST(req('POST', { ...createBody, dayOfMonth: 9 }));
    expect(createData().nextChargeDate).toEqual(day('2027-04-09'));
  });

  it.each([
    ['a date before today (PH)', { dayOfMonth: 9, nextChargeDate: '2027-03-09' }],
    ['a date off the schedule', { nextChargeDate: '2027-03-16' }],
    // Apr 31 rolls over to May 1: after PH today and on the day-1 schedule, so only the
    // calendar round-trip check rejects it.
    ['an impossible rollover date', { dayOfMonth: 1, nextChargeDate: '2027-04-31' }],
    ['an unparsable date', { nextChargeDate: '2027-13-01' }],
    ['a zero amount', { amount: '0' }],
    ['an amount with 3 decimal places', { amount: '1.234' }],
    ['weekly without a day of week', { frequency: 'WEEKLY', dayOfMonth: null, dayOfWeek: null }],
    ['monthly without a day of month', { dayOfMonth: null }],
    ['yearly Apr 31', { frequency: 'YEARLY', monthOfYear: 4, dayOfMonth: 31 }],
  ])('returns 400 and creates nothing for %s', async (_label, overrides) => {
    const res = await POST(req('POST', { ...createBody, ...overrides }));
    expect(res.status).toBe(400);
    expect(db.recurringExpense.create).not.toHaveBeenCalled();
  });

  it('returns 200 with the existing rule, creating no second row, when the client id already exists for this user', async () => {
    const existing = { id: CLIENT_ID, name: 'Netflix', userId: 'user-123' };
    vi.mocked(db.recurringExpense.create as any).mockRejectedValue(
      Object.assign(new Error('unique'), { code: 'P2002' })
    );
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(existing);

    const res = await POST(req('POST', { ...createBody, id: CLIENT_ID }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(existing);
    expect(createData().id).toBe(CLIENT_ID);
    expect(db.recurringExpense.create).toHaveBeenCalledTimes(1);
    expect(vi.mocked(db.recurringExpense.findFirst).mock.calls[0][0]).toMatchObject({
      where: { id: CLIENT_ID, userId: 'user-123' },
    });
  });

  it('returns 409 when the client id belongs to another user', async () => {
    vi.mocked(db.recurringExpense.create as any).mockRejectedValue(
      Object.assign(new Error('unique'), { code: 'P2002' })
    );
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(null);

    const res = await POST(req('POST', { ...createBody, id: CLIENT_ID }));

    expect(res.status).toBe(409);
  });
});

describe('POST retried across PH midnight (Regression F19)', () => {
  // A fake of the persistence boundary: `create` inserts or throws P2002 on a taken id like
  // Prisma; `findFirst` returns the row matching every field of its `where`.
  function fakeTable(initial: Array<Record<string, any>> = []) {
    const rows: Array<Record<string, any>> = [...initial];
    vi.mocked(db.recurringExpense.create as any).mockImplementation(async ({ data }: any) => {
      if (rows.some((r) => r.id === data.id)) {
        throw Object.assign(new Error('unique'), { code: 'P2002' });
      }
      const row = { ...data };
      rows.push(row);
      return { ...row };
    });
    vi.mocked(db.recurringExpense.findFirst as any).mockImplementation(async ({ where }: any) => {
      const row = rows.find((r) => Object.entries(where).every(([k, v]) => r[k] === v));
      return row ? { ...row } : null;
    });
    return rows;
  }

  // Monthly on the 20th with the 20th chosen: valid until 16:00 UTC (PH midnight), past after it.
  const body = { ...createBody, dayOfMonth: 20, nextChargeDate: '2027-03-20' };
  const BEFORE_PH_MIDNIGHT = new Date('2027-03-20T15:59:00.000Z');
  const AFTER_PH_MIDNIGHT = new Date('2027-03-20T16:01:00.000Z');

  it('returns 200 with the committed rule and creates nothing when the same id and body are retried after PH midnight', async () => {
    const rows = fakeTable();
    vi.setSystemTime(BEFORE_PH_MIDNIGHT);
    expect((await POST(req('POST', { ...body, id: CLIENT_ID }))).status).toBe(201);

    vi.setSystemTime(AFTER_PH_MIDNIGHT);
    const res = await POST(req('POST', { ...body, id: CLIENT_ID }));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: CLIENT_ID, userId: 'user-123', nextChargeDate: '2027-03-20T00:00:00.000Z' });
    expect(rows).toHaveLength(1);
  });

  it.each([
    ['an id that was never created', '9a1c2d3e-4f5a-4b6c-8d7e-0f1a2b3c4d5e'],
    ["another user's id", CLIENT_ID],
  ])('still returns 400 and creates nothing after PH midnight for %s', async (_label, id) => {
    const rows = fakeTable([{ id: CLIENT_ID, userId: 'user-999', name: 'Other' }]);
    vi.setSystemTime(AFTER_PH_MIDNIGHT);

    const res = await POST(req('POST', { ...body, id }));

    expect(res.status).toBe(400);
    expect(await res.json()).not.toHaveProperty('id');
    expect(rows).toHaveLength(1);
  });
});

describe('POST ownership (AC17)', () => {
  it("returns 404 and creates nothing for another user's account", async () => {
    vi.mocked(db.financialAccount.count as any).mockResolvedValue(0);
    const res = await POST(req('POST', createBody));
    expect(res.status).toBe(404);
    expect(db.recurringExpense.create).not.toHaveBeenCalled();
    expect(vi.mocked(db.financialAccount.count).mock.calls[0][0]).toMatchObject({
      where: { userId: 'user-123' },
    });
  });

  it("returns 404 and creates nothing for another user's category", async () => {
    vi.mocked(db.expenseType.count as any).mockResolvedValue(0);
    const res = await POST(req('POST', createBody));
    expect(res.status).toBe(404);
    expect(db.recurringExpense.create).not.toHaveBeenCalled();
    expect(vi.mocked(db.expenseType.count).mock.calls[0][0]).toMatchObject({
      where: { userId: 'user-123' },
    });
  });

  it("returns 404 and creates nothing for another user's subcategory", async () => {
    vi.mocked(db.expenseSubcategory.findUnique as any).mockResolvedValue(null);
    const res = await POST(req('POST', { ...createBody, expenseSubcategoryId: 'sub-foreign' }));
    expect(res.status).toBe(404);
    expect(db.recurringExpense.create).not.toHaveBeenCalled();
    expect(vi.mocked(db.expenseSubcategory.findUnique).mock.calls[0][0]).toMatchObject({
      where: { id: 'sub-foreign', userId: 'user-123' },
    });
  });
});

describe('PATCH /api/recurring-expenses/[id] edit (AC4)', () => {
  it('a rename and amount change on a rule with a past next date succeeds and leaves the date untouched', async () => {
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(storedRule());

    const res = await PATCH(req('PATCH', { ...editBody, name: 'Netflix Premium', amount: '649.00' }), idParams);

    expect(res.status).toBe(200);
    expect(updateArgs().where).toMatchObject({ id: 'rule-1', userId: 'user-123' });
    expect(updateArgs().data).toMatchObject({
      name: 'Netflix Premium',
      amount: '649.00',
      nextChargeDate: day('2027-01-15'),
    });
  });

  it('a schedule change without a date recomputes to the first new occurrence on or after today', async () => {
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(storedRule());

    await PATCH(req('PATCH', { ...editBody, dayOfMonth: 10 }), idParams);

    expect(updateArgs().data.nextChargeDate).toEqual(day('2027-03-10'));
  });

  it('a schedule change without a date skips occurrences on or before lastPostedDate', async () => {
    // Charged today (Wed Mar 10); moving to weekly Wednesday must not land on today again.
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(
      storedRule({ nextChargeDate: day('2027-04-15'), lastPostedDate: day('2027-03-10') })
    );

    await PATCH(req('PATCH', { ...editBody, frequency: 'WEEKLY', dayOfWeek: 3, dayOfMonth: null }), idParams);

    expect(updateArgs().data).toMatchObject({
      frequency: 'WEEKLY',
      dayOfWeek: 3,
      dayOfMonth: null,
      nextChargeDate: day('2027-03-17'),
    });
  });

  it('a sent valid date is stored as sent', async () => {
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(storedRule());

    const res = await PATCH(req('PATCH', { ...editBody, nextChargeDate: '2027-05-15' }), idParams);

    expect(res.status).toBe(200);
    expect(updateArgs().data.nextChargeDate).toEqual(day('2027-05-15'));
  });

  it.each([
    ['before today (PH)', storedRule({ dayOfMonth: 9 }), { dayOfMonth: 9, nextChargeDate: '2027-03-09' }],
    ['off the schedule', storedRule(), { nextChargeDate: '2027-03-16' }],
    // Apr 31 rolls over to May 1, a future day-1 occurrence: only the round-trip check rejects it.
    ['an impossible rollover date', storedRule({ dayOfMonth: 1 }), { dayOfMonth: 1, nextChargeDate: '2027-04-31' }],
    ['an unparsable date', storedRule(), { nextChargeDate: '2027-01-32' }],
    [
      'on the lastPostedDate',
      storedRule({ dayOfMonth: 10, nextChargeDate: day('2027-04-10'), lastPostedDate: day('2027-03-10') }),
      { dayOfMonth: 10, nextChargeDate: '2027-03-10' },
    ],
  ])('returns 400 and writes nothing for a sent date %s', async (_label, stored, overrides) => {
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(stored);

    const res = await PATCH(req('PATCH', { ...editBody, ...overrides }), idParams);

    expect(res.status).toBe(400);
    expect(db.recurringExpense.update).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/recurring-expenses/[id] pause and resume (AC5)', () => {
  it('pausing sets isPaused and keeps the next charge date', async () => {
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(
      storedRule({ nextChargeDate: day('2027-03-15') })
    );

    const res = await PATCH(req('PATCH', { isPaused: true }), idParams);

    expect(res.status).toBe(200);
    expect(updateArgs().where).toMatchObject({ id: 'rule-1', userId: 'user-123' });
    expect(updateArgs().data).toEqual({ isPaused: true });
  });

  it('resuming moves the next date to the first occurrence on or after today, skipping paused occurrences', async () => {
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(
      storedRule({ isPaused: true, nextChargeDate: day('2027-01-15'), lastPostedDate: day('2026-12-15') })
    );

    await PATCH(req('PATCH', { isPaused: false }), idParams);

    expect(updateArgs().data).toEqual({ isPaused: false, nextChargeDate: day('2027-03-15') });
  });

  it('resuming never lands on or before lastPostedDate', async () => {
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(
      storedRule({
        isPaused: true,
        frequency: 'WEEKLY',
        dayOfWeek: 3,
        dayOfMonth: null,
        nextChargeDate: day('2027-03-17'),
        lastPostedDate: day('2027-03-10'),
      })
    );

    await PATCH(req('PATCH', { isPaused: false }), idParams);

    expect(updateArgs().data).toEqual({ isPaused: false, nextChargeDate: day('2027-03-17') });
  });
});

describe('PATCH under a concurrent change (Regression F12)', () => {
  // A one-row fake of the persistence boundary with compare-and-set semantics: `update`
  // matches only when every field in its `where` equals the current row, else throws P2025
  // like Prisma. `onRead` simulates another request committing right after PATCH's read.
  function fakeRow(initial: Record<string, unknown>, onRead: (row: Record<string, any>) => void) {
    const row: Record<string, any> = { ...initial };
    const same = (a: unknown, b: unknown) =>
      a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;
    vi.mocked(db.recurringExpense.findFirst as any).mockImplementation(async () => {
      const snapshot = { ...row };
      onRead(row);
      return snapshot;
    });
    vi.mocked(db.recurringExpense.update as any).mockImplementation(async ({ where, data }: any) => {
      if (!Object.entries(where).every(([k, v]) => same(row[k], v))) {
        throw Object.assign(new Error('Record to update not found'), { code: 'P2025' });
      }
      Object.assign(row, data);
      return { ...row };
    });
    return row;
  }

  it('a resume that read the old schedule recomputes from the edited row, so the next date is on the current schedule', async () => {
    // Paused weekly Monday. Right after the resume reads it, an edit commits monthly on the 20th.
    // Computed from the stale read the resume would store Mon Mar 15; from the current row, Mar 20.
    let reads = 0;
    const row = fakeRow(
      storedRule({ isPaused: true, frequency: 'WEEKLY', dayOfWeek: 1, dayOfMonth: null, nextChargeDate: day('2027-02-01') }),
      (current) => {
        if (reads++ === 0) {
          Object.assign(current, { frequency: 'MONTHLY', dayOfWeek: null, dayOfMonth: 20, nextChargeDate: day('2027-03-20') });
        }
      }
    );

    const res = await PATCH(req('PATCH', { isPaused: false }), idParams);

    expect(res.status).toBe(200);
    expect(row).toMatchObject({ isPaused: false, frequency: 'MONTHLY', dayOfMonth: 20 });
    expect(row.nextChargeDate).toEqual(day('2027-03-20'));
  });

  it('returns 409 and writes nothing when the rule changes before each of 3 attempts', async () => {
    let reads = 0;
    const row = fakeRow(storedRule({ isPaused: true }), (current) => {
      reads++;
      current.nextChargeDate = day(`2027-0${3 + reads}-15`); // another writer moves it every time
    });

    const res = await PATCH(req('PATCH', { isPaused: false }), idParams);

    expect(res.status).toBe(409);
    expect(db.recurringExpense.update).toHaveBeenCalledTimes(3);
    expect(row.isPaused).toBe(true);
  });
});

describe('PATCH and DELETE ownership (AC17)', () => {
  it("PATCH of another user's rule returns 404 and writes nothing", async () => {
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(null);

    const res = await PATCH(req('PATCH', editBody), idParams);

    expect(res.status).toBe(404);
    expect(db.recurringExpense.update).not.toHaveBeenCalled();
    expect(vi.mocked(db.recurringExpense.findFirst).mock.calls[0][0]).toMatchObject({
      where: { id: 'rule-1', userId: 'user-123' },
    });
  });

  it("pause of another user's rule returns 404 and writes nothing", async () => {
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(null);
    const res = await PATCH(req('PATCH', { isPaused: true }), idParams);
    expect(res.status).toBe(404);
    expect(db.recurringExpense.update).not.toHaveBeenCalled();
  });

  it.each([
    ['account', () => vi.mocked(db.financialAccount.count as any).mockResolvedValue(0), {}],
    ['category', () => vi.mocked(db.expenseType.count as any).mockResolvedValue(0), {}],
    [
      'subcategory',
      // The subcategory exists under another user: only a lookup scoped to the caller misses it.
      () =>
        vi.mocked(db.expenseSubcategory.findUnique as any).mockImplementation(async ({ where }: any) =>
          where.userId === 'user-123' ? null : { id: 'sub-foreign', expenseTypeId: 'etype-1', userId: 'user-999' }
        ),
      { expenseSubcategoryId: 'sub-foreign' },
    ],
  ])("an edit with another user's %s returns 404 and writes nothing", async (_ref, arrange, overrides) => {
    vi.mocked(db.recurringExpense.findFirst as any).mockResolvedValue(storedRule());
    arrange();

    const res = await PATCH(req('PATCH', { ...editBody, ...overrides }), idParams);

    expect(res.status).toBe(404);
    expect(db.recurringExpense.update).not.toHaveBeenCalled();
  });

  it("DELETE of another user's rule returns 404", async () => {
    vi.mocked(db.recurringExpense.delete as any).mockRejectedValue(
      Object.assign(new Error('not found'), { code: 'P2025' })
    );

    const res = await DELETE(req('DELETE'), idParams);

    expect(res.status).toBe(404);
    expect(vi.mocked(db.recurringExpense.delete).mock.calls[0][0]).toEqual({
      where: { id: 'rule-1', userId: 'user-123' },
    });
  });
});
