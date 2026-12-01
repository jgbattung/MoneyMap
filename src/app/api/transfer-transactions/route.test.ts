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
    transferTransaction: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    expenseType: {
      count: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    expenseTransaction: {
      create: vi.fn(),
    },
    financialAccount: {
      count: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    incomeType: { count: vi.fn() },
    transferType: { count: vi.fn() },
    tag: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/lib/statement-recalculator', () => ({
  onTransferTransactionChange: vi.fn().mockResolvedValue(undefined),
}));

import { GET, POST } from './route';
import { auth } from '@/lib/auth';
import { db } from '@/lib/prisma';
import { onTransferTransactionChange } from '@/lib/statement-recalculator';

const mockSession = {
  user: { id: 'user-123', name: 'Test User', email: 'test@example.com' },
  session: { id: 'session-abc' },
};

const mockTransfer = {
  id: 'transfer-1',
  userId: 'user-123',
  name: 'Monthly Transfer',
  amount: 500,
  fromAccountId: 'acc-1',
  toAccountId: 'acc-2',
  transferTypeId: 'ttype-1',
  date: new Date('2026-01-15'),
  notes: null,
  feeAmount: null,
  feeExpenseId: null,
};

function makeRequest(url = 'http://localhost/api/transfer-transactions') {
  return new NextRequest(url);
}

function makePostRequest(body: unknown) {
  return new NextRequest('http://localhost/api/transfer-transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const validPostBody = {
  name: 'Monthly Transfer',
  amount: '500.00',
  fromAccountId: 'acc-1',
  toAccountId: 'acc-2',
  transferTypeId: 'ttype-1',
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
// GET /api/transfer-transactions
// -----------------------------------------------------------------------
describe('GET /api/transfer-transactions', () => {
  it('returns 401 when no session exists', async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.error).toBe('Unauthorized');
  });

  it('returns paginated transfer transactions for authenticated user', async () => {
    vi.mocked(db.transferTransaction.count).mockResolvedValue(1);
    vi.mocked(db.transferTransaction.findMany).mockResolvedValue([mockTransfer] as any);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toHaveProperty('transactions');
    expect(data).toHaveProperty('total');
    expect(data).toHaveProperty('hasMore');
    expect(data.transactions).toHaveLength(1);
  });

  it('caps take parameter at 100', async () => {
    vi.mocked(db.transferTransaction.count).mockResolvedValue(0);
    vi.mocked(db.transferTransaction.findMany).mockResolvedValue([]);

    await GET(makeRequest('http://localhost/api/transfer-transactions?take=9999'));

    expect(db.transferTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 100 })
    );
  });

  it('caps skip parameter at 10000', async () => {
    vi.mocked(db.transferTransaction.count).mockResolvedValue(0);
    vi.mocked(db.transferTransaction.findMany).mockResolvedValue([]);

    await GET(makeRequest('http://localhost/api/transfer-transactions?skip=99999'));

    expect(db.transferTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10000 })
    );
  });

  it('returns empty list when user has no transfer transactions', async () => {
    vi.mocked(db.transferTransaction.count).mockResolvedValue(0);
    vi.mocked(db.transferTransaction.findMany).mockResolvedValue([]);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.transactions).toEqual([]);
    expect(data.total).toBe(0);
    expect(data.hasMore).toBe(false);
  });

  it('passes from/to/category/tag/amount filters to Prisma', async () => {
    vi.mocked(db.transferTransaction.count).mockResolvedValue(0);
    vi.mocked(db.transferTransaction.findMany).mockResolvedValue([]);

    await GET(
      makeRequest(
        'http://localhost/api/transfer-transactions?fromAccountIds=f1&toAccountIds=t1&categoryIds=ty&amountMax=99'
      )
    );

    const where = vi.mocked(db.transferTransaction.findMany).mock.calls[0][0]!.where as any;
    expect(where.userId).toBe('user-123');
    expect(where.AND).toEqual([
      { fromAccountId: { in: ['f1'] } },
      { toAccountId: { in: ['t1'] } },
      { transferTypeId: { in: ['ty'] } },
      { amount: { lte: 99 } },
    ]);
  });

  it('ANDs search with account scope instead of OR-ing them (regression)', async () => {
    vi.mocked(db.transferTransaction.count).mockResolvedValue(0);
    vi.mocked(db.transferTransaction.findMany).mockResolvedValue([]);

    await GET(makeRequest('http://localhost/api/transfer-transactions?search=rent&accountId=acc-9'));

    const where = vi.mocked(db.transferTransaction.findMany).mock.calls[0][0]!.where as any;
    expect(where.OR).toBeUndefined();
    expect(where.AND).toHaveLength(2);
    expect(where.AND[0].OR).toHaveLength(6);
    expect(where.AND[1]).toEqual({ OR: [{ fromAccountId: 'acc-9' }, { toAccountId: 'acc-9' }] });
  });

  it('does not return totalAmount', async () => {
    vi.mocked(db.transferTransaction.count).mockResolvedValue(0);
    vi.mocked(db.transferTransaction.findMany).mockResolvedValue([]);

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(data).not.toHaveProperty('totalAmount');
  });

  it('returns 400 on a malformed filter param', async () => {
    const response = await GET(makeRequest('http://localhost/api/transfer-transactions?amountMin=abc'));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
    expect(db.transferTransaction.findMany).not.toHaveBeenCalled();
  });

  it('returns 400 on reversed date range', async () => {
    const response = await GET(
      makeRequest('http://localhost/api/transfer-transactions?startDate=2026-02-02&endDate=2026-02-01')
    );

    expect(response.status).toBe(400);
  });

  it('no longer caps take at 100 when searching', async () => {
    vi.mocked(db.transferTransaction.count).mockResolvedValue(0);
    vi.mocked(db.transferTransaction.findMany).mockResolvedValue([]);

    await GET(makeRequest('http://localhost/api/transfer-transactions?search=abc&take=15'));

    expect(db.transferTransaction.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 15 }));
  });

  it('returns 500 when database throws', async () => {
    vi.mocked(db.transferTransaction.count).mockRejectedValue(new Error('DB error'));

    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe('Internal server error');
  });
});

