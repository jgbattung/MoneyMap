/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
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
    expenseTransaction: {
      count: vi.fn(),
      aggregate: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    expenseSubcategory: {
      findUnique: vi.fn(),
    },
    financialAccount: {
      count: vi.fn(),
      update: vi.fn(),
    },
    expenseType: { count: vi.fn() },
    incomeType: { count: vi.fn() },
    transferType: { count: vi.fn() },
    tag: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/lib/statement-recalculator', () => ({
  onExpenseTransactionChange: vi.fn().mockResolvedValue(undefined),
}));

import { GET, POST } from './route';
import { auth } from '@/lib/auth';
import { db } from '@/lib/prisma';
import { onExpenseTransactionChange } from '@/lib/statement-recalculator';

const mockSession = {
  user: { id: 'user-123', name: 'Test User', email: 'test@example.com' },
  session: { id: 'session-abc' },
};

function makeRequest(url = 'http://localhost/api/expense-transactions') {
  return new NextRequest(url);
}

function makePostRequest(body: unknown) {
  return new NextRequest('http://localhost/api/expense-transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const validPostBody = {
  name: 'Groceries',
  amount: '50.00',
  accountId: 'acc-1',
  expenseTypeId: 'type-1',
  date: '2026-01-15',
  isInstallment: false,
};

const mockTransaction = {
  id: 'txn-1',
  userId: 'user-123',
  name: 'Groceries',
  amount: 50,
  accountId: 'acc-1',
  expenseTypeId: 'type-1',
  date: new Date('2026-01-15'),
  isInstallment: false,
  isSystemGenerated: false,
};

beforeEach(() => {
  vi.resetAllMocks();
  // Ownership pre-check: every referenced id belongs to the user by default
  for (const model of [db.financialAccount, db.expenseType, db.incomeType, db.transferType, db.tag]) {
    vi.mocked(model.count).mockImplementation(((args: any) => Promise.resolve(args.where.id.in.length)) as any);
  }
  vi.mocked(auth.api.getSession).mockResolvedValue(mockSession as any);
});

// -----------------------------------------------------------------------
// GET /api/expense-transactions
// -----------------------------------------------------------------------
describe('GET /api/expense-transactions', () => {
  beforeEach(() => {
    vi.mocked(db.expenseTransaction.aggregate).mockResolvedValue({ _sum: { amount: null } } as any);
  });

  it('returns 401 when no session exists', async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.error).toBe('Unauthorized');
  });

  it('returns paginated transactions for authenticated user', async () => {
    vi.mocked(db.expenseTransaction.count).mockResolvedValue(1);
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([mockTransaction] as any);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toHaveProperty('transactions');
    expect(data).toHaveProperty('total');
    expect(data).toHaveProperty('hasMore');
    expect(data.transactions).toHaveLength(1);
    expect(data.total).toBe(1);
  });

  it('caps take parameter at 100', async () => {
    vi.mocked(db.expenseTransaction.count).mockResolvedValue(0);
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([]);

    await GET(makeRequest('http://localhost/api/expense-transactions?take=9999'));

    expect(db.expenseTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 100,
      })
    );
  });

  it('caps skip parameter at 10000', async () => {
    vi.mocked(db.expenseTransaction.count).mockResolvedValue(0);
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([]);

    await GET(makeRequest('http://localhost/api/expense-transactions?skip=99999'));

    expect(db.expenseTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 10000,
      })
    );
  });

  it('always filters by isInstallment: false', async () => {
    vi.mocked(db.expenseTransaction.count).mockResolvedValue(0);
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([]);

    await GET(makeRequest());

    expect(db.expenseTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isInstallment: false,
        }),
      })
    );
  });

  it('passes parsed filters to count and findMany with userId', async () => {
    vi.mocked(db.expenseTransaction.count).mockResolvedValue(0);
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([]);

    await GET(
      makeRequest(
        'http://localhost/api/expense-transactions?accountIds=a1,a2&categoryIds=c1&tagIds=t1&amountMin=10&startDate=2026-01-01&endDate=2026-01-31'
      )
    );

    const where = vi.mocked(db.expenseTransaction.findMany).mock.calls[0][0]!.where as any;
    expect(where.userId).toBe('user-123');
    expect(where.AND).toEqual(
      expect.arrayContaining([
        { accountId: { in: ['a1', 'a2'] } },
        expect.objectContaining({ expenseTypeId: { in: ['c1'] } }),
        { tags: { some: { id: { in: ['t1'] } } } },
      ])
    );
    expect(vi.mocked(db.expenseTransaction.count).mock.calls[0][0]!.where).toEqual(where);
    expect(vi.mocked(db.expenseTransaction.aggregate).mock.calls[0][0]!.where).toEqual(where);
  });

  it('returns totalAmount as the aggregate sum string', async () => {
    vi.mocked(db.expenseTransaction.count).mockResolvedValue(2);
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([]);
    vi.mocked(db.expenseTransaction.aggregate).mockResolvedValue({ _sum: { amount: { toString: () => '12480.50' } } } as any);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(data.totalAmount).toBe('12480.50');
  });

  it('returns totalAmount "0" when there are no rows', async () => {
    vi.mocked(db.expenseTransaction.count).mockResolvedValue(0);
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([]);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(data.totalAmount).toBe('0');
  });

  it('returns 400 on a malformed filter param', async () => {
    const response = await GET(makeRequest('http://localhost/api/expense-transactions?amountMin=abc'));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
    expect(db.expenseTransaction.findMany).not.toHaveBeenCalled();
  });

  it('returns 400 on reversed date range', async () => {
    const response = await GET(
      makeRequest('http://localhost/api/expense-transactions?startDate=2026-02-02&endDate=2026-02-01')
    );

    expect(response.status).toBe(400);
  });

  it('no longer caps take at 100 when searching', async () => {
    vi.mocked(db.expenseTransaction.count).mockResolvedValue(0);
    vi.mocked(db.expenseTransaction.findMany).mockResolvedValue([]);

    await GET(makeRequest('http://localhost/api/expense-transactions?search=abc&take=15'));

    expect(db.expenseTransaction.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 15 }));
  });

  it('returns 500 when database throws', async () => {
    vi.mocked(db.expenseTransaction.count).mockRejectedValue(new Error('DB error'));

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe('Internal server error');
  });
});

