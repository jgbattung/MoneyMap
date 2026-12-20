import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { findUnownedRef } from "@/lib/ownership";
import {
  RecurringExpensePauseSchema,
  RecurringExpenseUpdateSchema,
  normalizeSchedule,
} from "@/lib/validations/recurring-expense";
import {
  firstChargeDate,
  nextChargeDateError,
  parseDateOnly,
  phToday,
  scheduleEquals,
  type Schedule,
} from "@/lib/recurring";

export const dynamic = 'force-dynamic';

const ruleInclude = {
  account: { select: { id: true, name: true, accountType: true } },
  expenseType: { select: { id: true, name: true } },
  expenseSubcategory: { select: { id: true, name: true } },
} as const;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const userId = session.user.id;

    const pauseResult = RecurringExpensePauseSchema.safeParse(body);
    const updateResult = pauseResult.success ? null : RecurringExpenseUpdateSchema.safeParse(body);

    if (updateResult && !updateResult.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: updateResult.error.flatten() },
        { status: 400 }
      );
    }

    const edit = updateResult?.success ? updateResult.data : null;

    const [firstStored, unownedRef, subcategory] = await Promise.all([
      db.recurringExpense.findFirst({ where: { id, userId }, include: ruleInclude }),
      edit
        ? findUnownedRef(userId, { accountIds: [edit.accountId], expenseTypeId: edit.expenseTypeId })
        : Promise.resolve(null),
      edit?.expenseSubcategoryId
        ? db.expenseSubcategory.findUnique({ where: { id: edit.expenseSubcategoryId, userId } })
        : Promise.resolve(null),
    ]);

    if (!firstStored) {
      return NextResponse.json({ error: 'Recurring expense not found' }, { status: 404 });
    }

    if (!pauseResult.success) {
      if (!edit) {
        return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
      }

      if (unownedRef) {
        return NextResponse.json({ error: unownedRef }, { status: 404 });
      }

      if (edit.expenseSubcategoryId) {
        if (!subcategory) {
          return NextResponse.json({ error: 'Subcategory not found' }, { status: 404 });
        }
        if (subcategory.expenseTypeId !== edit.expenseTypeId) {
          return NextResponse.json(
            { error: 'Subcategory does not belong to the selected expense type' },
            { status: 400 }
          );
        }
      }
    }

    const today = phToday();
    const newSchedule = edit ? normalizeSchedule(edit) : null;

    // Compare-and-set: the write only matches while every stored field the
    // computation read is unchanged; a concurrent change makes it miss (P2025).
    let stored = firstStored;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) {
        const reread = await db.recurringExpense.findFirst({ where: { id, userId }, include: ruleInclude });
        if (!reread) {
          return NextResponse.json({ error: 'Recurring expense not found' }, { status: 404 });
        }
        stored = reread;
      }

      const storedSchedule: Schedule = {
        frequency: stored.frequency,
        dayOfWeek: stored.dayOfWeek,
        dayOfMonth: stored.dayOfMonth,
        monthOfYear: stored.monthOfYear,
      };

      let data: Prisma.RecurringExpenseUncheckedUpdateInput;
      if (pauseResult.success) {
        const { isPaused } = pauseResult.data;
        if (isPaused === stored.isPaused) {
          return NextResponse.json(stored, { status: 200 });
        }
        data = isPaused
          ? { isPaused: true }
          : {
              isPaused: false,
              nextChargeDate: firstChargeDate(storedSchedule, today, stored.lastPostedDate),
            };
      } else {
        let nextChargeDate: Date = stored.nextChargeDate;
        if (edit!.nextChargeDate) {
          nextChargeDate = parseDateOnly(edit!.nextChargeDate);
          const dateError = nextChargeDateError(newSchedule!, nextChargeDate, today, stored.lastPostedDate);
          if (dateError) {
            return NextResponse.json({ error: dateError }, { status: 400 });
          }
        } else if (!scheduleEquals(newSchedule!, storedSchedule)) {
          nextChargeDate = firstChargeDate(newSchedule!, today, stored.lastPostedDate);
        }
        data = {
          name: edit!.name,
          amount: edit!.amount,
          accountId: edit!.accountId,
          expenseTypeId: edit!.expenseTypeId,
          expenseSubcategoryId: edit!.expenseSubcategoryId ?? null,
          description: edit!.description ?? null,
          ...newSchedule!,
          nextChargeDate,
        };
      }

      try {
        const rule = await db.recurringExpense.update({
          where: {
            id,
            userId,
            isPaused: stored.isPaused,
            frequency: stored.frequency,
            dayOfWeek: stored.dayOfWeek,
            dayOfMonth: stored.dayOfMonth,
            monthOfYear: stored.monthOfYear,
            nextChargeDate: stored.nextChargeDate,
            lastPostedDate: stored.lastPostedDate,
          },
          data,
          include: ruleInclude,
        });
        return NextResponse.json(rule, { status: 200 });
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'P2025') continue;
        throw error;
      }
    }

    return NextResponse.json({ error: 'Recurring expense changed, try again' }, { status: 409 });
  } catch (error) {
    console.error('Error updating recurring expense: ', error);

    if (error instanceof Error && 'code' in error && error.code === 'P2025') {
      return NextResponse.json({ error: 'Recurring expense not found' }, { status: 404 });
    }

    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await db.recurringExpense.delete({
      where: { id, userId: session.user.id },
    });

    return NextResponse.json({ message: 'Recurring expense deleted' }, { status: 200 });
  } catch (error) {
    console.error('Error deleting recurring expense: ', error);

    if (error instanceof Error && 'code' in error && error.code === 'P2025') {
      return NextResponse.json({ error: 'Recurring expense not found' }, { status: 404 });
    }

    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