// -----------------------------------------------------------------------
// POST /api/transfer-transactions — batch transaction (Pattern C: pre-generated UUID for fee)
// -----------------------------------------------------------------------
describe('POST /api/transfer-transactions', () => {
  beforeEach(() => {
    // Without fee: batch is [transferTransaction.create, financialAccount.update x2]
    // Results index 0 = transferTransaction
    vi.mocked(db.$transaction).mockResolvedValue([
      {
        ...mockTransfer,
        fromAccount: {},
        toAccount: {},
        transferType: {},
        feeExpense: null,
        tags: [],
      },
      {},
      {},
    ] as any);
  });

  it('returns 401 when no session exists', async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);

    const response = await POST(makePostRequest(validPostBody));
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.error).toBe('Unauthorized');
  });

  it('returns 201 on success without fee', async () => {
    const response = await POST(makePostRequest(validPostBody));

    expect(response.status).toBe(201);
  });

  it('calls db.$transaction with an array (batch form, not async callback)', async () => {
    await POST(makePostRequest(validPostBody));

    const callArg = vi.mocked(db.$transaction).mock.calls[0][0];
    expect(Array.isArray(callArg)).toBe(true);
  });

  it('batch without fee contains 3 operations [create, fromUpdate, toUpdate]', async () => {
    await POST(makePostRequest(validPostBody));

    const callArg: any[] = vi.mocked(db.$transaction).mock.calls[0][0] as any[];
    expect(callArg).toHaveLength(3);
  });

  it('batch WITH fee contains 5 operations [feeCreate, feeAccUpdate, transferCreate, fromUpdate, toUpdate]', async () => {
    vi.mocked(db.expenseType.findFirst).mockResolvedValue({ id: 'fee-type-1', name: 'Transfer fee' } as any);
    vi.mocked(db.financialAccount.findUnique).mockResolvedValue({ name: 'Checking' } as any);

    const feeTransfer = {
      ...mockTransfer,
      feeAmount: 25,
      feeExpenseId: 'fee-exp-1',
      fromAccount: {},
      toAccount: {},
      transferType: {},
      feeExpense: { id: 'fee-exp-1', amount: 25 },
      tags: [],
    };
    vi.mocked(db.$transaction).mockResolvedValue([{}, {}, feeTransfer, {}, {}] as any);

    await POST(makePostRequest({ ...validPostBody, feeAmount: '25' }));

    const callArg: any[] = vi.mocked(db.$transaction).mock.calls[0][0] as any[];
    expect(callArg).toHaveLength(5);
  });

  it('creates "Transfer fee" expense type when it does not exist (Pattern D pre-lookup)', async () => {
    vi.mocked(db.expenseType.findFirst).mockResolvedValue(null);
    vi.mocked(db.expenseType.create).mockResolvedValue({ id: 'new-fee-type', name: 'Transfer fee' } as any);
    vi.mocked(db.financialAccount.findUnique).mockResolvedValue({ name: 'Checking' } as any);

    const feeTransfer = {
      ...mockTransfer,
      feeAmount: 10,
      feeExpenseId: 'fee-exp-1',
      fromAccount: {},
      toAccount: {},
      transferType: {},
      feeExpense: {},
      tags: [],
    };
    vi.mocked(db.$transaction).mockResolvedValue([{}, {}, feeTransfer, {}, {}] as any);

    await POST(makePostRequest({ ...validPostBody, feeAmount: '10' }));

    expect(db.expenseType.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: 'Transfer fee' }),
      })
    );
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

  it('returns 400 when fromAccountId is empty', async () => {
    const body = { ...validPostBody, fromAccountId: '' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when toAccountId is empty', async () => {
    const body = { ...validPostBody, toAccountId: '' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when fromAccountId equals toAccountId', async () => {
    const body = { ...validPostBody, fromAccountId: 'acc-1', toAccountId: 'acc-1' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when transferTypeId is empty', async () => {
    const body = { ...validPostBody, transferTypeId: '' };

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

  it('returns 400 when feeAmount is a non-numeric string', async () => {
    const body = { ...validPostBody, feeAmount: 'abc' };

    const response = await POST(makePostRequest(body));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Validation failed');
  });

  it('returns 400 when feeAmount is negative', async () => {
    const body = { ...validPostBody, feeAmount: '-5' };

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

  it('returns 500 when db.$transaction rejects (atomicity)', async () => {
    vi.mocked(db.$transaction).mockRejectedValue(new Error('DB error'));

    const response = await POST(makePostRequest(validPostBody));
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe('Internal server error');
  });
});

describe('POST /api/transfer-transactions - money validation', () => {
  it.each([
    ['amount', 'Amount', '100.125'],
    ['amount', 'Amount', '1e3'],
    ['feeAmount', 'Fee amount', '1.234'],
  ])('returns 400 and writes nothing for %s (%s) %j', async (field, label, value) => {
    const response = await POST(makePostRequest({ ...validPostBody, [field]: value }));

    expect(response.status).toBe(400);
    const data = await response.json();
    expect(data.details.fieldErrors[field]).toContain(`${label} must be a number with at most 2 decimals`);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

// Protected Behavior 8 (MM-033): ownership pre-check
describe('POST /api/transfer-transactions - ownership', () => {
  it.each([
    ['Transfer type not found', 'transferType'],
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

// Protected Behavior 8 (MM-033): both sides of a transfer are checked, not just one
describe('POST /api/transfer-transactions - ownership of each account', () => {
  it.each([
    ['fromAccountId', 'acc-1'],
    ['toAccountId', 'acc-2'],
  ])('returns 404 "Account not found" and writes nothing when only %s (%s) is not owned by the user', async (_side, foreignId) => {
    vi.mocked(db.financialAccount.count).mockImplementation(((args: any) =>
      Promise.resolve(args.where.id.in.filter((id: string) => id !== foreignId).length)) as any);

    const response = await POST(makePostRequest(validPostBody));
    const data = await response.json();

    expect(response.status).toBe(404);
    expect(data.error).toBe('Account not found');
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe('POST /api/transfer-transactions - ownership on the fee path', () => {
  it('returns 404 and creates no fee expense type or transaction when an account is not owned by the user', async () => {
    vi.mocked(db.expenseType.findFirst).mockResolvedValue(null);
    vi.mocked(db.financialAccount.findUnique).mockResolvedValue({ name: 'Other user account' } as any);
    vi.mocked(db.financialAccount.count).mockResolvedValue(0);

    const response = await POST(makePostRequest({ ...validPostBody, feeAmount: '15' }));

    expect(response.status).toBe(404);
    expect(db.expenseType.create).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

// -----------------------------------------------------------------------
// POST /api/transfer-transactions - client id idempotency (MM-032)
// -----------------------------------------------------------------------
describe('POST /api/transfer-transactions - client id idempotency', () => {
  const CLIENT_ID = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
  const uniqueViolation = () =>
    Object.assign(new Error('Unique constraint failed on the fields: (`id`)'), { code: 'P2002' });

  it('creates the record with the client-supplied id', async () => {
    vi.mocked(db.$transaction).mockResolvedValue([{ ...mockTransfer, fromAccount: {}, toAccount: {}, transferType: {}, feeExpense: null, tags: [] }, {}, {}] as any);

    const response = await POST(makePostRequest({ ...validPostBody, id: CLIENT_ID }));

    expect(response.status).toBe(201);
    const data = vi.mocked(db.transferTransaction.create).mock.calls[0][0].data as any;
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
    const existing = { ...mockTransfer, id: CLIENT_ID };
    vi.mocked(db.$transaction).mockRejectedValue(uniqueViolation());
    vi.mocked(db.transferTransaction.findFirst).mockResolvedValue(existing as any);

    const response = await POST(makePostRequest({ ...validPostBody, id: CLIENT_ID }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual(JSON.parse(JSON.stringify(existing)));
    expect(db.transferTransaction.findFirst).toHaveBeenCalledWith({
        where: { id: CLIENT_ID, userId: 'user-123' },
        include: {
          fromAccount: true,
          toAccount: true,
          transferType: true,
          feeExpense: true,
          tags: true,
        },
      });
    expect(onTransferTransactionChange).not.toHaveBeenCalled();
  });

  it('returns 409 when the duplicate id is not a record of this user', async () => {
    vi.mocked(db.$transaction).mockRejectedValue(uniqueViolation());
    vi.mocked(db.transferTransaction.findFirst).mockResolvedValue(null);

    const response = await POST(makePostRequest({ ...validPostBody, id: CLIENT_ID }));
    const data = await response.json();

    expect(response.status).toBe(409);
    expect(data.error).toBe('Transaction id already in use');
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(onTransferTransactionChange).not.toHaveBeenCalled();
  });
});
