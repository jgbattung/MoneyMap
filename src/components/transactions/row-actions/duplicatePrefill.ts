import type { z } from "zod";
import type { ExpenseTransaction } from "@/hooks/useExpenseTransactionsQuery";
import type { IncomeTransaction } from "@/hooks/useIncomeTransactionsQuery";
import type { TransferTransaction } from "@/hooks/useTransferTransactionsQuery";
import type { createExpenseTransactionSchema } from "@/lib/validations/expense-transactions";
import type { IncomeTransactionValidation } from "@/lib/validations/income-transactions";
import type { TransferTransactionValidation } from "@/lib/validations/transfer-transactions";

export type ExpensePrefill = Partial<z.infer<typeof createExpenseTransactionSchema>>;
export type IncomePrefill = Partial<z.infer<typeof IncomeTransactionValidation>>;
export type TransferPrefill = Partial<z.infer<typeof TransferTransactionValidation>>;

export function expensePrefill(row: ExpenseTransaction): ExpensePrefill {
  return {
    name: row.name,
    amount: String(row.amount),
    accountId: row.accountId,
    expenseTypeId: row.expenseTypeId,
    expenseSubcategoryId: row.expenseSubcategoryId ?? "none",
    description: row.description ?? "",
    tagIds: (row.tags ?? []).map((t) => t.id),
    date: new Date(),
  };
}

export function incomePrefill(row: IncomeTransaction): IncomePrefill {
  return {
    name: row.name,
    amount: String(row.amount),
    accountId: row.accountId,
    incomeTypeId: row.incomeTypeId,
    description: row.description ?? "",
    tagIds: (row.tags ?? []).map((t) => t.id),
    date: new Date(),
  };
}

export function transferPrefill(row: TransferTransaction): TransferPrefill {
  return {
    name: row.name,
    amount: String(row.amount),
    fromAccountId: row.fromAccountId,
    toAccountId: row.toAccountId,
    transferTypeId: row.transferTypeId,
    notes: row.notes ?? "",
    feeAmount: row.feeExpense?.amount != null ? String(row.feeExpense.amount) : "",
    tagIds: (row.tags ?? []).map((t) => t.id),
    date: new Date(),
  };
}
