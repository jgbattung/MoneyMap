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
    incomeTransaction: {
      count: vi.fn(),
      aggregate: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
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
  onIncomeTransactionChange: vi.fn().mockResolvedValue(undefined),
}));

import { GET, POST } from './route';
import { auth } from '@/lib/auth';
import { db } from '@/lib/prisma';
import { onIncomeTransactionChange } from '@/lib/statement-recalculator';

const mockSession = {
  user: { id: 'user-123', name: 'Test User', email: 'test@example.com' },
  session: { id: 'session-abc' },
};

const mockTransaction = {
  id: 'txn-1',
  userId: 'user-123',
  name: 'Salary',
  amount: 5000,
  accountId: 'acc-1',
  incomeTypeId: 'itype-1',
  date: new Date('2026-01-15'),
  description: null,
};

function makeRequest(url = 'http://localhost/api/income-transactions') {
  return new NextRequest(url);
}

function makePostRequest(body: unknown) {
  return new NextRequest('http://localhost/api/income-transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const validPostBody = {
  name: 'Salary',
  amount: '5000.00',
  accountId: 'acc-1',
  incomeTypeId: 'itype-1',
  date: '2026-01-15',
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
// GET /api/income-transactions
// -----------------------------------------------------------------------
describe('GET /api/income-transactions', () => {
  beforeEach(() => {
    vi.mocked(db.incomeTransaction.aggregate).mockResolvedValue({ _sum: { amount: null } } as any);
  });

  it('returns 401 when no session exists', async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.error).toBe('Unauthorized');
  });

  it('returns paginated income transactions for authenticated user', async () => {
    vi.mocked(db.incomeTransaction.count).mockResolvedValue(1);
    vi.mocked(db.incomeTransaction.findMany).mockResolvedValue([mockTransaction] as any);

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
    vi.mocked(db.incomeTransaction.count).mockResolvedValue(0);
    vi.mocked(db.incomeTransaction.findMany).mockResolvedValue([]);

    await GET(makeRequest('http://localhost/api/income-transactions?take=500'));

    expect(db.incomeTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 100 })
    );
  });

  it('caps skip parameter at 10000', async () => {
    vi.mocked(db.incomeTransaction.count).mockResolvedValue(0);
    vi.mocked(db.incomeTransaction.findMany).mockResolvedValue([]);

    await GET(makeRequest('http://localhost/api/income-transactions?skip=50000'));

    expect(db.incomeTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10000 })
    );
  });

  it('returns hasMore=true when more items remain', async () => {
    vi.mocked(db.incomeTransaction.count).mockResolvedValue(50);
    vi.mocked(db.incomeTransaction.findMany).mockResolvedValue(
      Array.from({ length: 20 }, (_, i) => ({ ...mockTransaction, id: `txn-${i}` })) as any
    );

    const response = await GET(makeRequest('http://localhost/api/income-transactions?take=20&skip=0'));
    const data = await response.json();

    expect(data.hasMore).toBe(true);
  });

  it('returns hasMore=false when all items fetched', async () => {
    vi.mocked(db.incomeTransaction.count).mockResolvedValue(1);
    vi.mocked(db.incomeTransaction.findMany).mockResolvedValue([mockTransaction] as any);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(data.hasMore).toBe(false);
  });

  it('passes parsed filters to count and findMany with userId', async () => {
    vi.mocked(db.incomeTransaction.count).mockResolvedValue(0);
    vi.mocked(db.incomeTransaction.findMany).mockResolvedValue([]);

    await GET(
      makeRequest(
        'http://localhost/api/income-transactions?accountIds=a1,a2&categoryIds=c1&tagIds=t1&amountMin=10&startDate=2026-01-01&endDate=2026-01-31'
      )
    );

    const where = vi.mocked(db.incomeTransaction.findMany).mock.calls[0][0]!.where as any;
    expect(where.userId).toBe('user-123');
    expect(where.AND).toEqual(
      expect.arrayContaining([
        { accountId: { in: ['a1', 'a2'] } },
        expect.objectContaining({ incomeTypeId: { in: ['c1'] } }),
        { tags: { some: { id: { in: ['t1'] } } } },
      ])
    );
    expect(vi.mocked(db.incomeTransaction.count).mock.calls[0][0]!.where).toEqual(where);
    expect(vi.mocked(db.incomeTransaction.aggregate).mock.calls[0][0]!.where).toEqual(where);
  });

  it('returns totalAmount as the aggregate sum string', async () => {
    vi.mocked(db.incomeTransaction.count).mockResolvedValue(2);
    vi.mocked(db.incomeTransaction.findMany).mockResolvedValue([]);
    vi.mocked(db.incomeTransaction.aggregate).mockResolvedValue({ _sum: { amount: { toString: () => '12480.50' } } } as any);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(data.totalAmount).toBe('12480.50');
  });

  it('returns totalAmount "0" when there are no rows', async () => {
    vi.mocked(db.incomeTransaction.count).mockResolvedValue(0);
    vi.mocked(db.incomeTransaction.findMany).mockResolvedValue([]);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(data.totalAmount).toBe('0');
  });

  it('returns 400 on a malformed filter param', async () => {
    const response = await GET(makeRequest('http://localhost/api/income-transactions?amountMin=abc'));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
    expect(db.incomeTransaction.findMany).not.toHaveBeenCalled();
  });

  it('returns 400 on reversed date range', async () => {
    const response = await GET(
      makeRequest('http://localhost/api/income-transactions?startDate=2026-02-02&endDate=2026-02-01')
    );

    expect(response.status).toBe(400);
  });

  it('no longer caps take at 100 when searching', async () => {
    vi.mocked(db.incomeTransaction.count).mockResolvedValue(0);
    vi.mocked(db.incomeTransaction.findMany).mockResolvedValue([]);

    await GET(makeRequest('http://localhost/api/income-transactions?search=abc&take=15'));

    expect(db.incomeTransaction.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 15 }));
  });

  it('returns 500 when database throws', async () => {
    vi.mocked(db.incomeTransaction.count).mockRejectedValue(new Error('DB error'));

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe('Internal server error');
  });
});

