import { test, expect, type APIRequestContext } from "@playwright/test";
import type { Prisma } from "@prisma/client";
import { clearDatabase, seedBaseData, createTestSession, prisma } from "../../playwright/utils/db";

// MM-047: the cron posts each due occurrence exactly once. These run against
// real Postgres because the guarantee rests on the primary-key conflict and the
// guarded rule advance rolling back the whole batch, balance update included.

const USER_ID = "test-user-id";
const DAY_MS = 24 * 60 * 60 * 1000;
const AMOUNT = "100.25";

// The Philippine calendar day (UTC+8) at UTC midnight, computed here and not
// with the product's own helper.
const today = () => new Date(Math.floor((Date.now() + 8 * 60 * 60 * 1000) / DAY_MS) * DAY_MS);
const plusDays = (d: Date, days: number) => new Date(d.getTime() + days * DAY_MS);
const chargeId = (ruleId: string, d: Date) => `rec_${ruleId}_${d.toISOString().slice(0, 10).replace(/-/g, "")}`;

type RuleResult = { id: string; posted: number; skipped: number; failed: number };

async function runCron(request: APIRequestContext): Promise<{ posted: number; results: RuleResult[] }> {
  const response = await request.post("/api/cron/process-recurring-expenses", {
    headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
  });
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}

function createAccount(overrides: Partial<Prisma.FinancialAccountUncheckedCreateInput> = {}) {
  return prisma.financialAccount.create({
    data: {
      userId: USER_ID,
      name: "Checking",
      accountType: "CHECKING",
      initialBalance: "10000",
      currentBalance: "10000",
      ...overrides,
    },
  });
}

/** A weekly rule charging on today's weekday, first due on `nextChargeDate`. */
function createWeeklyRule(
  accountId: string,
  nextChargeDate: Date,
  overrides: Partial<Prisma.RecurringExpenseUncheckedCreateInput> = {},
) {
  return prisma.recurringExpense.create({
    data: {
      userId: USER_ID,
      accountId,
      expenseTypeId: "expense-type-utilities",
      name: "Weekly charge",
      amount: AMOUNT,
      frequency: "WEEKLY",
      dayOfWeek: nextChargeDate.getUTCDay(),
      nextChargeDate,
      ...overrides,
    },
  });
}

async function balance(id: string) {
  return (await prisma.financialAccount.findUniqueOrThrow({ where: { id } })).currentBalance.toFixed(2);
}

function chargesOn(accountId: string) {
  return prisma.expenseTransaction.findMany({
    where: { accountId },
    select: { id: true, date: true, recurringExpenseId: true },
    orderBy: { date: "asc" },
  });
}

async function cursor(ruleId: string) {
  return prisma.recurringExpense.findUniqueOrThrow({
    where: { id: ruleId },
    select: { nextChargeDate: true, lastPostedDate: true },
  });
}

