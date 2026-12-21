/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

// Only the database is replaced. Crypto, the schedule module and the statement
// recalculator are the real ones.
vi.mock('@/lib/prisma', () => ({
  db: {
    recurringExpense: { findMany: vi.fn(), update: vi.fn() },
    financialAccount: { update: vi.fn(), findUnique: vi.fn() },
    expenseTransaction: { create: vi.fn(), aggregate: vi.fn() },
    incomeTransaction: { aggregate: vi.fn() },
    transferTransaction: { aggregate: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { POST } from './route';
import { db } from '@/lib/prisma';

const SECRET = 'cron-secret-a';
const utc = (day: string) => new Date(`${day}T00:00:00.000Z`);

function call(authorization?: string) {
  return POST(
    new NextRequest('http://localhost/api/cron/process-recurring-expenses', {
      method: 'POST',
      headers: authorization ? { authorization } : {},
    }),
  );
}
const authorized = () => call(`Bearer ${SECRET}`);

const makeRule = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  userId: 'user-1',
  accountId: 'acc-1',
  expenseTypeId: 'type-1',
  expenseSubcategoryId: 'sub-1',
  name: 'Netflix',
  amount: '549.50',
  description: 'Family plan',
  frequency: 'MONTHLY',
  dayOfWeek: null,
  dayOfMonth: 21,
  monthOfYear: null,
  nextChargeDate: utc('2026-12-21'),
  lastPostedDate: null,
  isPaused: false,
  account: { accountType: 'SAVINGS' },
  ...overrides,
});

const dueRules = (...rules: ReturnType<typeof makeRule>[]) =>
  vi.mocked(db.recurringExpense.findMany).mockResolvedValue(rules as any);

/** Each batch handed to the database, as [operation, arguments] pairs. */
const batches = () => vi.mocked(db.$transaction).mock.calls.map((c) => c[0] as unknown as [string, any][]);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('CRON_SECRET', SECRET);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-21T00:00:00.000Z'));
  vi.spyOn(console, 'error').mockImplementation(() => {});

  vi.mocked(db.financialAccount.update).mockImplementation(((args: any) => ['account.update', args]) as any);
  vi.mocked(db.expenseTransaction.create).mockImplementation(((args: any) => ['expense.create', args]) as any);
  vi.mocked(db.recurringExpense.update).mockImplementation(((args: any) => ['rule.update', args]) as any);
  vi.mocked(db.$transaction).mockResolvedValue([] as any);
  dueRules();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('POST /api/cron/process-recurring-expenses - authorization', () => {
  it.each([
    ['a missing header', undefined],
    ['the bare secret without the Bearer prefix', SECRET],
    ['another scheme', `Basic ${SECRET}`],
    ['a wrong token of the same length', 'Bearer cron-secret-b'],
    ['a token with equal characters but more bytes', 'Bearer cron-secret-é'],
  ])('rejects %s with 401 and reads nothing', async (_label, header) => {
    const response = await call(header);

    expect(response.status).toBe(401);
    expect(db.recurringExpense.findMany).not.toHaveBeenCalled();
  });

  it('accepts Bearer with the secret', async () => {
    const response = await authorized();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, processed: 0, posted: 0, results: [] });
  });
});

describe('POST /api/cron/process-recurring-expenses - posting', () => {
  it('posts a due rule as one batch: debit, expense dated the due day, guarded rule advance', async () => {
    dueRules(makeRule('rule-1'));

    const response = await authorized();

    expect(batches()).toEqual([
      [
        [
          'account.update',
          { where: { id: 'acc-1', userId: 'user-1' }, data: { currentBalance: { decrement: '549.50' } } },
        ],
        [
          'expense.create',
          {
            data: {
              id: 'rec_rule-1_20261221',
              userId: 'user-1',
              accountId: 'acc-1',
              expenseTypeId: 'type-1',
              expenseSubcategoryId: 'sub-1',
              name: 'Netflix',
              amount: '549.50',
              description: 'Family plan',
              date: utc('2026-12-21'),
              recurringExpenseId: 'rule-1',
              isInstallment: false,
              isSystemGenerated: false,
            },
          },
        ],
        [
          'rule.update',
          {
            where: { id: 'rule-1', userId: 'user-1', nextChargeDate: utc('2026-12-21'), isPaused: false },
            data: { nextChargeDate: utc('2027-01-21'), lastPostedDate: utc('2026-12-21') },
          },
        ],
      ],
    ]);
    expect(await response.json()).toEqual({
      success: true,
      processed: 1,
      posted: 1,
      results: [{ id: 'rule-1', posted: 1, skipped: 0, failed: 0 }],
    });
  });

  it('catches up a day-31 rule oldest first, each month in its own batch on its own clamped day', async () => {
    vi.setSystemTime(new Date('2027-03-31T00:00:00.000Z'));
    dueRules(makeRule('rule-1', { dayOfMonth: 31, nextChargeDate: utc('2027-01-31') }));

    const response = await authorized();

    const posted = batches().map(([, [, create], [, advance]]) => [
      create.data.id,
      create.data.date,
      advance.where.nextChargeDate,
      advance.data.nextChargeDate,
    ]);
    expect(posted).toEqual([
      ['rec_rule-1_20270131', utc('2027-01-31'), utc('2027-01-31'), utc('2027-02-28')],
      ['rec_rule-1_20270228', utc('2027-02-28'), utc('2027-02-28'), utc('2027-03-31')],
      ['rec_rule-1_20270331', utc('2027-03-31'), utc('2027-03-31'), utc('2027-04-30')],
    ]);
    expect((await response.json()).results).toEqual([{ id: 'rule-1', posted: 3, skipped: 0, failed: 0 }]);
  });

  it('stops a duplicate, stale or failing rule at that occurrence and still posts the others', async () => {
    // Every rule is two occurrences behind, so continuing past an error would attempt a second batch.
    const behind = { nextChargeDate: utc('2026-11-21') };
    dueRules(
      makeRule('duplicate', behind),
      makeRule('stale', behind),
      makeRule('broken', behind),
      makeRule('healthy', behind),
    );
    const errors: Record<string, Error> = {
      duplicate: Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
      stale: Object.assign(new Error('Record not found'), { code: 'P2025' }),
      broken: new Error('connection lost'),
    };
    vi.mocked(db.$transaction).mockImplementation((async (batch: any) => {
      const error = errors[batch[2][1].where.id];
      if (error) throw error;
      return [];
    }) as any);

    const response = await authorized();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      processed: 4,
      posted: 2,
      results: [
        { id: 'duplicate', posted: 0, skipped: 1, failed: 0 },
        { id: 'stale', posted: 0, skipped: 1, failed: 0 },
        { id: 'broken', posted: 0, skipped: 0, failed: 1, error: 'connection lost' },
        { id: 'healthy', posted: 2, skipped: 0, failed: 0 },
      ],
    });
    const attempted = batches().map((batch) => batch[1][1].data.id).sort();
    expect(attempted).toEqual([
      'rec_broken_20261121',
      'rec_duplicate_20261121',
      'rec_healthy_20261121',
      'rec_healthy_20261221',
      'rec_stale_20261121',
    ]);
  });

  it.each([
    ['2026-12-20T15:59:59.999Z', '2026-12-20'],
    ['2026-12-20T16:00:00.000Z', '2026-12-21'],
  ])('at %s reads only active rules due by the Philippine day %s', async (now, phDay) => {
    vi.setSystemTime(new Date(now));

    await authorized();

    expect(vi.mocked(db.recurringExpense.findMany).mock.calls[0][0]?.where).toEqual({
      isPaused: false,
      nextChargeDate: { lte: utc(phDay) },
    });
  });

  it('keeps a card charge posted once and logs the error when its statement recalculation fails', async () => {
    dueRules(makeRule('rule-1', { accountId: 'card-1', account: { accountType: 'CREDIT_CARD' } }));
    const failure = new Error('recalculation down');
    vi.mocked(db.financialAccount.findUnique).mockRejectedValue(failure);

    const response = await authorized();

    // The recalculator really reached its card lookup, so the failure happened.
    expect(db.financialAccount.findUnique).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect((await response.json()).results).toEqual([{ id: 'rule-1', posted: 1, skipped: 0, failed: 0 }]);
    expect(batches()).toHaveLength(1);
    expect(console.error).toHaveBeenCalledWith(expect.any(String), failure);
  });

  it('leaves both charges in the statement balance when one rule on the card commits long after the other', async () => {
    vi.setSystemTime(new Date('2026-12-05T00:00:00.000Z'));
    const onCard = { accountId: 'card-1', account: { accountType: 'CREDIT_CARD' } };
    dueRules(
      makeRule('early', { ...onCard, amount: '250.50', dayOfMonth: 10, nextChargeDate: utc('2026-11-10') }),
      makeRule('late', { ...onCard, amount: '100.00', dayOfMonth: 20, nextChargeDate: utc('2026-11-20') }),
    );

    // A database holding one card and its charges. The late rule's commit, and the answer to any
    // sum read before that commit, wait until the test releases them.
    const card = {
      id: 'card-1',
      statementDate: 1,
      lastStatementCalculationDate: utc('2026-12-01'),
      previousStatementBalance: '1000',
      statementBalance: 1000,
    };
    const charges: { amount: string; date: Date }[] = [];
    let commitLateRule!: () => void;
    const lateCommit = new Promise<void>((resolve) => (commitLateRule = resolve));
    let answerOlderSums!: () => void;
    const olderSums = new Promise<void>((resolve) => (answerOlderSums = resolve));
    // Lets the route run until it can only wait for a held database answer.
    const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

    vi.mocked(db.$transaction).mockImplementation((async (batch: any) => {
      if (batch[2][1].where.id === 'late') await lateCommit;
      charges.push(batch[1][1].data);
      return [];
    }) as any);
    vi.mocked(db.financialAccount.findUnique).mockImplementation((async () => ({ ...card })) as any);
    vi.mocked(db.financialAccount.update).mockImplementation(((args: any) => {
      if ('statementBalance' in args.data) card.statementBalance = args.data.statementBalance;
      return ['account.update', args];
    }) as any);
    vi.mocked(db.expenseTransaction.aggregate).mockImplementation((async ({ where }: any) => {
      const inCycle = charges.filter((c) => c.date >= where.date.gte && c.date <= where.date.lte);
      const amount = inCycle.reduce((sum, c) => sum + Number(c.amount), 0);
      if (charges.length < 2) await olderSums;
      return { _sum: { amount } };
    }) as any);
    vi.mocked(db.incomeTransaction.aggregate).mockResolvedValue({ _sum: { amount: null } } as any);
    vi.mocked(db.transferTransaction.aggregate).mockResolvedValue({ _sum: { amount: null } } as any);

    const pending = authorized();
    await settle();
    expect(charges).toHaveLength(1);
    commitLateRule();
    await settle();
    answerOlderSums();
    const response = await pending;

    expect((await response.json()).posted).toBe(2);
    expect(card.statementBalance).toBe(1350.5);
  });
});