// -----------------------------------------------------------------------
// POST /api/income-transactions — batch transaction pattern
// -----------------------------------------------------------------------
describe('POST /api/income-transactions', () => {
  beforeEach(() => {
    // Batch transaction: resolves with an array of results.
    // Index 0 = financialAccount.update, index 1 = incomeTransaction.create
    vi.mocked(db.$transaction).mockResolvedValue([
      {},
      { ...mockTransaction, account: {}, incomeType: {}, tags: [] },
    ] as any);
  });

  it('returns 401 when no session exists', async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);

    const response = await POST(makePostRequest(validPostBody));
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.error).toBe('Unauthorized');
  });

  it('returns 201 with created transaction on success', async () => {
    const response = await POST(makePostRequest(validPostBody));

    expect(response.status).toBe(201);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Array));
  });

  it('calls db.$transaction with an array (batch form, not async callback)', async () => {
    await POST(makePostRequest(validPostBody));

    const callArg = vi.mocked(db.$transaction).mock.calls[0][0];
    expect(Array.isArray(callArg)).toBe(true);
  });

  it('returns 400 when name is empty', async () => {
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
    const body = { ...validPostBody, amount: '-100' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when amount is non-numeric', async () => {
    const body = { ...validPostBody, amount: 'not-a-number' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when accountId is empty', async () => {
    const body = { ...validPostBody, accountId: '' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when incomeTypeId is empty', async () => {
    const body = { ...validPostBody, incomeTypeId: '' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when date is empty', async () => {
    const body = { ...validPostBody, date: '' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when body is entirely empty', async () => {
    const response = await POST(makePostRequest({}));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when name exceeds 100 characters', async () => {
    const body = { ...validPostBody, name: 'N'.repeat(101) };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when description exceeds 500 characters', async () => {
    const body = { ...validPostBody, description: 'D'.repeat(501) };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 500 when db.$transaction rejects (atomicity: batch fails as a unit)', async () => {
    vi.mocked(db.$transaction).mockRejectedValue(new Error('DB error'));

    const response = await POST(makePostRequest(validPostBody));
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe('Internal server error');
  });
});

describe('POST /api/income-transactions - money validation', () => {
  it.each(['100.125', '1e3', ' '])('returns 400 and writes nothing for amount %j', async (amount) => {
    const response = await POST(makePostRequest({ ...validPostBody, amount }));

    expect(response.status).toBe(400);
    const data = await response.json();
    expect(data.details.fieldErrors.amount).toContain('Amount must be a number with at most 2 decimals');
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

// Protected Behavior 8 (MM-033): ownership pre-check
describe('POST /api/income-transactions - ownership', () => {
  it.each([
    ['Account not found', 'financialAccount'],
    ['Income type not found', 'incomeType'],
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
// POST /api/income-transactions - client id idempotency (MM-032)
// -----------------------------------------------------------------------
describe('POST /api/income-transactions - client id idempotency', () => {
  const CLIENT_ID = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
  const uniqueViolation = () =>
    Object.assign(new Error('Unique constraint failed on the fields: (`id`)'), { code: 'P2002' });

  it('creates the record with the client-supplied id', async () => {
    vi.mocked(db.$transaction).mockResolvedValue([{}, { ...mockTransaction, account: {}, incomeType: {}, tags: [] }] as any);

    const response = await POST(makePostRequest({ ...validPostBody, id: CLIENT_ID }));

    expect(response.status).toBe(201);
    const data = vi.mocked(db.incomeTransaction.create).mock.calls[0][0].data as any;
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
    vi.mocked(db.incomeTransaction.findFirst).mockResolvedValue(existing as any);

    const response = await POST(makePostRequest({ ...validPostBody, id: CLIENT_ID }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual(JSON.parse(JSON.stringify(existing)));
    expect(db.incomeTransaction.findFirst).toHaveBeenCalledWith({
        where: { id: CLIENT_ID, userId: 'user-123' },
        include: { account: true, incomeType: true, tags: true },
      });
    expect(onIncomeTransactionChange).not.toHaveBeenCalled();
  });

  it('returns 409 when the duplicate id is not a record of this user', async () => {
    vi.mocked(db.$transaction).mockRejectedValue(uniqueViolation());
    vi.mocked(db.incomeTransaction.findFirst).mockResolvedValue(null);

    const response = await POST(makePostRequest({ ...validPostBody, id: CLIENT_ID }));
    const data = await response.json();

    expect(response.status).toBe(409);
    expect(data.error).toBe('Transaction id already in use');
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(onIncomeTransactionChange).not.toHaveBeenCalled();
  });
});