// -----------------------------------------------------------------------
// POST /api/expense-transactions — batch transaction (Pattern C: pre-generated UUID)
// -----------------------------------------------------------------------
describe('POST /api/expense-transactions', () => {
  beforeEach(() => {
    // Batch transaction returns an array. results[0] is the created expense transaction.
    vi.mocked(db.$transaction).mockResolvedValue([mockTransaction] as any);
  });

  it('returns 401 when no session exists', async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);

    const response = await POST(makePostRequest(validPostBody));
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.error).toBe('Unauthorized');
  });

  it('returns 201 on success', async () => {
    const response = await POST(makePostRequest(validPostBody));

    expect(response.status).toBe(201);
  });

  it('calls db.$transaction with an array (batch form, not async callback)', async () => {
    await POST(makePostRequest(validPostBody));

    const callArg = vi.mocked(db.$transaction).mock.calls[0][0];
    expect(Array.isArray(callArg)).toBe(true);
  });

  it('batch contains expenseTransaction.create + financialAccount.update for regular expense', async () => {
    await POST(makePostRequest(validPostBody));

    const callArg: any[] = vi.mocked(db.$transaction).mock.calls[0][0] as any[];
    // [expenseTransaction.create, financialAccount.update]
    expect(callArg).toHaveLength(2);
  });

  it('ignores client-sent isSystemGenerated and parentInstallmentId: balance still decrements and flags are saved as false/null', async () => {
    const body = { ...validPostBody, isSystemGenerated: true, parentInstallmentId: 'x' };
    vi.mocked(db.$transaction).mockResolvedValue([mockTransaction] as any);

    await POST(makePostRequest(body));

    const callArg: any[] = vi.mocked(db.$transaction).mock.calls[0][0] as any[];
    expect(callArg).toHaveLength(2);
    expect(db.financialAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { currentBalance: { decrement: 50 } } })
    );
    const data = vi.mocked(db.expenseTransaction.create).mock.calls[0][0].data as any;
    expect(data.isSystemGenerated).toBe(false);
    expect(data.parentInstallmentId).toBeNull();
  });

  it('returns 400 when name is missing', async () => {
    const body = { ...validPostBody, name: '' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
    expect(data.details).toBeDefined();
  });

  it('returns 400 when amount is zero', async () => {
    const body = { ...validPostBody, amount: '0' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when amount is negative', async () => {
    const body = { ...validPostBody, amount: '-10' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when amount is non-numeric', async () => {
    const body = { ...validPostBody, amount: 'abc' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when accountId is missing', async () => {
    const body = { ...validPostBody, accountId: '' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when expenseTypeId is missing', async () => {
    const body = { ...validPostBody, expenseTypeId: '' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when date is missing for non-installment expense', async () => {
    const { date: _removed, ...body } = validPostBody;

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Date is required for regular expenses');
  });

  it('returns 400 when isInstallment is true but installmentDuration is missing', async () => {
    const body = {
      ...validPostBody,
      isInstallment: true,
      installmentStartDate: '2026-01-15',
    };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Installment duration and start date are required for installment expenses');
  });

  it('returns 400 when isInstallment is true but installmentStartDate is missing', async () => {
    const body = {
      ...validPostBody,
      isInstallment: true,
      installmentDuration: 12,
    };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Installment duration and start date are required for installment expenses');
  });

  it('returns 400 when body is empty', async () => {
    const response = await POST(makePostRequest({}));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 500 when db.$transaction rejects (atomicity)', async () => {
    vi.mocked(db.$transaction).mockRejectedValue(new Error('DB error'));

    const response = await POST(makePostRequest(validPostBody));
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe('Internal server error');
  });
});

describe('POST /api/expense-transactions - money validation', () => {
  it.each(['100.125', '1e3', ' ', '1,000'])('returns 400 and writes nothing for amount %j', async (amount) => {
    const response = await POST(makePostRequest({ ...validPostBody, amount }));

    expect(response.status).toBe(400);
    const data = await response.json();
    expect(data.details.fieldErrors.amount).toContain('Amount must be a number with at most 2 decimals');
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

// AC7 / Protected Behavior 9 (MM-033): the installment create keeps writing the
// system-generated "Payment 1/N" child. Written before the server-owned fields change.
describe('POST /api/expense-transactions - installment first payment', () => {
  beforeEach(() => {
    vi.mocked(db.$transaction).mockResolvedValue([mockTransaction] as any);
  });

  it('creates the system-generated Payment 1/N child linked to the parent for a started installment', async () => {
    await POST(
      makePostRequest({
        ...validPostBody,
        amount: '1200',
        isInstallment: true,
        installmentDuration: 12,
        installmentStartDate: '2026-01-15',
      })
    );

    const ops = vi.mocked(db.$transaction).mock.calls[0][0] as any[];
    expect(ops).toHaveLength(4);
    const creates = vi.mocked(db.expenseTransaction.create).mock.calls.map((c) => (c[0] as any).data);
    const parent = creates[0];
    const child = creates[1];
    expect(parent.isInstallment).toBe(true);
    expect(parent.remainingInstallments).toBe(12);
    expect(child.name).toBe('Groceries (Payment 1/12)');
    expect(child.amount).toBe(100);
    expect(child.isSystemGenerated).toBe(true);
    expect(child.parentInstallmentId).toBe(parent.id);
    const counter = vi.mocked(db.expenseTransaction.update).mock.calls[0][0] as any;
    expect(counter.data.remainingInstallments).toEqual({ decrement: 1 });
  });
});

// Protected Behavior 8 (MM-033): ownership pre-check
describe('POST /api/expense-transactions - ownership', () => {
  it.each([
    ['Account not found', 'financialAccount'],
    ['Expense type not found', 'expenseType'],
    ['Tag not found', 'tag'],
  ])('returns 404 "%s" and writes nothing when the %s is not owned by the user', async (message, model) => {
    vi.mocked((db as any)[model].count).mockResolvedValue(0);

    const response = await POST(makePostRequest({ ...validPostBody, tagIds: ['tag-1'] }));
    const data = await response.json();

    expect(response.status).toBe(404);
    expect(data.error).toBe(message);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

// -----------------------------------------------------------------------
// POST /api/expense-transactions - client id idempotency (MM-032)
// -----------------------------------------------------------------------
describe('POST /api/expense-transactions - client id idempotency', () => {
  const CLIENT_ID = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
  const uniqueViolation = () =>
    Object.assign(new Error('Unique constraint failed on the fields: (`id`)'), { code: 'P2002' });

  it('creates the record with the client-supplied id', async () => {
    vi.mocked(db.$transaction).mockResolvedValue([mockTransaction] as any);

    const response = await POST(makePostRequest({ ...validPostBody, id: CLIENT_ID }));

    expect(response.status).toBe(201);
    const data = vi.mocked(db.expenseTransaction.create).mock.calls[0][0].data as any;
    expect(data.id).toBe(CLIENT_ID);
  });

  it('rejects a non-UUID id with 400 and writes nothing', async () => {
    const response = await POST(makePostRequest({ ...validPostBody, id: 'not-a-uuid' }));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('replays a duplicate id as 200 with the existing row and schedules no statement recalculation', async () => {
    const existing = { ...mockTransaction, id: CLIENT_ID };
    vi.mocked(db.$transaction).mockRejectedValue(uniqueViolation());
    vi.mocked(db.expenseTransaction.findFirst).mockResolvedValue(existing as any);

    const response = await POST(makePostRequest({ ...validPostBody, id: CLIENT_ID }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual(JSON.parse(JSON.stringify(existing)));
    expect(db.expenseTransaction.findFirst).toHaveBeenCalledWith({
        where: { id: CLIENT_ID, userId: 'user-123' },
      });
    expect(onExpenseTransactionChange).not.toHaveBeenCalled();
  });

  it('returns 409 when the duplicate id is not a record of this user', async () => {
    vi.mocked(db.$transaction).mockRejectedValue(uniqueViolation());
    vi.mocked(db.expenseTransaction.findFirst).mockResolvedValue(null);

    const response = await POST(makePostRequest({ ...validPostBody, id: CLIENT_ID }));
    const data = await response.json();

    expect(response.status).toBe(409);
    expect(data.error).toBe('Transaction id already in use');
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(onExpenseTransactionChange).not.toHaveBeenCalled();
  });
});
