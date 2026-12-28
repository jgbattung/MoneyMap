import type { Locator, Page } from "@playwright/test";

// Every drawer, sheet, dialog and popover in the app: how the scroll check opens it, or why it does not.
//
// `overlay-scroll.spec.ts` runs every scenario. `src/test/overlay-scroll-coverage.test.ts` compares both
// lists with the source, and fails when an overlay is in neither. Vitest reads this file too, so it may
// only import types from Playwright, and waits with `locator.waitFor()` instead of `expect`.

export type OverlayElement =
  | "DrawerContent"
  | "SheetContent"
  | "DialogContent"
  | "AlertDialogContent"
  | "PopoverContent";

export interface OverlayEntry {
  file: string;
  element: OverlayElement;
  /** 1 for the first `element` in the file, 2 for the second. */
  position: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Scenario extends OverlayEntry {
  state: string;
  sizes: Size[];
  /** Opens the overlay and returns it once its content has loaded. */
  open: (page: Page) => Promise<Locator>;
  /** Buttons that must stay on screen while the fields around `field` scroll. */
  pinned?: { field: string; buttons: string[] };
  /** Switches the open overlay to other states, in order. Each shows other controls and is checked too. */
  then?: State[];
}

interface State {
  state: string;
  show: (page: Page, overlay: Locator) => Promise<void>;
}

export interface Picker extends OverlayEntry {
  element: "PopoverContent";
  reason: string;
}

const PHONES: Size[] = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
];
const DESKTOP: Size[] = [{ width: 1280, height: 640 }];
const ALL_SIZES = [...PHONES, ...DESKTOP];

// Seeded by the spec.
export const SUBCATEGORIES = Array.from({ length: 12 }, (_, i) => `Subcategory ${i + 1}`);

export const TAG = "Scroll tag";

// Ordinary names, too long for the two account fields that share a row on a phone.
export const LONG_ACCOUNTS = ["UnionBank Savings Account", "Security Bank Savings Account"];

// The day the spec's transactions are on. Read once, so a run that passes midnight keeps one day.
const now = new Date();
export const SEED_DAY = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);

const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });

// Waits for the overlay's last button, so a loading state is never measured in its place.
async function opened(page: Page, lastButton: string, role: "dialog" | "alertdialog" = "dialog") {
  const overlay = page.getByRole(role);
  await button(overlay, lastButton).waitFor();
  return overlay;
}

// As `opened`, for forms whose subcategory field is rendered only once the categories have loaded.
async function openedWithSubcategory(page: Page, lastButton: string) {
  const overlay = await opened(page, lastButton);
  await overlay.getByLabel("Subcategory (Optional)").waitFor();
  return overlay;
}

const fromPageButton = (path: string, name: string) => async (page: Page) => {
  await page.goto(path);
  await button(page, name).click();
  return opened(page, "Cancel");
};

// The menu on an account or card tile. Its trigger has no accessible name.
const editFromTile = (path: string, name: string) => async (page: Page) => {
  await page.goto(path);
  await page
    .locator(".money-map-card-interactive", { hasText: name })
    .locator('[data-slot="dropdown-menu-trigger"]')
    .click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  return opened(page, "Delete account");
};

// The floating action button on phones. Its buttons have no accessible names.
const fromFloatingButton = (colour: string) => async (page: Page) => {
  await page.goto("/dashboard");
  await page.locator("button.bg-primary-600.rounded-full").click();
  await page.locator(`button.${colour}.rounded-full`).click();
  return opened(page, "Cancel");
};

// An item in a list is a card on phones and a table row on desktop. Both are rendered, one is visible.
const listItem = (page: Page, name: string) =>
  page.locator(".money-map-card-interactive, tr", { hasText: name }).filter({ visible: true });

