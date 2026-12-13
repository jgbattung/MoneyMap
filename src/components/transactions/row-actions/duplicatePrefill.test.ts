import { afterEach, expect, it, vi } from "vitest";
import { incomePrefill, transferPrefill } from "./duplicatePrefill";

const today = new Date("2026-12-12T04:00:00Z");
const date = "2025-04-10";
const account = { id: "savings", name: "Savings", currentBalance: 100 };
const category = { id: "interest", name: "Interest" };
const common = {
  id: "source", userId: "user", date, createdAt: date, updatedAt: date,
  tags: [{ id: "tag", name: "Monthly", color: "#abc" }],
};

afterEach(() => { vi.useRealTimers(); });

it("copies income details and tags with today's date", () => {
  vi.useFakeTimers({ toFake: ["Date"] }).setSystemTime(today);
  expect(incomePrefill({
    ...common, name: "Interest payment", amount: "13.49", accountId: account.id,
    account, incomeTypeId: category.id, incomeType: category, description: "April",
  })).toEqual({
    name: "Interest payment", amount: "13.49", accountId: "savings",
    incomeTypeId: "interest", description: "April", tagIds: ["tag"], date: today,
  });
});

it("copies a listed transfer with its fee, direction, notes and today's date", () => {
  vi.useFakeTimers({ toFake: ["Date"] }).setSystemTime(today);
  const toAccount = { id: "wallet", name: "Wallet", currentBalance: 20 };
  expect(transferPrefill({
    ...common, name: "Top up", amount: 46.75, fromAccountId: account.id,
    fromAccount: account, toAccountId: toAccount.id, toAccount, transferTypeId: "bank",
    transferType: { id: "bank", name: "Bank" }, notes: "April transfer",
    feeExpenseId: "fee-expense", feeAmount: "3.25",
  })).toEqual({
    name: "Top up", amount: "46.75", fromAccountId: "savings", toAccountId: "wallet",
    transferTypeId: "bank", notes: "April transfer", feeAmount: "3.25",
    tagIds: ["tag"], date: today,
  });
});
