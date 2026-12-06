import { auth } from "@/lib/auth";
import { db } from "@/lib/prisma";
import {
  onExpenseTransactionChange,
  onIncomeTransactionChange,
  onTransferTransactionChange,
} from "@/lib/statement-recalculator";
import { findUnownedRef } from "@/lib/ownership";
import { bulkEditSchema, BULK_TAG_MAX } from "@/lib/validations/bulk-edit";
import { headers } from "next/headers";
import { after, NextRequest, NextResponse } from "next/server";
import { PrismaPromise } from "@prisma/client";

export const dynamic = "force-dynamic";

type Row = {
  id: string;
  date: Date;
  accountId?: string;
  isInstallment?: boolean;
  isSystemGenerated?: boolean;
  linkedTransfer?: { id: string } | null;
  fromAccountId?: string;
  toAccountId?: string;
  transferTypeId?: string;
  feeExpenseId?: string | null;
  tags: { id: string }[];
};

const fail = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

export async function PATCH(request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return fail("Unauthorized", 401);
    const userId = session.user.id;

    const parsed = bulkEditSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const { kind, ids, action } = parsed.data;

    if (action.type === "setCategory" && kind === "transfer") {
      return fail("Category can't be changed on transfers", 400);
    }

    const where = { id: { in: ids }, userId };
    const tagSelect = { select: { id: true } };

    const rowsPromise: Promise<Row[]> =
      kind === "expense"
        ? db.expenseTransaction.findMany({
            where,
            select: {
              id: true,
              date: true,
              accountId: true,
              isInstallment: true,
              isSystemGenerated: true,
              linkedTransfer: { select: { id: true } },
              tags: tagSelect,
            },
          })
        : kind === "income"
          ? db.incomeTransaction.findMany({
              where,
              select: { id: true, date: true, accountId: true, tags: tagSelect },
            })
          : db.transferTransaction.findMany({
              where,
              select: {
                id: true,
                date: true,
                fromAccountId: true,
                toAccountId: true,
                transferTypeId: true,
                feeExpenseId: true,
                tags: tagSelect,
              },
            });

    const category = action.type === "setCategory" ? action : null;
    const subcategoryId = category?.subcategoryId ?? null;

    const [rows, unownedRef, subcategory] = await Promise.all([
      rowsPromise,
      findUnownedRef(userId, {
        tagIds:
          action.type === "addTags" || action.type === "removeTags"
            ? action.tagIds
            : undefined,
        expenseTypeId: category && kind === "expense" ? category.categoryId : undefined,
        incomeTypeId: category && kind === "income" ? category.categoryId : undefined,
      }),
      subcategoryId && kind === "expense"
        ? db.expenseSubcategory.findUnique({
            where: { id: subcategoryId, userId },
            select: { expenseTypeId: true },
          })
        : Promise.resolve(null),
    ]);

    if (rows.length !== ids.length) return fail("Transaction not found", 404);
    if (rows.some((r) => r.isInstallment || r.isSystemGenerated)) {
      return fail("Installment transactions can't be bulk edited", 400);
    }
    if (unownedRef) return fail(unownedRef, 404);
    if (subcategoryId && kind === "expense") {
      if (!subcategory) return fail("Subcategory not found", 404);
      if (subcategory.expenseTypeId !== category!.categoryId) {
        return fail("Subcategory does not belong to the selected expense type", 400);
      }
    }
    if (action.type === "addTags") {
      const overCap = rows.some(
        (r) => new Set([...r.tags.map((t) => t.id), ...action.tagIds]).size > BULK_TAG_MAX
      );
      if (overCap) return fail(`A transaction can have at most ${BULK_TAG_MAX} tags`, 400);
    }
    if (action.type === "setDate" && kind === "expense" && rows.some((r) => r.linkedTransfer)) {
      return fail("Transfer fee dates follow their transfer", 400);
    }

    const operations: PrismaPromise<unknown>[] = [];
    const newDate = action.type === "setDate" ? new Date(action.date) : undefined;

    for (const row of rows) {
      const rowWhere = { id: row.id, userId };
      let data: Record<string, unknown>;
      switch (action.type) {
        case "addTags":
          data = { tags: { connect: action.tagIds.map((id) => ({ id })) } };
          break;
        case "removeTags":
          data = { tags: { disconnect: action.tagIds.map((id) => ({ id })) } };
          break;
        case "setCategory":
          data =
            kind === "expense"
              ? { expenseTypeId: action.categoryId, expenseSubcategoryId: subcategoryId }
              : { incomeTypeId: action.categoryId };
          break;
        case "setDate":
          data = { date: newDate };
          break;
      }

      if (kind === "expense") {
        operations.push(db.expenseTransaction.update({ where: rowWhere, data }));
      } else if (kind === "income") {
        operations.push(db.incomeTransaction.update({ where: rowWhere, data }));
      } else {
        operations.push(db.transferTransaction.update({ where: rowWhere, data }));
        if (action.type === "setDate" && row.feeExpenseId) {
          operations.push(
            db.expenseTransaction.update({
              where: { id: row.feeExpenseId, userId },
              data: { date: newDate },
            })
          );
        }
      }
    }

    await db.$transaction(operations);

    if (newDate) {
      const changed = rows.map((r) => ({ ...r }));
      after(async () => {
        for (const row of changed) {
          try {
            if (kind === "expense") {
              await onExpenseTransactionChange(row.accountId!, newDate, row.date);
            } else if (kind === "income") {
              await onIncomeTransactionChange(row.accountId!, newDate, row.date);
            } else {
              await onTransferTransactionChange(
                row.fromAccountId!,
                row.toAccountId!,
                row.transferTypeId!,
                newDate,
                row.date
              );
            }
          } catch (err) {
            console.error("Error in deferred statement recalculation (bulk setDate):", err);
          }
        }
      });
    }

    return NextResponse.json({ updated: ids.length }, { status: 200 });
  } catch (error) {
    if ((error as { code?: string })?.code === "P2025") {
      return fail("Transaction not found", 404);
    }
    console.error("Error bulk editing transactions: ", error);
    return fail("Internal server error", 500);
  }
}
