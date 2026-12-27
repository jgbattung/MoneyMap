import { test, expect, type Locator, type Page } from "@playwright/test";
import { clearDatabase, seedBaseData, createTestSession, prisma } from "../../playwright/utils/db";
import {
  expectControlsReachable,
  expectFullyVisible,
  findUnreachableControls,
  settle,
} from "./helpers/overlay-scroll";

// MM-052: on a phone, the recurring, pay plan and budget drawers cut off fields and buttons
// and could not scroll to them. MM-053: on a short desktop window, five side panels and the
// transaction filters did the same. happy-dom has no layout engine, so this is measured
// with real wheel scrolling in Chromium.

const USER_ID = "test-user-id";
const PHONES = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
];
const DESKTOP = { width: 1280, height: 640 };
const SUBCATEGORIES = Array.from({ length: 12 }, (_, i) => `Subcategory ${i + 1}`);

const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });

// Waits for the form's last button, so a loading state is never measured in its place.
async function openedOverlay(page: Page, lastButton: string) {
  const overlay = page.getByRole("dialog");
  await expect(button(overlay, lastButton)).toBeVisible();
  await settle(overlay);
  return overlay;
}

async function openNewRule(page: Page) {
  await page.goto("/recurring");
  await button(page, "New recurring expense").click();
  return openedOverlay(page, "Cancel");
}

async function openExistingRule(page: Page) {
  await page.goto("/recurring");
  await page.getByRole("button", { name: /Scroll rule/ }).click();
  const drawer = await openedOverlay(page, "Delete recurring expense");
  // Rendered only once the categories have loaded.
  await expect(drawer.getByLabel("Subcategory (Optional)")).toBeVisible();
  return drawer;
}

async function openPlans(page: Page) {
  await page.goto("/pay-division");
  await page.getByRole("tab", { name: "Plans" }).click();
}

async function openNewPlan(page: Page) {
  await openPlans(page);
  await button(page, "New plan").click();
  return openedOverlay(page, "Cancel");
}

async function openExistingPlan(page: Page) {
  await openPlans(page);
  await page.getByRole("button", { name: /Scroll plan/ }).click();
  const drawer = await openedOverlay(page, "Delete plan");
  await expect(drawer.getByLabel("Line 4 name")).toBeVisible();
  return drawer;
}

async function openNewBudget(page: Page) {
  await page.goto("/budgets");
  await button(page, "Add budget").click();
  const drawer = await openedOverlay(page, "Cancel");
  const input = drawer.getByPlaceholder("e.g., GrabCar, Train, Bus");
  for (const name of SUBCATEGORIES) {
    await input.fill(name);
    await input.press("Enter");
    await expect(drawer.getByText(name, { exact: true })).toBeVisible();
  }
  return drawer;
}

async function openExistingBudget(page: Page) {
  await page.goto("/budgets");
  await page.getByRole("heading", { name: "Groceries" }).click();
  const drawer = await openedOverlay(page, "Delete budget");
  await expect(drawer.getByText(SUBCATEGORIES[SUBCATEGORIES.length - 1], { exact: true })).toBeVisible();
  return drawer;
}

// The menu on an account or card tile. Its trigger has no accessible name.
async function openEditFromMenu(page: Page, path: string, name: string) {
  await page.goto(path);
  await page
    .locator(".money-map-card-interactive", { hasText: name })
    .locator('[data-slot="dropdown-menu-trigger"]')
    .click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  return openedOverlay(page, "Delete account");
}

const openEditCard = (page: Page) => openEditFromMenu(page, "/cards", "Scroll card");
const openEditAccount = (page: Page) => openEditFromMenu(page, "/accounts", "Scroll account");

async function openFromSidebar(page: Page, action: string) {
  await page.goto("/dashboard");
  await button(page, action).click();
  return openedOverlay(page, "Cancel");
}

const openNewIncome = (page: Page) => openFromSidebar(page, "Add income");
const openNewTransfer = (page: Page) => openFromSidebar(page, "Add transfer");

async function openEditInstallment(page: Page) {
  await page.goto("/expenses");
  await page.getByRole("tab", { name: "Installments" }).click();
  await button(page, "Edit installment").click();
  const panel = await openedOverlay(page, "Delete installment");
  // Rendered only once the categories have loaded.
  await expect(panel.getByLabel("Subcategory (Optional)")).toBeVisible();
  return panel;
}

async function openFilters(page: Page) {
  await page.goto("/transactions");
  // The page has one Filters button per table.
  const expenses = page.locator("section", { has: page.getByRole("heading", { name: "Expenses", exact: true }) });
  await button(expenses, "Filters").click();
  return openedOverlay(page, "Apply");
}

// The scroll container around the given field: how far it is scrolled, and how far it can go.
// When nothing around the field scrolls, this is the overlay itself.
function bodyScroll(field: Locator) {
  return field.evaluate((input) => {
    const overlay = input.closest('[role="dialog"]')!;
    let body = input.parentElement!;
    while (body !== overlay && !/auto|scroll/.test(getComputedStyle(body).overflowY)) body = body.parentElement!;
    const { x, y, width, height } = body.getBoundingClientRect();
    return {
      top: body.scrollTop,
      max: body.scrollHeight - body.clientHeight,
      centre: { x: x + width / 2, y: y + height / 2 },
    };
  });
}

async function wheelBody(page: Page, field: Locator, deltaY: number) {
  const { centre } = await bodyScroll(field);
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.wheel(0, deltaY);
}

