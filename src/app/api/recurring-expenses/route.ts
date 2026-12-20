import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/prisma";
import { findUnownedRef } from "@/lib/ownership";
import { RecurringExpenseSchema, normalizeSchedule } from "@/lib/validations/recurring-expense";
import { firstChargeDate, nextChargeDateError, parseDateOnly, phToday } from "@/lib/recurring";

export const dynamic = 'force-dynamic';

const ruleInclude = {
  account: { select: { id: true, name: true, accountType: true } },
  expenseType: { select: { id: true, name: true } },
  expenseSubcategory: { select: { id: true, name: true } },
} as const;

export async function GET() {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rules = await db.recurringExpense.findMany({
      where: { userId: session.user.id },
      include: ruleInclude,
      orderBy: [{ isPaused: 'asc' }, { nextChargeDate: 'asc' }, { name: 'asc' }],
    });

    return NextResponse.json(rules, { status: 200 });
  } catch (error) {
    console.error('Error getting recurring expenses: ', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();

    const parseResult = RecurringExpenseSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parseResult.error.flatten() },
        { status: 400 }
      );
    }

    const {
      id,
      name,
      amount,
      accountId,
      expenseTypeId,
      expenseSubcategoryId,
      description,
      nextChargeDate,
    } = parseResult.data;
    const userId = session.user.id;

    const [unownedRef, subcategory] = await Promise.all([
      findUnownedRef(userId, { accountIds: [accountId], expenseTypeId }),
      expenseSubcategoryId
        ? db.expenseSubcategory.findUnique({ where: { id: expenseSubcategoryId, userId } })
        : Promise.resolve(null),
    ]);

    if (unownedRef) {
      return NextResponse.json({ error: unownedRef }, { status: 404 });
    }

    if (expenseSubcategoryId) {
      if (!subcategory) {
        return NextResponse.json({ error: 'Subcategory not found' }, { status: 404 });
      }
      if (subcategory.expenseTypeId !== expenseTypeId) {
        return NextResponse.json(
          { error: 'Subcategory does not belong to the selected expense type' },
          { status: 400 }
        );
      }
    }

    const today = phToday();
    const schedule = normalizeSchedule(parseResult.data);

    let firstDate: Date;
    if (nextChargeDate) {
      firstDate = parseDateOnly(nextChargeDate);
      const dateError = nextChargeDateError(schedule, firstDate, today, null);
      if (dateError) {
        if (id) {
          const committed = await db.recurringExpense.findFirst({
            where: { id, userId },
            include: ruleInclude,
          });
          if (committed) {
            return NextResponse.json(committed, { status: 200 });
          }
        }
        return NextResponse.json({ error: dateError }, { status: 400 });
      }
    } else {
      firstDate = firstChargeDate(schedule, today, null);
    }

    try {
      const rule = await db.recurringExpense.create({
        data: {
          ...(id ? { id } : {}),
          userId,
          accountId,
          expenseTypeId,
          expenseSubcategoryId: expenseSubcategoryId ?? null,
          name,
          amount,
          description: description ?? null,
          ...schedule,
          nextChargeDate: firstDate,
          lastPostedDate: null,
          isPaused: false,
        },
        include: ruleInclude,
      });

      return NextResponse.json(rule, { status: 201 });
    } catch (error) {
      if (id && error instanceof Error && 'code' in error && error.code === 'P2002') {
        const existing = await db.recurringExpense.findFirst({
          where: { id, userId },
          include: ruleInclude,
        });
        if (existing) {
          return NextResponse.json(existing, { status: 200 });
        }
        return NextResponse.json(
          { error: 'Recurring expense id already in use' },
          { status: 409 }
        );
      }
      throw error;
    }
  } catch (error) {
    console.error('Error creating recurring expense: ', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
