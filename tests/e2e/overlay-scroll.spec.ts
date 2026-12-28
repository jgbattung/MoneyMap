import { test, expect, type Locator, type Page } from "@playwright/test";
import { clearDatabase, seedBaseData, createTestSession, prisma } from "../../playwright/utils/db";
import {
  expectControlsReachable,
  expectFullyVisible,
  findUnreachableControls,
  settle,
} from "./helpers/overlay-scroll";
import {
  LONG_ACCOUNTS,
  openNewRule,
  SCENARIOS,
  SEED_DAY,
  SUBCATEGORIES,
  TAG,
  type OverlayElement,
} from "./overlay-scroll.scenarios";

// MM-052: on a phone, the recurring, pay plan and budget drawers cut off fields and buttons
// and could not scroll to them. MM-053: on a short desktop window, five side panels and the
// transaction filters did the same. MM-054: every overlay in the scenario list is checked.
// happy-dom has no layout engine, so this is measured with real wheel scrolling in Chromium.

const USER_ID = "test-user-id";

// The slot each component in src/components/ui renders, so a scenario cannot pass on the wrong overlay.
const SLOTS: Record<OverlayElement, string> = {
  DrawerContent: "drawer-content",
  SheetContent: "sheet-content",
  DialogContent: "dialog-content",
  AlertDialogContent: "alert-dialog-content",
  PopoverContent: "popover-content",
};

const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });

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
  await expectFullyVisible(overlay, footer, "as the overlay opens");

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
    await prisma.financialAccount.createMany({
      data: LONG_ACCOUNTS.map((name) => ({
        userId: USER_ID,
        name,
        accountType: "SAVINGS" as const,
        initialBalance: "0",
        currentBalance: "0",
      })),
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
    // Stored as midnight UTC of the local day. The Calendar scenarios set the browser to the same day.
    const today = new Date(Date.UTC(SEED_DAY.getFullYear(), SEED_DAY.getMonth(), SEED_DAY.getDate()));
    await prisma.tag.create({ data: { userId: USER_ID, name: TAG, color: "#3b82f6" } });
    const subcategory = await prisma.expenseSubcategory.findFirstOrThrow({ where: { name: SUBCATEGORIES[0] } });
    await prisma.expenseTransaction.create({
      data: {
        userId: USER_ID,
        accountId: account.id,
        expenseTypeId: "expense-type-groceries",
        expenseSubcategoryId: subcategory.id,
        name: "Scroll expense",
        amount: "100",
        date: today,
      },
    });
    await prisma.incomeTransaction.create({
      data: {
        userId: USER_ID,
        accountId: account.id,
        incomeTypeId: "income-type-salary",
        name: "Scroll income",
        amount: "100",
        date: today,
      },
    });
    const transfer = await prisma.transferTransaction.create({
      data: {
        userId: USER_ID,
        fromAccountId: account.id,
        toAccountId: card.id,
        transferTypeId: "transfer-type-internal",
        name: "Scroll transfer",
        amount: 100,
        date: today,
      },
    });
    // A saved target adds the Clear Target button to its dialog.
    await prisma.user.update({ where: { id: USER_ID }, data: { netWorthTarget: "1000000" } });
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
    // One transfer still to record, and one recorded that can be undone.
    const item = {
      kind: "TRANSFER",
      amount: "100",
      fromAccountId: account.id,
      toAccountId: card.id,
      transferTypeId: "transfer-type-internal",
    } as const;
    await prisma.payDivision.create({
      data: {
        userId: USER_ID,
        planName: "Scroll division",
        savePercent: "50",
        payAmount: "200",
        saveAmount: "100",
        spendAmount: "100",
        payDate: today,
        items: {
          create: [
            { ...item, label: "Savings", sortOrder: 0 },
            { ...item, label: "Spending", sortOrder: 1, transferTransactionId: transfer.id },
          ],
        },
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

  for (const { file, element, position, state, sizes, open, pinned, then = [] } of SCENARIOS) {
    for (const viewport of sizes) {
      const overlayName = `${file.split("/").pop()} ${element} ${position}`;
      const states = [state, ...then.map((next) => next.state)].join(" and ");
      test(`${overlayName}, ${states}, at ${viewport.width}x${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        const overlay = await open(page);
        await settle(overlay);

        await expect(overlay, "should open the overlay the scenario names").toHaveAttribute(
          "data-slot",
          SLOTS[element]
        );
        if (pinned) await expectFooterStaysVisible(page, overlay, overlay.getByLabel(pinned.field), pinned.buttons);
        await expectControlsReachable(page, overlay);
        for (const next of then) {
          await next.show(page, overlay);
          await expectControlsReachable(page, overlay);
        }
        // Last, so a drawer with the wrong display still reports the controls it cuts off.
        if (element === "DrawerContent") {
          await expect(overlay, "a drawer must stay a flex column to bound its body").toHaveCSS("display", "flex");
        }
      });
    }
  }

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