async function expectFooterStaysVisible(page: Page, overlay: Locator, field: Locator, names: string[]) {
  const footer = names.map((name) => button(overlay, name));

  // Adding subcategories may have scrolled the body, so start from its top.
  await wheelBody(page, field, -5000);
  await expect.poll(async () => (await bodyScroll(field)).top).toBe(0);
  const { max } = await bodyScroll(field);
  expect(max, "the fields should overflow").toBeGreaterThan(20);
  await expectFullyVisible(overlay, footer, "before scrolling");

  await wheelBody(page, field, Math.round(max / 2));
  await expect.poll(async () => (await bodyScroll(field)).top).toBeGreaterThan(0);
  await expectFullyVisible(overlay, footer, "while the fields scroll");
  expect((await bodyScroll(field)).top, "should be measured part way").toBeLessThan(max - 1);

  await wheelBody(page, field, 5000);
  await expect.poll(async () => (await bodyScroll(field)).top).toBeGreaterThanOrEqual(max - 1);
  await expectFullyVisible(overlay, footer, "at the bottom");
}

test.describe("Every control in an overlay can be reached by scrolling", () => {
  test.beforeAll(async () => {
    await clearDatabase();
    await seedBaseData();
    await createTestSession(USER_ID);

    const account = await prisma.financialAccount.create({
      data: {
        userId: USER_ID,
        name: "Scroll account",
        accountType: "SAVINGS",
        initialBalance: "1000",
        currentBalance: "1000",
      },
    });
    await prisma.expenseSubcategory.createMany({
      data: SUBCATEGORIES.map((name) => ({ userId: USER_ID, expenseTypeId: "expense-type-groceries", name })),
    });
    const card = await prisma.financialAccount.create({
      data: {
        userId: USER_ID,
        name: "Scroll card",
        accountType: "CREDIT_CARD",
        initialBalance: "0",
        currentBalance: "0",
      },
    });
    await prisma.expenseTransaction.create({
      data: {
        userId: USER_ID,
        accountId: card.id,
        expenseTypeId: "expense-type-groceries",
        name: "Scroll installment",
        amount: "6000",
        date: new Date("2026-11-01T00:00:00Z"),
        isInstallment: true,
        installmentDuration: 6,
        remainingInstallments: 6,
        installmentStartDate: new Date("2026-11-01T00:00:00Z"),
        monthlyAmount: "1000",
      },
    });
    await prisma.recurringExpense.create({
      data: {
        userId: USER_ID,
        accountId: account.id,
        expenseTypeId: "expense-type-groceries",
        name: "Scroll rule",
        amount: "100",
        frequency: "MONTHLY",
        dayOfMonth: 1,
        nextChargeDate: new Date("2099-01-01T00:00:00Z"),
      },
    });
    await prisma.payPlan.create({
      data: {
        userId: USER_ID,
        name: "Scroll plan",
        savePercent: "30",
        sourceAccountId: account.id,
        saveAccountId: account.id,
        spendAccountId: account.id,
        transferTypeId: "transfer-type-internal",
        lines: ["One", "Two", "Three", "Four"].map((name) => ({ name, kind: "PERCENT", value: "25" })),
      },
    });
  });

  test.afterAll(async () => {
    // Leave the same baseline the global setup creates, for the specs that follow.
    await clearDatabase();
    await seedBaseData();
    await createTestSession(USER_ID);
    await prisma.$disconnect();
  });

  for (const viewport of PHONES) {
    const size = `${viewport.width}x${viewport.height}`;

    for (const [form, open] of [
      ["new recurring expense", openNewRule],
      ["existing recurring expense", openExistingRule],
      ["new pay plan", openNewPlan],
      ["existing pay plan", openExistingPlan],
    ] as const) {
      test(`${form} at ${size}: every control is reachable`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await expectControlsReachable(page, await open(page));
      });
    }

    for (const [form, open, footer] of [
      ["new budget", openNewBudget, ["Add budget", "Cancel"]],
      ["existing budget", openExistingBudget, ["Update budget", "Cancel", "Delete budget"]],
    ] as const) {
      test(`${form} at ${size}: buttons stay visible while the fields scroll, and every control is reachable`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        const drawer = await open(page);
        await expectFooterStaysVisible(page, drawer, drawer.getByLabel("Budget name"), [...footer]);
        await expectControlsReachable(page, drawer);
      });
    }
  }

  for (const [panel, open] of [
    ["edit card", openEditCard],
    ["edit account", openEditAccount],
    ["add income", openNewIncome],
    ["add transfer", openNewTransfer],
    ["edit installment", openEditInstallment],
  ] as const) {
    test(`${panel} panel at 1280x640: every control is reachable`, async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      await expectControlsReachable(page, await open(page));
    });
  }

  test("transaction filters at 1280x640: Reset and Apply stay visible while the fields scroll, and every control is reachable", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const panel = await openFilters(page);
    await expectFullyVisible(panel, [button(panel, "Reset"), button(panel, "Apply")], "as the panel opens");
    await expectFooterStaysVisible(page, panel, panel.getByLabel("Minimum amount"), ["Reset", "Apply"]);
    await expectControlsReachable(page, panel);
  });

  test("putting the original defect back makes the check report the submit button", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const drawer = await openNewRule(page);
    // What `className="block md:hidden"` did: it replaced the drawer's own `flex`.
    await drawer.evaluate((el) => {
      el.style.display = "block";
    });
    expect(await findUnreachableControls(page, drawer)).toContain("button: Create recurring expense");
  });
});
