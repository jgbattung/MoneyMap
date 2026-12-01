/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next/headers', () => ({
  headers: vi.fn(() => Promise.resolve(new Headers())),
}));

vi.mock('next/server', async (importActual) => {
  const mod = await importActual<typeof import('next/server')>();
  return {
    ...mod,
    after: (cb: () => unknown) => { void cb(); },
  };
});

vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(),
    },
  },
}));

vi.mock('@/lib/prisma', () => ({
  db: {
    expenseTransaction: { findMany: vi.fn(), update: vi.fn() },
    incomeTransaction: { findMany: vi.fn(), update: vi.fn() },
    transferTransaction: { findMany: vi.fn(), update: vi.fn() },
    expenseSubcategory: { findUnique: vi.fn() },
    financialAccount: { count: vi.fn() },
    expenseType: { count: vi.fn() },
    incomeType: { count: vi.fn() },
    transferType: { count: vi.fn() },
    tag: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/lib/statement-recalculator', () => ({
  onExpenseTransactionChange: vi.fn().mockResolvedValue(undefined),
  onIncomeTransactionChange: vi.fn().mockResolvedValue(undefined),
  onTransferTransactionChange: vi.fn().mockResolvedValue(undefined),
}));

import { PATCH } from './route';
import { auth } from '@/lib/auth';
import { db } from '@/lib/prisma';
import {
  onExpenseTransactionChange,
  onTransferTransactionChange,
} from '@/lib/statement-recalculator';

const USER_ID = 'user-123';
const mockSession = {
  user: { id: USER_ID, name: 'Test User', email: 'test@example.com' },
  session: { id: 'session-abc' },
};

const expenseRow = (id: string, overrides: Record<string, any> = {}) => ({
  id,
  date: new Date('2026-01-10'),
  accountId: `acc-${id}`,
  isInstallment: false,
  isSystemGenerated: false,
  linkedTransfer: null,
  tags: [],
  ...overrides,
});

const transferRow = (id: string, overrides: Record<string, any> = {}) => ({
  id,
  date: new Date('2026-01-05'),
  fromAccountId: `from-${id}`,
  toAccountId: `to-${id}`,
  transferTypeId: 'tt-1',
  feeExpenseId: null,
  tags: [],
  ...overrides,
});

function makeRequest(body: unknown) {
  return new NextRequest('http://localhost/api/transactions/bulk', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function updateArgs(model: { update: any }) {
  return vi.mocked(model.update).mock.calls.map((call: any[]) => call[0]);
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const model of [db.financialAccount, db.expenseType, db.incomeType, db.transferType, db.tag]) {
    vi.mocked(model.count).mockImplementation(((args: any) => Promise.resolve(args.where.id.in.length)) as any);
  }
  vi.mocked(auth.api.getSession).mockResolvedValue(mockSession as any);
  vi.mocked(db.$transaction).mockResolvedValue([] as any);
  vi.mocked(onExpenseTransactionChange).mockResolvedValue(undefined);
  vi.mocked(onTransferTransactionChange).mockResolvedValue(undefined);
});

// Protected Behavior 1: atomic, user-scoped, installment rows rejected
describe('PATCH /api/transactions/bulk - atomicity and authorization', () => {
  it('updates every listed row with a user-scoped where in a single $transaction', async () => {
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue(
      [expenseRow('e1'), expenseRow('e2'), expenseRow('e3')] as any
    );

    const response = await PATCH(makeRequest({
      kind: 'expense',
      ids: ['e1', 'e2', 'e3'],
      action: { type: 'setCategory', categoryId: 'type-2' },
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ updated: 3 });
    expect(vi.mocked(db.expenseTransaction.findMany).mock.calls[0][0]!.where).toEqual({
      id: { in: ['e1', 'e2', 'e3'] },
      userId: USER_ID,
    });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(db.$transaction).mock.calls[0][0]).toHaveLength(3);
    expect(updateArgs(db.expenseTransaction).map((a) => a.where)).toEqual([
      { id: 'e1', userId: USER_ID },
      { id: 'e2', userId: USER_ID },
      { id: 'e3', userId: USER_ID },
    ]);
  });

  it('returns 404 and writes nothing when any id is not the user\'s', async () => {
    // The user-scoped read finds only 2 of the 3 ids.
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue(
      [expenseRow('e1'), expenseRow('e2')] as any
    );

    const response = await PATCH(makeRequest({
      kind: 'expense',
      ids: ['e1', 'e2', 'someone-elses'],
      action: { type: 'setCategory', categoryId: 'type-2' },
    }));

    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe('Transaction not found');
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.expenseTransaction.update).not.toHaveBeenCalled();
  });

  it.each([
    ['an installment parent', { isInstallment: true }],
    ['a system-generated installment row', { isSystemGenerated: true }],
  ])('returns 400 and writes nothing when a row is %s', async (_label, flags) => {
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue(
      [expenseRow('e1'), expenseRow('e2', flags)] as any
    );

    const response = await PATCH(makeRequest({
      kind: 'expense',
      ids: ['e1', 'e2'],
      action: { type: 'addTags', tagIds: ['tag-1'] },
    }));

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("Installment transactions can't be bulk edited");
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

// Protected Behavior 2: add / remove tag
describe('PATCH /api/transactions/bulk - tags', () => {
  it('add tag connects the tags to every row', async () => {
    vi.mocked(db.incomeTransaction.findMany).mockResolvedValue(
      [
        { id: 'i1', date: new Date('2026-01-01'), accountId: 'a', tags: [] },
        { id: 'i2', date: new Date('2026-01-01'), accountId: 'a', tags: [{ id: 'tag-0' }] },
      ] as any
    );

    const response = await PATCH(makeRequest({
      kind: 'income',
      ids: ['i1', 'i2'],
      action: { type: 'addTags', tagIds: ['tag-1', 'tag-2'] },
    }));

    expect(response.status).toBe(200);
    expect(updateArgs(db.incomeTransaction)).toEqual([
      { where: { id: 'i1', userId: USER_ID }, data: { tags: { connect: [{ id: 'tag-1' }, { id: 'tag-2' }] } } },
      { where: { id: 'i2', userId: USER_ID }, data: { tags: { connect: [{ id: 'tag-1' }, { id: 'tag-2' }] } } },
    ]);
  });

  it('add tag returns 404 and writes nothing when a tag is not the user\'s', async () => {
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([expenseRow('e1')] as any);
    vi.mocked(db.tag.count).mockResolvedValue(1);

    const response = await PATCH(makeRequest({
      kind: 'expense',
      ids: ['e1'],
      action: { type: 'addTags', tagIds: ['tag-mine', 'tag-not-mine'] },
    }));

    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe('Tag not found');
    expect(vi.mocked(db.tag.count).mock.calls[0][0]!.where).toEqual({
      id: { in: ['tag-mine', 'tag-not-mine'] },
      userId: USER_ID,
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('add tag rejects the whole batch when any row would exceed 10 tags', async () => {
    const nineTags = Array.from({ length: 9 }, (_, i) => ({ id: `t${i}` }));
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue(
      [expenseRow('e1'), expenseRow('e2', { tags: nineTags })] as any
    );

    const response = await PATCH(makeRequest({
      kind: 'expense',
      ids: ['e1', 'e2'],
      action: { type: 'addTags', tagIds: ['new-1', 'new-2'] },
    }));

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('A transaction can have at most 10 tags');
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.expenseTransaction.update).not.toHaveBeenCalled();
  });

  it('remove tag disconnects only the given tags from every row', async () => {
    vi.mocked(db.transferTransaction.findMany).mockResolvedValue(
      [
        transferRow('t1', { tags: [{ id: 'tag-1' }, { id: 'tag-keep' }] }),
        transferRow('t2', { tags: [{ id: 'tag-1' }] }),
      ] as any
    );

    const response = await PATCH(makeRequest({
      kind: 'transfer',
      ids: ['t1', 't2'],
      action: { type: 'removeTags', tagIds: ['tag-1'] },
    }));

    expect(response.status).toBe(200);
    expect(updateArgs(db.transferTransaction)).toEqual([
      { where: { id: 't1', userId: USER_ID }, data: { tags: { disconnect: [{ id: 'tag-1' }] } } },
      { where: { id: 't2', userId: USER_ID }, data: { tags: { disconnect: [{ id: 'tag-1' }] } } },
    ]);
  });
});

// Protected Behavior 3: set category
describe('PATCH /api/transactions/bulk - set category', () => {
  it('sets the expense type and subcategory on every expense row', async () => {
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([expenseRow('e1'), expenseRow('e2')] as any);
    vi.mocked(db.expenseSubcategory.findUnique).mockResolvedValue({ expenseTypeId: 'type-2' } as any);

    const response = await PATCH(makeRequest({
      kind: 'expense',
      ids: ['e1', 'e2'],
      action: { type: 'setCategory', categoryId: 'type-2', subcategoryId: 'sub-2' },
    }));

    expect(response.status).toBe(200);
    expect(updateArgs(db.expenseTransaction).map((a) => a.data)).toEqual([
      { expenseTypeId: 'type-2', expenseSubcategoryId: 'sub-2' },
      { expenseTypeId: 'type-2', expenseSubcategoryId: 'sub-2' },
    ]);
  });

  it('clears the subcategory when none is given', async () => {
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([expenseRow('e1')] as any);

    const response = await PATCH(makeRequest({
      kind: 'expense',
      ids: ['e1'],
      action: { type: 'setCategory', categoryId: 'type-2' },
    }));

    expect(response.status).toBe(200);
    expect(updateArgs(db.expenseTransaction)[0].data).toEqual({
      expenseTypeId: 'type-2',
      expenseSubcategoryId: null,
    });
  });

  it('sets the income type on every income row', async () => {
    vi.mocked(db.incomeTransaction.findMany).mockResolvedValue(
      [
        { id: 'i1', date: new Date('2026-01-01'), accountId: 'a', tags: [] },
        { id: 'i2', date: new Date('2026-01-01'), accountId: 'a', tags: [] },
      ] as any
    );

    const response = await PATCH(makeRequest({
      kind: 'income',
      ids: ['i1', 'i2'],
      action: { type: 'setCategory', categoryId: 'inc-type-2' },
    }));

    expect(response.status).toBe(200);
    expect(updateArgs(db.incomeTransaction).map((a) => a.data)).toEqual([
      { incomeTypeId: 'inc-type-2' },
      { incomeTypeId: 'inc-type-2' },
    ]);
  });

  it('rejects a subcategory that belongs to another expense type and writes nothing', async () => {
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([expenseRow('e1')] as any);
    vi.mocked(db.expenseSubcategory.findUnique).mockResolvedValue({ expenseTypeId: 'type-other' } as any);

    const response = await PATCH(makeRequest({
      kind: 'expense',
      ids: ['e1'],
      action: { type: 'setCategory', categoryId: 'type-2', subcategoryId: 'sub-of-other' },
    }));

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Subcategory does not belong to the selected expense type');
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('rejects set category on transfers and writes nothing', async () => {
    const response = await PATCH(makeRequest({
      kind: 'transfer',
      ids: ['t1'],
      action: { type: 'setCategory', categoryId: 'tt-2' },
    }));

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("Category can't be changed on transfers");
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

// Protected Behavior 4: set date
describe('PATCH /api/transactions/bulk - set date', () => {
  it('updates every transfer and its fee expense, then recalculates statements with each old date', async () => {
    const oldT1 = new Date('2026-01-05');
    const oldT2 = new Date('2026-02-07');
    vi.mocked(db.transferTransaction.findMany).mockResolvedValue(
      [
        transferRow('t1', { date: oldT1, feeExpenseId: 'fee-1' }),
        transferRow('t2', { date: oldT2 }),
      ] as any
    );

    const response = await PATCH(makeRequest({
      kind: 'transfer',
      ids: ['t1', 't2'],
      action: { type: 'setDate', date: '2026-03-15' },
    }));

    const newDate = new Date('2026-03-15');
    expect(response.status).toBe(200);
    expect(vi.mocked(db.$transaction).mock.calls[0][0]).toHaveLength(3);
    expect(updateArgs(db.transferTransaction)).toEqual([
      { where: { id: 't1', userId: USER_ID }, data: { date: newDate } },
      { where: { id: 't2', userId: USER_ID }, data: { date: newDate } },
    ]);
    expect(updateArgs(db.expenseTransaction)).toEqual([
      { where: { id: 'fee-1', userId: USER_ID }, data: { date: newDate } },
    ]);
    await vi.waitFor(() => expect(onTransferTransactionChange).toHaveBeenCalledTimes(2));
    expect(onTransferTransactionChange).toHaveBeenCalledWith('from-t1', 'to-t1', 'tt-1', newDate, oldT1);
    expect(onTransferTransactionChange).toHaveBeenCalledWith('from-t2', 'to-t2', 'tt-1', newDate, oldT2);
  });

  it('updates every expense and recalculates its account statement with the row\'s old date', async () => {
    const oldE1 = new Date('2026-01-10');
    const oldE2 = new Date('2026-02-20');
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue(
      [expenseRow('e1', { date: oldE1 }), expenseRow('e2', { date: oldE2 })] as any
    );

    const response = await PATCH(makeRequest({
      kind: 'expense',
      ids: ['e1', 'e2'],
      action: { type: 'setDate', date: '2026-03-15' },
    }));

    const newDate = new Date('2026-03-15');
    expect(response.status).toBe(200);
    expect(updateArgs(db.expenseTransaction).map((a) => a.data)).toEqual([
      { date: newDate },
      { date: newDate },
    ]);
    await vi.waitFor(() => expect(onExpenseTransactionChange).toHaveBeenCalledTimes(2));
    expect(onExpenseTransactionChange).toHaveBeenCalledWith('acc-e1', newDate, oldE1);
    expect(onExpenseTransactionChange).toHaveBeenCalledWith('acc-e2', newDate, oldE2);
  });

  it('rejects a transfer fee expense row and writes nothing', async () => {
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue(
      [expenseRow('e1'), expenseRow('fee-1', { linkedTransfer: { id: 't1' } })] as any
    );

    const response = await PATCH(makeRequest({
      kind: 'expense',
      ids: ['e1', 'fee-1'],
      action: { type: 'setDate', date: '2026-03-15' },
    }));

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Transfer fee dates follow their transfer');
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(onExpenseTransactionChange).not.toHaveBeenCalled();
  });
});

// Protected Behavior 8: regression for F2 (server-local "today" rejected the user's today)
describe('PATCH /api/transactions/bulk - set date on a UTC server', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts the user\'s today (UTC+8) while the server clock is still on the previous UTC day', async () => {
    // Server-local 2026-12-01 20:00 (= 2026-12-01T20:00:00Z on Vercel's UTC clock), already
    // 2026-12-02 04:00 for the user. Built in local time because process.env.TZ cannot be
    // changed inside a vitest worker, so this holds on any machine timezone.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 1, 20, 0, 0));
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([expenseRow('e1')] as any);

    const response = await PATCH(makeRequest({
      kind: 'expense',
      ids: ['e1'],
      action: { type: 'setDate', date: '2026-12-02' },
    }));

    expect(response.status).toBe(200);
    expect(updateArgs(db.expenseTransaction)).toEqual([
      { where: { id: 'e1', userId: USER_ID }, data: { date: new Date('2026-12-02') } },
    ]);
  });
});