test.describe("Recurring expense auto-posting (MM-047)", () => {
  test.beforeAll(async () => {
    await clearDatabase();
    await seedBaseData();
    await createTestSession(USER_ID);
  });

  // Each test owns its rules; none may be picked up by a later cron call.
  test.beforeEach(async () => {
    await prisma.recurringExpense.deleteMany();
  });

  test.afterAll(async () => {
    await prisma.recurringExpense.deleteMany();
    await prisma.$disconnect();
  });

  test("a rule due today is charged once across back-to-back runs and a paused rule is not charged", async ({ request }) => {
    const due = today();
    const account = await createAccount();
    const pausedAccount = await createAccount({ name: "Paused account" });
    const rule = await createWeeklyRule(account.id, due);
    await createWeeklyRule(pausedAccount.id, plusDays(due, -7), { isPaused: true });

    expect((await runCron(request)).results).toEqual([{ id: rule.id, posted: 1, skipped: 0, failed: 0 }]);
    expect((await runCron(request)).posted).toBe(0);

    expect(await chargesOn(account.id)).toEqual([
      { id: chargeId(rule.id, due), date: due, recurringExpenseId: rule.id },
    ]);
    expect(await balance(account.id)).toBe("9899.75");
    expect(await cursor(rule.id)).toEqual({ nextChargeDate: plusDays(due, 7), lastPostedDate: due });

    expect(await chargesOn(pausedAccount.id)).toEqual([]);
    expect(await balance(pausedAccount.id)).toBe("10000.00");
  });

  test("deleting a rule keeps its posted expense, unlinked, and leaves the balance alone", async ({ request }) => {
    const due = today();
    const account = await createAccount();
    const rule = await createWeeklyRule(account.id, due);
    await runCron(request);

    const deleted = await request.delete(`/api/recurring-expenses/${rule.id}`);
    expect(deleted.status(), await deleted.text()).toBe(200);

    expect(await prisma.recurringExpense.count({ where: { id: rule.id } })).toBe(0);
    expect(await chargesOn(account.id)).toEqual([
      { id: chargeId(rule.id, due), date: due, recurringExpenseId: null },
    ]);
    expect(await balance(account.id)).toBe("9899.75");
  });

  test("concurrent runs on a rule three charges behind post each occurrence exactly once", async ({ request }) => {
    const d3 = today();
    const [d1, d2] = [plusDays(d3, -14), plusDays(d3, -7)];
    const account = await createAccount();
    const rule = await createWeeklyRule(account.id, d1);

    const runs = await Promise.all([runCron(request), runCron(request), runCron(request)]);

    expect(runs.reduce((sum, run) => sum + run.posted, 0)).toBe(3);
    expect(runs.flatMap((run) => run.results).filter((r) => r.failed > 0)).toEqual([]);
    expect(await chargesOn(account.id)).toEqual(
      [d1, d2, d3].map((d) => ({ id: chargeId(rule.id, d), date: d, recurringExpenseId: rule.id })),
    );
    expect(await balance(account.id)).toBe("9699.25");
    expect(await cursor(rule.id)).toEqual({ nextChargeDate: plusDays(d3, 7), lastPostedDate: d3 });
  });

  test("a run that read the rule before another run posted it is skipped without a second debit", async ({ request }) => {
    const due = today();
    const account = await createAccount();
    const rule = await createWeeklyRule(account.id, due);
    await runCron(request);

    // Put the rule back to what the losing run would have read.
    await prisma.recurringExpense.update({
      where: { id: rule.id },
      data: { nextChargeDate: due, lastPostedDate: null },
    });

    expect((await runCron(request)).results).toEqual([{ id: rule.id, posted: 0, skipped: 1, failed: 0 }]);
    expect(await chargesOn(account.id)).toHaveLength(1);
    expect(await balance(account.id)).toBe("9899.75");
  });

  test("a catch-up interrupted after its first charge resumes there without reposting it", async ({ request }) => {
    const d3 = today();
    const [d1, d2] = [plusDays(d3, -14), plusDays(d3, -7)];
    const account = await createAccount();
    const rule = await createWeeklyRule(account.id, d1);
    await prisma.expenseTransaction.create({
      data: {
        id: chargeId(rule.id, d2),
        userId: USER_ID,
        accountId: account.id,
        expenseTypeId: "expense-type-utilities",
        name: "Blocking row",
        amount: "1",
        date: d2,
      },
    });

    expect((await runCron(request)).results).toEqual([{ id: rule.id, posted: 1, skipped: 1, failed: 0 }]);
    expect(await balance(account.id)).toBe("9899.75");
    expect(await cursor(rule.id)).toEqual({ nextChargeDate: d2, lastPostedDate: d1 });

    await prisma.expenseTransaction.delete({ where: { id: chargeId(rule.id, d2) } });

    expect((await runCron(request)).results).toEqual([{ id: rule.id, posted: 2, skipped: 0, failed: 0 }]);
    expect(await chargesOn(account.id)).toEqual(
      [d1, d2, d3].map((d) => ({ id: chargeId(rule.id, d), date: d, recurringExpenseId: rule.id })),
    );
    expect(await balance(account.id)).toBe("9699.25");
    expect(await cursor(rule.id)).toEqual({ nextChargeDate: plusDays(d3, 7), lastPostedDate: d3 });
  });

  test("two rules charging one card in its completed cycle both reach the statement balance", async ({ request }) => {
    // Completed cycle = the whole previous month; both due days sit well inside it.
    const now = today();
    const previousMonthDay = (day: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, day));
    const card = await createAccount({
      name: "Visa",
      accountType: "CREDIT_CARD",
      statementDate: 1,
      lastStatementCalculationDate: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
      previousStatementBalance: "1000",
      statementBalance: "1000",
    });
    for (const [day, amount] of [[10, "250.50"], [20, "99.99"]] as const) {
      await prisma.recurringExpense.create({
        data: {
          userId: USER_ID,
          accountId: card.id,
          expenseTypeId: "expense-type-utilities",
          name: `Card charge ${day}`,
          amount,
          frequency: "MONTHLY",
          dayOfMonth: day,
          nextChargeDate: previousMonthDay(day),
        },
      });
    }

    await runCron(request);

    const updated = await prisma.financialAccount.findUniqueOrThrow({ where: { id: card.id } });
    expect(updated.statementBalance?.toFixed(2)).toBe("1350.49");
  });

  test("a posted charge is totalled, edited, bulk-edited and deleted like any other expense", async ({ request }) => {
    const due = today();
    const account = await createAccount();
    const rule = await createWeeklyRule(account.id, due);
    await runCron(request);
    const id = chargeId(rule.id, due);

    const list = await request.get(`/api/expense-transactions?accountId=${account.id}`);
    expect(list.status(), await list.text()).toBe(200);
    const { transactions, totalAmount } = await list.json();
    expect(transactions.map((t: { id: string }) => t.id)).toEqual([id]);
    expect(Number(totalAmount)).toBe(100.25);

    const edited = await request.patch(`/api/expense-transactions/${id}`, { data: { amount: "150.25" } });
    expect(edited.status(), await edited.text()).toBe(200);
    expect(await balance(account.id)).toBe("9849.75");

    const bulk = await request.patch("/api/transactions/bulk", {
      data: { kind: "expense", ids: [id], action: { type: "setCategory", categoryId: "expense-type-groceries" } },
    });
    expect(bulk.status(), await bulk.text()).toBe(200);

    const row = await prisma.expenseTransaction.findUniqueOrThrow({ where: { id } });
    expect(row.amount.toFixed(2)).toBe("150.25");
    expect(row.expenseTypeId).toBe("expense-type-groceries");
    expect(row.recurringExpenseId).toBe(rule.id);

    const deleted = await request.delete(`/api/expense-transactions/${id}`);
    expect(deleted.ok(), await deleted.text()).toBeTruthy();
    expect(await chargesOn(account.id)).toEqual([]);
    expect(await balance(account.id)).toBe("10000.00");
  });
});
