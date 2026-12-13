import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import ExpensesPage from "@/app/(app)/expenses/page";
import ExpenseTable from "@/components/tables/expenses/ExpenseTable";
import IncomeTable from "@/components/tables/income/IncomeTable";
import TransferTable from "@/components/tables/transfers/TransferTable";
import { UNDO_WINDOW_MS } from "@/lib/undoable-delete";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const account = { id: "wallet", name: "Cash wallet", currentBalance: "300.00" };
const category = { id: "food", name: "Food", subcategories: [{ id: "cafe", name: "Cafe" }] };
const newCategory = { id: "travel", name: "Travel", subcategories: [{ id: "rail", name: "Rail" }] };
const tag = { id: "work", name: "Work", color: "#abcdef" };
const original = {
  name: "Lunch receipt", amount: "24.35", date: "2025-04-03",
  accountId: account.id, account, description: "Team lunch", tags: [tag],
};
const expense = {
  ...original, id: "lunch", expenseType: category, expenseTypeId: category.id,
  expenseSubcategory: category.subcategories[0], expenseSubcategoryId: "cafe",
  isInstallment: false, installmentDuration: null, installmentStartDate: null,
};
const income = {
  ...original, id: "refund", name: "Lunch refund", incomeTypeId: category.id, incomeType: category,
};
const transfer = {
  ...original, id: "transfer", name: "Wallet transfer", fromAccount: account,
  toAccount: { id: "bank", name: "Bank" }, transferType: { id: "bank-transfer", name: "Bank transfer" },
};
const expenseRows = [
  { ...expense, id: "first", name: "Breakfast" }, expense,
  { ...expense, id: "parent", name: "Installment parent", isInstallment: true },
  { ...expense, id: "child", name: "Installment payment", isSystemGenerated: true },
];

function list(transactions: unknown[]) {
  return { transactions, total: transactions.length, totalAmount: "97.40", hasMore: false };
}

function renderList(component: ReactElement, expenses = expenseRows) {
  const data: Record<string, unknown> = {
    "/api/expense-transactions": list(expenses), "/api/income-transactions": list([income]),
    "/api/transfer-transactions": list([transfer]), "/api/accounts": [account], "/api/cards": [],
    "/api/expense-types": [category, newCategory], "/api/income-types": [category, newCategory],
    "/api/transfer-types": [transfer.transferType], "/api/tags": [tag],
  };
  const writes: { path: string; method: string; body: Record<string, unknown> | null }[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const path = new URL(input, "http://localhost").pathname;
    if (!init?.method || init.method === "GET") {
      if (!(path in data)) throw new Error("Unexpected GET " + path);
      return Response.json(data[path]);
    }
    const body = init.body ? JSON.parse(String(init.body)) : null;
    writes.push({ path, method: init.method, body });
    return Response.json({ ...(path.includes("income") ? income : expense), ...body });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}>{component}</QueryClientProvider>);
  return writes;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openRowMenu(name: string) {
  const row = await screen.findByRole("row", { name: new RegExp(name) });
  fireEvent.keyDown(within(row).getByRole("button", { name: "Row actions" }), { key: "ArrowDown" });
  return within(await screen.findByRole("menu"));
}

