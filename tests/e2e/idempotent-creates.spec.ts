import { test, expect, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "crypto";
import { clearDatabase, seedBaseData, createTestSession, prisma } from "../../playwright/utils/db";

// MM-032: a create retried with the same client id must not insert a second
// row or move a balance twice. These run against real Postgres because the
// guarantee rests on the primary-key conflict rolling back the whole batch
// $transaction, balance updates included.

async function balance(id: string): Promise<number> {
  const row = await prisma.financialAccount.findUniqueOrThrow({ where: { id } });
  return Number(row.currentBalance);
}

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

// Posts the same body twice: the original request, then the retry.
async function postTwice(request: APIRequestContext, url: string, data: Record<string, unknown>) {
  const first = await request.post(url, { data });
  expect(first.status(), await first.text()).toBe(201);
  const afterFirst = await first.json();
  const replay = await request.post(url, { data });
  expect(replay.status(), await replay.text()).toBe(200);
  return { afterFirst, replayBody: await replay.json() };
}

test.describe.serial("Idempotent transaction creates (MM-032)", () => {
  let checkingId = "";
  let savingsId = "";
  let cardId = "";

  test.beforeAll(async ({ request }) => {
    await clearDatabase();
    await seedBaseData();
    await createTestSession("test-user-id");

    const checking = await request.post("/api/accounts", {
      data: { name: "Checking", accountType: "CHECKING", initialBalance: "10000", addToNetWorth: true },
    });
    expect(checking.ok(), await checking.text()).toBeTruthy();
    checkingId = (await checking.json()).id;

    const savings = await request.post("/api/accounts", {
      data: { name: "Savings", accountType: "SAVINGS", initialBalance: "5000", addToNetWorth: true },
    });
    expect(savings.ok(), await savings.text()).toBeTruthy();
    savingsId = (await savings.json()).id;

    const card = await request.post("/api/cards", {
      data: { name: "Visa", initialBalance: "0", statementDate: 5, dueDate: 25 },
    });
    expect(card.ok(), await card.text()).toBeTruthy();
    cardId = (await card.json()).id;
  });

  test.afterAll(async () => {
    await prisma.$disconnect();
  });

  test("a replayed expense create leaves one record and debits the account once", async ({ request }) => {
    const id = randomUUID();
    const before = await balance(checkingId);

    const { replayBody } = await postTwice(request, "/api/expense-transactions", {
      id,
      name: "Replayed groceries",
      amount: "250.50",
      accountId: checkingId,
      expenseTypeId: "expense-type-groceries",
      date: isoDate(new Date()),
      isInstallment: false,
    });

    expect(replayBody.id).toBe(id);
    expect(await prisma.expenseTransaction.count({ where: { name: "Replayed groceries" } })).toBe(1);
    expect(await balance(checkingId)).toBeCloseTo(before - 250.5, 2);
  });

  test("a replayed income create leaves one record and credits the account once", async ({ request }) => {
    const id = randomUUID();
    const before = await balance(checkingId);

    const { replayBody } = await postTwice(request, "/api/income-transactions", {
      id,
      name: "Replayed salary",
      amount: "3000",
      accountId: checkingId,
      incomeTypeId: "income-type-salary",
      date: isoDate(new Date()),
    });

    expect(replayBody.id).toBe(id);
    expect(await prisma.incomeTransaction.count({ where: { name: "Replayed salary" } })).toBe(1);
    expect(await balance(checkingId)).toBeCloseTo(before + 3000, 2);
  });

  test("a replayed transfer with a fee leaves one transfer, one fee expense and moves both balances once", async ({ request }) => {
    const id = randomUUID();
    const fromBefore = await balance(checkingId);
    const toBefore = await balance(savingsId);

    const { replayBody } = await postTwice(request, "/api/transfer-transactions", {
      id,
      name: "Replayed move",
      amount: "1000",
      fromAccountId: checkingId,
      toAccountId: savingsId,
      transferTypeId: "transfer-type-internal",
      date: isoDate(new Date()),
      feeAmount: "15.75",
    });

    expect(replayBody.id).toBe(id);
    expect(await prisma.transferTransaction.count({ where: { name: "Replayed move" } })).toBe(1);
    expect(await prisma.expenseTransaction.count({ where: { name: "Transfer fee: Replayed move" } })).toBe(1);
    expect(await balance(checkingId)).toBeCloseTo(fromBefore - 1000 - 15.75, 2);
    expect(await balance(savingsId)).toBeCloseTo(toBefore + 1000, 2);
  });

  test("a replayed past-start installment leaves one parent, one first payment and charges the card once", async ({ request }) => {
    const id = randomUUID();
    const before = await balance(cardId);
    const start = new Date();
    start.setMonth(start.getMonth() - 1);

    const { replayBody } = await postTwice(request, "/api/expense-transactions", {
      id,
      name: "Replayed laptop",
      amount: "6000",
      accountId: cardId,
      expenseTypeId: "expense-type-shopping",
      date: isoDate(start),
      isInstallment: true,
      installmentDuration: 3,
      installmentStartDate: isoDate(start),
    });

    expect(replayBody.id).toBe(id);
    expect(await prisma.expenseTransaction.count({ where: { id, isInstallment: true } })).toBe(1);
    expect(await prisma.expenseTransaction.count({ where: { parentInstallmentId: id, isSystemGenerated: true } })).toBe(1);
    expect(await balance(cardId)).toBeCloseTo(before - 2000, 2);
  });
});
