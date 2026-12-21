import { db } from "@/lib/prisma";
import { describeSchedule, monthlyRecurringTotal, toDateOnly } from "@/lib/recurring";

/**
 * The user's recurring expense rules and the monthly recurring total.
 * Amounts are exact 2 dp decimal strings (never numbers), so the total matches the Recurring page.
 * A paused rule's stored next charge date is stale until resume recomputes it, so it is reported as null.
 */
export async function getRecurringExpenses(userId: string) {
  const rows = await db.recurringExpense.findMany({
    where: { userId },
    orderBy: [{ isPaused: "asc" }, { nextChargeDate: "asc" }, { name: "asc" }],
    select: {
      name: true,
      amount: true,
      frequency: true,
      dayOfWeek: true,
      dayOfMonth: true,
      monthOfYear: true,
      nextChargeDate: true,
      lastPostedDate: true,
      isPaused: true,
      account: { select: { name: true } },
      expenseType: { select: { name: true } },
    },
  });

  const rules = rows.map((r) => ({
    name: r.name,
    amount: r.amount.toFixed(2),
    frequency: r.frequency,
    isPaused: r.isPaused,
  }));

  return {
    currency: "PHP",
    monthlyTotal: monthlyRecurringTotal(rules),
    recurringExpenses: rows.map((r, i) => ({
      name: r.name,
      amount: rules[i].amount,
      account: r.account.name,
      category: r.expenseType.name,
      schedule: describeSchedule(r),
      status: r.isPaused ? ("PAUSED" as const) : ("ACTIVE" as const),
      nextChargeDate: r.isPaused ? null : toDateOnly(r.nextChargeDate),
      lastChargedDate: r.lastPostedDate ? toDateOnly(r.lastPostedDate) : null,
    })),
  };
}
