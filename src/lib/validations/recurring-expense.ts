import { z } from "zod";
import { isMoneyString, MONEY_MESSAGE } from "./money";
import { isDateOnly, type Schedule } from "@/lib/recurring";

// Longest month per number (Feb allows 29: Feb 29 falls back to Feb 28 in non-leap years).
const MAX_DAY_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const scheduleFields = {
  frequency: z.enum(["WEEKLY", "MONTHLY", "YEARLY"]),
  dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  monthOfYear: z.number().int().min(1).max(12).nullable().optional(),
};

const ruleFields = {
  name: z.string().trim().min(1, "Name is required").max(100, "Name is too long"),
  amount: z
    .string()
    .min(1, "Amount is required")
    .refine((val) => isMoneyString(val), { message: MONEY_MESSAGE("Amount") })
    .refine((val) => Number(val) > 0, { message: "Amount must be a positive number" }),
  accountId: z.string().min(1, "Account is required"),
  expenseTypeId: z.string().min(1, "Category is required"),
  expenseSubcategoryId: z.string().nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  ...scheduleFields,
  nextChargeDate: z
    .string()
    .refine((val) => isDateOnly(val), { message: "Invalid date" })
    .optional(),
};

function refineSchedule(
  data: { frequency: Schedule["frequency"]; dayOfWeek?: number | null; dayOfMonth?: number | null; monthOfYear?: number | null },
  ctx: z.RefinementCtx,
) {
  if (data.frequency === "WEEKLY" && data.dayOfWeek == null) {
    ctx.addIssue({ code: "custom", path: ["dayOfWeek"], message: "Day of week is required" });
  }
  if (data.frequency === "MONTHLY" && data.dayOfMonth == null) {
    ctx.addIssue({ code: "custom", path: ["dayOfMonth"], message: "Day of month is required" });
  }
  if (data.frequency === "YEARLY") {
    if (data.monthOfYear == null) {
      ctx.addIssue({ code: "custom", path: ["monthOfYear"], message: "Month is required" });
    }
    if (data.dayOfMonth == null) {
      ctx.addIssue({ code: "custom", path: ["dayOfMonth"], message: "Day of month is required" });
    } else if (data.monthOfYear != null && data.dayOfMonth > MAX_DAY_IN_MONTH[data.monthOfYear - 1]) {
      ctx.addIssue({ code: "custom", path: ["dayOfMonth"], message: "Day is not valid for that month" });
    }
  }
}

/** Create body. `id` is the optional client idempotency key. */
export const RecurringExpenseSchema = z
  .object({ ...ruleFields, id: z.string().uuid().optional() })
  .superRefine(refineSchedule);

/** Full edit body. An omitted `nextChargeDate` means "not changed". */
export const RecurringExpenseUpdateSchema = z.object(ruleFields).superRefine(refineSchedule);

/** Pause / resume body. */
export const RecurringExpensePauseSchema = z.object({ isPaused: z.boolean() }).strict();

export type RecurringExpenseInput = z.infer<typeof RecurringExpenseSchema>;
export type RecurringExpenseUpdateInput = z.infer<typeof RecurringExpenseUpdateSchema>;

/** Nulls the day fields the frequency does not use. */
export function normalizeSchedule(input: {
  frequency: Schedule["frequency"];
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  monthOfYear?: number | null;
}): Schedule {
  switch (input.frequency) {
    case "WEEKLY":
      return { frequency: "WEEKLY", dayOfWeek: input.dayOfWeek ?? null, dayOfMonth: null, monthOfYear: null };
    case "MONTHLY":
      return { frequency: "MONTHLY", dayOfWeek: null, dayOfMonth: input.dayOfMonth ?? null, monthOfYear: null };
    case "YEARLY":
      return {
        frequency: "YEARLY",
        dayOfWeek: null,
        dayOfMonth: input.dayOfMonth ?? null,
        monthOfYear: input.monthOfYear ?? null,
      };
  }
}