it("opens a prefilled expense duplicate and creates a new expense only on submit", async () => {
  vi.useFakeTimers({ toFake: ["Date"] }).setSystemTime(new Date(2026, 11, 12, 12));
  const writes = renderList(<ExpenseTable />);
  fireEvent.click((await openRowMenu(expense.name)).getByRole("menuitem", { name: "Duplicate" }));
  const form = within(await screen.findByRole("dialog"));
  expect(form.getByDisplayValue(expense.name)).toBeTruthy();
  expect(form.getByDisplayValue(expense.amount)).toBeTruthy();
  expect(form.getByDisplayValue(original.description)).toBeTruthy();
  expect(form.getAllByRole("combobox").map(el => el.textContent)).toEqual(["Cash wallet", "Food", "Cafe"]);
  expect(form.getByText("Work")).toBeTruthy();
  expect(form.getByRole("button", { name: "Date" }).textContent).toContain("December, 12, 2026");
  expect(writes).toEqual([]);
  fireEvent.click(form.getByRole("button", { name: "Add expense" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toEqual({
    path: "/api/expense-transactions", method: "POST",
    body: {
      id: expect.any(String), name: expense.name, amount: expense.amount, date: "2026-12-12",
      accountId: "wallet", expenseTypeId: "food", expenseSubcategoryId: "cafe",
      description: original.description, tagIds: ["work"], isInstallment: false,
      installmentDuration: null, installmentStartDate: null,
    },
  });
  expect(writes[0].body?.id).not.toBe(expense.id);
});

it("confirms and deletes exactly the selected expense using the existing undo window", async () => {
  const writes = renderList(<ExpenseTable />, [expenseRows[0], { ...expense, id: "delete-target" }]);
  fireEvent.click((await openRowMenu(expense.name)).getByRole("menuitem", { name: "Delete" }));
  const dialog = within(await screen.findByRole("alertdialog"));
  expect(dialog.getByText(expense.name)).toBeTruthy();
  expect(writes).toEqual([]);
  expect(screen.getByRole("row", { name: /Lunch receipt/, hidden: true })).toBeTruthy();
  vi.useFakeTimers();
  fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
  expect(screen.queryByRole("row", { name: /Lunch receipt/ })).toBeNull();
  expect(screen.getByRole("row", { name: /Breakfast/ })).toBeTruthy();
  await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));
  expect(writes).toEqual([{ path: "/api/expense-transactions/delete-target", method: "DELETE", body: null }]);
});

async function choose(label: string, value: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: value }));
}

it.each(["expense", "income"] as const)("changes only the selected %s row's category fields", async kind => {
  const isExpense = kind === "expense";
  const writes = renderList(isExpense ? <ExpenseTable /> : <IncomeTable />);
  const row = isExpense ? expense : income;
  fireEvent.click((await openRowMenu(row.name)).getByRole("menuitem", { name: "Change category" }));
  await choose("Category", "Travel");
  if (isExpense) await choose("Subcategory", "Rail");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes).toEqual([{
    path: "/api/" + kind + "-transactions/" + row.id, method: "PATCH",
    body: {
      name: row.name, date: original.date, amount: original.amount, accountId: "wallet",
      description: original.description, tagIds: ["work"],
      ...(isExpense ? {
        expenseTypeId: "travel", expenseSubcategoryId: "rail", isInstallment: false,
        installmentDuration: null, installmentStartDate: null,
      } : { incomeTypeId: "travel" }),
    },
  }]));
});

it.each([
  ["Installment parent", ["Edit", "Delete"]],
  ["Installment payment", ["Edit", "Delete"]],
  ["Wallet transfer", ["Edit", "Duplicate", "Delete"]],
] as const)("offers only the permitted actions for %s", async (name, expected) => {
  renderList(name === transfer.name ? <TransferTable /> : <ExpenseTable />);
  const menu = await openRowMenu(name);
  expect(menu.getAllByRole("menuitem").map(item => item.textContent)).toEqual(expected);
});

it("uses the mobile menu without editing or selecting and hides it in selection mode", async () => {
  renderList(<ExpensesPage />);
  const name = await screen.findByText(expense.name, { selector: "p" });
  const card = within(name.closest(".money-map-card-interactive") as HTMLElement);
  const trigger = card.getByRole("button", { name: "Row actions" });
  vi.useFakeTimers();
  fireEvent.pointerDown(trigger, { button: 0, pointerType: "touch" });
  await act(() => vi.advanceTimersByTimeAsync(600));
  fireEvent.pointerUp(trigger);
  fireEvent.click(trigger);
  expect(screen.getAllByRole("menuitem").map(item => item.textContent))
    .toEqual(["Edit", "Duplicate", "Change category", "Delete"]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(card.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  const confirmation = within(screen.getByRole("alertdialog"));
  expect(confirmation.getByText(expense.name)).toBeTruthy();
  expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
  fireEvent.click(confirmation.getByRole("button", { name: "Cancel" }));
  fireEvent.pointerDown(name, { button: 0, pointerType: "touch" });
  await act(() => vi.advanceTimersByTimeAsync(600));
  expect(card.getByRole("checkbox", { name: "Selected" })).toBeTruthy();
  expect(card.queryByRole("button", { name: "Row actions" })).toBeNull();
});