async function chooseRowAction(page: Page, path: string, name: string, action: string) {
  await page.goto(path);
  await button(listItem(page, name), "Row actions").click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

async function duplicateExpense(page: Page) {
  await chooseRowAction(page, "/expenses", "Scroll expense", "Duplicate");
  return openedWithSubcategory(page, "Cancel");
}

const duplicate = (path: string, name: string) => async (page: Page) => {
  await chooseRowAction(page, path, name, "Duplicate");
  return opened(page, "Cancel");
};

// A select's text does not wrap. It once made the whole form wider than the screen.
async function transferBetweenLongNames(page: Page) {
  const overlay = await fromFloatingButton("bg-secondary-500")(page);
  for (const [i, field] of ["From Account", "To Account"].entries()) {
    const select = overlay.getByLabel(field, { exact: true });
    await select.click();
    await page.getByRole("option", { name: LONG_ACCOUNTS[i], exact: true }).click();
    await select.getByText(LONG_ACCOUNTS[i], { exact: true }).waitFor();
  }
  return overlay;
}

async function changeCategory(page: Page) {
  await chooseRowAction(page, "/expenses", "Scroll expense", "Change category");
  const overlay = await opened(page, "Cancel");
  await overlay.getByLabel("Subcategory", { exact: true }).waitFor();
  return overlay;
}

async function deleteExpense(page: Page) {
  await chooseRowAction(page, "/expenses", "Scroll expense", "Delete");
  return opened(page, "Delete", "alertdialog");
}

async function editExpenseFromList(page: Page) {
  await page.goto("/expenses");
  await listItem(page, "Scroll expense").getByText("Scroll expense").click();
  return openedWithSubcategory(page, "Delete expense");
}

// Only a credit card has these fields, and they take the place of the date.
const installment: State = {
  state: "installment",
  show: async (page, overlay) => {
    await overlay.getByLabel("Account", { exact: true }).click();
    await page.getByRole("option", { name: "Scroll card", exact: true }).click();
    await overlay.getByRole("switch", { name: "Installment" }).click();
    await overlay.getByLabel("Installment duration (months)").waitFor();
    await overlay.getByLabel("Installment start date").waitFor();
  },
};

// A chosen tag adds a button that removes it.
const tag: State = {
  state: "tag",
  show: async (page, overlay) => {
    const input = overlay.getByPlaceholder("Add tags...");
    await input.fill(TAG);
    // Before the tags have loaded, Enter would create a second one.
    await page.getByRole("option", { name: new RegExp(`^${TAG}`) }).waitFor();
    await input.press("Enter");
    await button(overlay, `Remove ${TAG}`).waitFor();
    // The tag list covers the form until its closing animation ends.
    await page.locator('[data-slot="popover-content"]').waitFor({ state: "detached" });
  },
};

// One check covers both: the second state keeps the tag.
const withTag = ({ state, show }: State): State => ({
  state: `tag and ${state}`,
  show: async (page, overlay) => {
    await tag.show(page, overlay);
    await show(page, overlay);
  },
});

const fee: State = {
  state: "fee",
  show: async (_page, overlay) => {
    // Not a click: leaving the empty name field shows its error, which moves the checkbox from under the pointer.
    await overlay.getByRole("checkbox", { name: "This transfer has a fee" }).press("Space");
    await overlay.getByLabel("Fee Amount").waitFor();
  },
};

// The rule form starts as monthly. Each frequency has its own schedule fields.
const repeats = (frequency: string, lastField: string): State => ({
  state: frequency.toLowerCase(),
  show: async (page, overlay) => {
    await overlay.getByLabel("Repeats").click();
    await page.getByRole("option", { name: frequency, exact: true }).click();
    await overlay.getByLabel(lastField, { exact: true }).waitFor();
  },
});
const otherSchedules = [repeats("Weekly", "Day of week"), repeats("Yearly", "Day")];

// Renaming replaces the name in the row with a field and two buttons.
const renameSubcategory: State = {
  state: "renaming a subcategory",
  show: async (_page, overlay) => {
    const name = SUBCATEGORIES[SUBCATEGORIES.length - 1];
    await overlay.getByText(name, { exact: true }).click();
    await overlay.locator(`input[value="${name}"]`).waitFor();
  },
};

const editFromList = (path: string, name: string, lastButton: string) => async (page: Page) => {
  await page.goto(path);
  await listItem(page, name).getByText(name).click();
  return opened(page, lastButton);
};

// Calendar opens the edit drawers on desktop too.
async function clickInCalendar(page: Page, name: string) {
  await page.clock.setFixedTime(SEED_DAY);
  // Not the Calendar button: a click before the page is interactive is lost.
  await page.goto("/transactions?view=calendar");
  await page.getByRole("button", { name: /^Today/ }).click();
  await page.getByTestId("calendar-day-panel").getByText(name).click();
}

async function editExpenseFromCalendar(page: Page) {
  await clickInCalendar(page, "Scroll expense");
  return openedWithSubcategory(page, "Delete expense");
}

const editFromCalendar = (name: string, lastButton: string) => async (page: Page) => {
  await clickInCalendar(page, name);
  return opened(page, lastButton);
};

async function editInstallment(page: Page) {
  await page.goto("/expenses");
  await page.getByRole("tab", { name: "Installments" }).click();
  const row = listItem(page, "Scroll installment");
  // The whole card opens the drawer on phones. Desktop has a button in the row.
  const isPhone = page.viewportSize()!.width < 768;
  await (isPhone ? row.getByText("Scroll installment") : button(row, "Edit installment")).click();
  return openedWithSubcategory(page, "Delete installment");
}

export const openNewRule = fromPageButton("/recurring", "New recurring expense");

async function openExistingRule(page: Page) {
  await page.goto("/recurring");
  await page.getByRole("button", { name: /Scroll rule/ }).click();
  return openedWithSubcategory(page, "Delete recurring expense");
}

async function openPlans(page: Page) {
  await page.goto("/pay-division");
  await page.getByRole("tab", { name: "Plans" }).click();
}

async function openNewPlan(page: Page) {
  await openPlans(page);
  await button(page, "New plan").click();
  return opened(page, "Cancel");
}

async function openExistingPlan(page: Page) {
  await openPlans(page);
  await page.getByRole("button", { name: /Scroll plan/ }).click();
  const overlay = await opened(page, "Delete plan");
  await overlay.getByLabel("Line 4 name").waitFor();
  return overlay;
}

async function openNewBudget(page: Page) {
  const overlay = await fromPageButton("/budgets", "Add budget")(page);
  const input = overlay.getByPlaceholder("e.g., GrabCar, Train, Bus");
  for (const name of SUBCATEGORIES) {
    await input.fill(name);
    await input.press("Enter");
    await overlay.getByText(name, { exact: true }).waitFor();
  }
  return overlay;
}

async function openExistingBudget(page: Page) {
  await page.goto("/budgets");
  await listItem(page, "Groceries").getByText("Groceries").click();
  const overlay = await opened(page, "Delete budget");
  await overlay.getByText(SUBCATEGORIES[SUBCATEGORIES.length - 1], { exact: true }).waitFor();
  return overlay;
}

async function openExistingIncomeType(page: Page) {
  await page.goto("/income");
  await page.locator(".money-map-card-interactive", { hasText: "Freelance" }).click();
  return opened(page, "Delete income type");
}

const openPhoneFilters = (path: string) => async (page: Page) => {
  await page.goto(path);
  await button(page, "Filters").click();
  return opened(page, "Apply");
};

const openDesktopFilters = (table: string) => async (page: Page) => {
  await page.goto("/transactions");
  // The page has one Filters button per table.
  const section = page.locator("section", { has: page.getByRole("heading", { name: table, exact: true }) });
  await button(section, "Filters").click();
  return opened(page, "Apply");
};

async function openBulkAction(page: Page, action: string) {
  await page.goto("/expenses");
  const row = listItem(page, "Scroll expense");
  const toolbar = page.getByRole("toolbar", { name: "Bulk actions" });
  if (page.viewportSize()!.width < 768) {
    // A long press starts the selection.
    await row.getByText("Scroll expense").hover();
    await page.mouse.down();
    await toolbar.waitFor();
    await page.mouse.up();
  } else {
    await row.getByRole("checkbox", { name: "Select row" }).click();
  }
  await button(toolbar, action).click();
  return opened(page, "Apply to 1");
}

async function openBulkDate(page: Page) {
  const overlay = await openBulkAction(page, "Date");
  await overlay.getByRole("grid").waitFor();
  return overlay;
}

async function openBulkCategory(page: Page) {
  const overlay = await openBulkAction(page, "Category");
  await overlay.getByLabel("Category", { exact: true }).click();
  await page.getByRole("option", { name: "Groceries", exact: true }).click();
  await overlay.getByLabel("Subcategory", { exact: true }).waitFor();
  return overlay;
}

async function deleteTransferType(page: Page) {
  await page.goto("/transfers");
  // The delete button beside the name has no accessible name.
  await button(page, "Internal Transfer").locator("xpath=following-sibling::button").click();
  return opened(page, "Delete", "alertdialog");
}

async function openNetWorthTarget(page: Page) {
  await page.goto("/reports");
  await button(page, "Edit target").click();
  const overlay = await opened(page, "Save Target");
  await button(overlay, "Clear Target").waitFor();
  return overlay;
}

async function recordTransfer(page: Page) {
  await page.goto("/pay-division");
  await page.getByRole("checkbox", { name: "Mark Savings as done" }).click();
  return opened(page, "Confirm");
}

async function undoTransfer(page: Page) {
  await page.goto("/pay-division");
  await page.getByRole("checkbox", { name: "Undo Spending" }).click();
  return opened(page, "Undo transfer", "alertdialog");
}

const drawer = (file: string) => ({ file, element: "DrawerContent", position: 1 }) as const;
const sheet = (file: string) => ({ file, element: "SheetContent", position: 1 }) as const;
const dialog = (file: string) => ({ file, element: "DialogContent", position: 1 }) as const;
const alertDialog = (file: string) => ({ file, element: "AlertDialogContent", position: 1 }) as const;

const FORMS = "src/components/forms";
const BULK_ACTIONS = "src/components/transactions/bulk/BulkActionBar.tsx";
const CHANGE_CATEGORY = "src/components/transactions/row-actions/ChangeCategoryDialog.tsx";
const FILTERS = "src/components/transactions/filters/TransactionFilterControl.tsx";

const newAccount = fromPageButton("/accounts", "Add account");
const editAccount = editFromTile("/accounts", "Scroll account");
const newCard = fromPageButton("/cards", "Add credit card");
const editCard = editFromTile("/cards", "Scroll card");
const newIncomeType = fromPageButton("/income", "Add income category");
const duplicateIncome = duplicate("/income", "Scroll income");
const duplicateTransfer = duplicate("/transfers", "Scroll transfer");

export const SCENARIOS: Scenario[] = [
  // Drawers on phones.
  { ...drawer(`${FORMS}/CreateAccountDrawer.tsx`), state: "new", sizes: PHONES, open: newAccount },
  { ...drawer(`${FORMS}/EditAccountDrawer.tsx`), state: "edit", sizes: PHONES, open: editAccount },
  { ...drawer(`${FORMS}/CreateCardDrawer.tsx`), state: "new", sizes: PHONES, open: newCard },
  { ...drawer(`${FORMS}/EditCardDrawer.tsx`), state: "edit", sizes: PHONES, open: editCard },
  {
    ...drawer(`${FORMS}/CreateExpenseTypeDrawer.tsx`),
    state: "new",
    sizes: PHONES,
    open: openNewBudget,
    pinned: { field: "Budget name", buttons: ["Add budget", "Cancel"] },
  },
  {
    ...drawer(`${FORMS}/EditExpenseTypeDrawer.tsx`),
    state: "edit",
    sizes: PHONES,
    open: openExistingBudget,
    pinned: { field: "Budget name", buttons: ["Update budget", "Cancel", "Delete budget"] },
    then: [renameSubcategory],
  },
  { ...drawer(`${FORMS}/CreateIncomeTypeDrawer.tsx`), state: "new", sizes: PHONES, open: newIncomeType },
  { ...drawer(`${FORMS}/EditIncomeTypeDrawer.tsx`), state: "edit", sizes: PHONES, open: openExistingIncomeType },
  {
    ...drawer(`${FORMS}/CreateExpenseTransactionDrawer.tsx`),
    state: "new",
    sizes: PHONES,
    open: fromPageButton("/expenses", "Add expense"),
  },
  {
    ...drawer(`${FORMS}/CreateExpenseTransactionDrawer.tsx`),
    state: "duplicate",
    sizes: PHONES,
    open: duplicateExpense,
    then: [withTag(installment)],
  },
  {
    ...drawer(`${FORMS}/CreateIncomeTransactionDrawer.tsx`),
    state: "new",
    sizes: PHONES,
    open: fromFloatingButton("bg-success-500"),
  },
  {
    ...drawer(`${FORMS}/CreateIncomeTransactionDrawer.tsx`),
    state: "duplicate",
    sizes: PHONES,
    open: duplicateIncome,
    then: [tag],
  },
  {
    ...drawer(`${FORMS}/CreateTransferDrawer.tsx`),
    state: "new",
    sizes: PHONES,
    open: fromFloatingButton("bg-secondary-500"),
    then: [fee],
  },
  {
    ...drawer(`${FORMS}/CreateTransferDrawer.tsx`),
    state: "long account names",
    sizes: [PHONES[0]],
    open: transferBetweenLongNames,
  },
  {
    ...drawer(`${FORMS}/CreateTransferDrawer.tsx`),
    state: "duplicate",
    sizes: PHONES,
    open: duplicateTransfer,
    then: [withTag(fee)],
  },
  {
    ...drawer(`${FORMS}/EditExpenseDrawer.tsx`),
    state: "edit",
    sizes: PHONES,
    open: editExpenseFromList,
    then: [withTag(installment)],
  },
  {
    ...drawer(`${FORMS}/EditIncomeDrawer.tsx`),
    state: "edit",
    sizes: PHONES,
    open: editFromList("/income", "Scroll income", "Delete income"),
    then: [tag],
  },
  {
    ...drawer(`${FORMS}/EditTransferDrawer.tsx`),
    state: "edit",
    sizes: PHONES,
    open: editFromList("/transfers", "Scroll transfer", "Delete transfer"),
    then: [withTag(fee)],
  },
  {
    ...drawer("src/components/installments/EditInstallmentDrawer.tsx"),
    state: "edit",
    sizes: PHONES,
    open: editInstallment,
  },
  {
    ...drawer("src/components/recurring/RecurringExpenseDrawer.tsx"),
    state: "new",
    sizes: PHONES,
    open: openNewRule,
    then: otherSchedules,
  },
  {
    ...drawer("src/components/recurring/RecurringExpenseDrawer.tsx"),
    state: "edit",
    sizes: PHONES,
    open: openExistingRule,
    then: otherSchedules,
  },
  { ...drawer("src/components/pay-division/PayPlanDrawer.tsx"), state: "new", sizes: PHONES, open: openNewPlan },
  {
    ...drawer("src/components/pay-division/PayPlanDrawer.tsx"),
    state: "edit",
    sizes: PHONES,
    open: openExistingPlan,
  },
  { ...drawer(BULK_ACTIONS), state: "date", sizes: PHONES, open: openBulkDate },
  { ...drawer(BULK_ACTIONS), state: "category", sizes: PHONES, open: openBulkCategory },
  { ...drawer(FILTERS), state: "expense filters", sizes: PHONES, open: openPhoneFilters("/expenses") },
  { ...drawer(FILTERS), state: "transfer filters", sizes: PHONES, open: openPhoneFilters("/transfers") },
  { ...drawer(CHANGE_CATEGORY), state: "change category", sizes: PHONES, open: changeCategory },

  // The edit drawers Calendar opens on desktop.
  {
    ...drawer(`${FORMS}/EditExpenseDrawer.tsx`),
    state: "edit from Calendar",
    sizes: DESKTOP,
    open: editExpenseFromCalendar,
    then: [withTag(installment)],
  },
  {
    ...drawer(`${FORMS}/EditIncomeDrawer.tsx`),
    state: "edit from Calendar",
    sizes: DESKTOP,
    open: editFromCalendar("Scroll income", "Delete income"),
    then: [tag],
  },
  {
    ...drawer(`${FORMS}/EditTransferDrawer.tsx`),
    state: "edit from Calendar",
    sizes: DESKTOP,
    open: editFromCalendar("Scroll transfer", "Delete transfer"),
    then: [withTag(fee)],
  },

  // Side panels on desktop.
  { ...sheet(`${FORMS}/CreateAccountSheet.tsx`), state: "new", sizes: DESKTOP, open: newAccount },
  { ...sheet(`${FORMS}/EditAccountSheet.tsx`), state: "edit", sizes: DESKTOP, open: editAccount },
  { ...sheet(`${FORMS}/CreateCardSheet.tsx`), state: "new", sizes: DESKTOP, open: newCard },
  { ...sheet(`${FORMS}/EditCardSheet.tsx`), state: "edit", sizes: DESKTOP, open: editCard },
  { ...sheet(`${FORMS}/CreateExpenseTypeSheet.tsx`), state: "new", sizes: DESKTOP, open: openNewBudget },
  {
    ...sheet(`${FORMS}/EditExpenseTypeSheet.tsx`),
    state: "edit",
    sizes: DESKTOP,
    open: openExistingBudget,
    then: [renameSubcategory],
  },
  { ...sheet(`${FORMS}/CreateIncomeTypeSheet.tsx`), state: "new", sizes: DESKTOP, open: newIncomeType },
  { ...sheet(`${FORMS}/EditIncomeTypeSheet.tsx`), state: "edit", sizes: DESKTOP, open: openExistingIncomeType },
  {
    ...sheet(`${FORMS}/CreateExpenseTransactionSheet.tsx`),
    state: "new",
    sizes: DESKTOP,
    open: fromPageButton("/dashboard", "Add expense"),
  },
  {
    ...sheet(`${FORMS}/CreateExpenseTransactionSheet.tsx`),
    state: "duplicate",
    sizes: DESKTOP,
    open: duplicateExpense,
    then: [withTag(installment)],
  },
  {
    ...sheet(`${FORMS}/CreateIncomeTransactionSheet.tsx`),
    state: "new",
    sizes: DESKTOP,
    open: fromPageButton("/dashboard", "Add income"),
  },
  {
    ...sheet(`${FORMS}/CreateIncomeTransactionSheet.tsx`),
    state: "duplicate",
    sizes: DESKTOP,
    open: duplicateIncome,
    then: [tag],
  },
  {
    ...sheet(`${FORMS}/CreateTransferSheet.tsx`),
    state: "new",
    sizes: DESKTOP,
    open: fromPageButton("/dashboard", "Add transfer"),
    then: [fee],
  },
  {
    ...sheet(`${FORMS}/CreateTransferSheet.tsx`),
    state: "duplicate",
    sizes: DESKTOP,
    open: duplicateTransfer,
    then: [fee],
  },
  {
    ...sheet("src/components/installments/EditInstallmentSheet.tsx"),
    state: "edit",
    sizes: DESKTOP,
    open: editInstallment,
  },
  {
    ...sheet("src/components/recurring/RecurringExpenseSheet.tsx"),
    state: "new",
    sizes: DESKTOP,
    open: openNewRule,
    then: otherSchedules,
  },
  {
    ...sheet("src/components/recurring/RecurringExpenseSheet.tsx"),
    state: "edit",
    sizes: DESKTOP,
    open: openExistingRule,
    then: otherSchedules,
  },
  { ...sheet("src/components/pay-division/PayPlanSheet.tsx"), state: "new", sizes: DESKTOP, open: openNewPlan },
  {
    ...sheet("src/components/pay-division/PayPlanSheet.tsx"),
    state: "edit",
    sizes: DESKTOP,
    open: openExistingPlan,
  },

  // Form popovers and the dialog that only desktop uses.
  { file: BULK_ACTIONS, element: "PopoverContent", position: 1, state: "date", sizes: DESKTOP, open: openBulkDate },
  {
    file: BULK_ACTIONS,
    element: "PopoverContent",
    position: 1,
    state: "category",
    sizes: DESKTOP,
    open: openBulkCategory,
  },
  {
    file: FILTERS,
    element: "PopoverContent",
    position: 1,
    state: "expense filters",
    sizes: DESKTOP,
    open: openDesktopFilters("Expenses"),
    pinned: { field: "Minimum amount", buttons: ["Reset", "Apply"] },
  },
  {
    file: FILTERS,
    element: "PopoverContent",
    position: 1,
    state: "transfer filters",
    sizes: DESKTOP,
    open: openDesktopFilters("Transfers"),
    pinned: { field: "Minimum amount", buttons: ["Reset", "Apply"] },
  },
  { ...dialog(CHANGE_CATEGORY), state: "change category", sizes: DESKTOP, open: changeCategory },

  // Dialogs used at every size.
  {
    ...alertDialog("src/components/shared/DeleteDialog.tsx"),
    state: "delete expense",
    sizes: ALL_SIZES,
    open: deleteExpense,
  },
  {
    ...alertDialog("src/components/shared/TransferTypesList.tsx"),
    state: "delete transfer type",
    sizes: ALL_SIZES,
    open: deleteTransferType,
  },
  { ...dialog(`${FORMS}/SetTargetDialog.tsx`), state: "edit", sizes: ALL_SIZES, open: openNetWorthTarget },
  {
    ...dialog("src/components/pay-division/RecordTransferDialog.tsx"),
    state: "record transfer",
    sizes: ALL_SIZES,
    open: recordTransfer,
  },
  {
    ...alertDialog("src/components/pay-division/DivisionChecklist.tsx"),
    state: "undo transfer",
    sizes: ALL_SIZES,
    open: undoTransfer,
  },
];

const picker = (file: string, reason: string, position = 1): Picker => ({
  file,
  element: "PopoverContent",
  position,
  reason,
});

const DATE = "date picker inside a form";
const CARD_GROUP = "card group list inside a form";
const TABLE_DATE = "date picker inside an editable table row";

/** Popovers that only pick a value. Never a form, and never a drawer, sheet or dialog. */
export const PICKERS: Picker[] = [
  picker(`${FORMS}/CreateCardDrawer.tsx`, CARD_GROUP),
  picker(`${FORMS}/CreateCardSheet.tsx`, CARD_GROUP),
  picker(`${FORMS}/EditCardDrawer.tsx`, CARD_GROUP),
  picker(`${FORMS}/EditCardSheet.tsx`, CARD_GROUP),
  picker(`${FORMS}/CreateExpenseTransactionDrawer.tsx`, DATE),
  picker(`${FORMS}/CreateExpenseTransactionDrawer.tsx`, DATE, 2),
  picker(`${FORMS}/CreateExpenseTransactionSheet.tsx`, DATE),
  picker(`${FORMS}/CreateExpenseTransactionSheet.tsx`, DATE, 2),
  picker(`${FORMS}/EditExpenseDrawer.tsx`, DATE),
  picker(`${FORMS}/EditExpenseDrawer.tsx`, DATE, 2),
  picker(`${FORMS}/CreateIncomeTransactionDrawer.tsx`, DATE),
  picker(`${FORMS}/CreateIncomeTransactionSheet.tsx`, DATE),
  picker(`${FORMS}/EditIncomeDrawer.tsx`, DATE),
  picker(`${FORMS}/CreateTransferDrawer.tsx`, DATE),
  picker(`${FORMS}/CreateTransferSheet.tsx`, DATE),
  picker(`${FORMS}/EditTransferDrawer.tsx`, DATE),
  picker(`${FORMS}/SetTargetDialog.tsx`, DATE),
  picker("src/components/installments/EditInstallmentDrawer.tsx", DATE),
  picker("src/components/installments/EditInstallmentSheet.tsx", DATE),
  picker("src/components/pay-division/NewDivisionCard.tsx", DATE),
  picker("src/components/pay-division/RecordTransferDialog.tsx", DATE),
  picker("src/components/recurring/RecurringExpenseForm.tsx", DATE),
  picker("src/components/reports/EventLedger.tsx", DATE),
  picker("src/components/reports/EventLedger.tsx", DATE, 2),
  picker("src/components/reports/EventLedger.tsx", DATE, 3),
  picker("src/components/reports/EventLedger.tsx", DATE, 4),
  picker("src/components/reports/TransactionAnalyzer.tsx", DATE),
  picker("src/components/reports/TransactionAnalyzer.tsx", DATE, 2),
  picker("src/components/transactions/filters/TransactionFilterFields.tsx", DATE),
  picker("src/components/shared/MultiSelectPopover.tsx", "option list inside a form"),
  picker("src/components/shared/TagInput.tsx", "tag list inside a form"),
  picker("src/components/tables/cells/EditableDateCell.tsx", TABLE_DATE),
  picker("src/components/tables/expenses/ExpenseTable.tsx", TABLE_DATE),
  picker("src/components/tables/income/IncomeTable.tsx", TABLE_DATE),
  picker("src/components/tables/transfers/TransferTable.tsx", TABLE_DATE),
];
