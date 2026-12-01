import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { after } from "next/server";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/prisma";
import { buildExpenseWhere, parseListParams } from "@/lib/transaction-where";
import { INSTALLMENT_STATUS } from "@/lib/installments";
import { PrismaPromise } from "@prisma/client";
import { randomUUID } from "crypto";
import { onExpenseTransactionChange } from "@/lib/statement-recalculator";
import { z } from "zod";
import { findUnownedRef } from "@/lib/ownership";
import { isMoneyString, MONEY_MESSAGE } from "@/lib/validations/money";

const ServerPostExpenseSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1, "Name is required").max(100, "Name is too long"),
  amount: z.string().min(1, "Amount is required").refine(
    (val) => isMoneyString(val),
    { message: MONEY_MESSAGE("Amount") }
  ).refine(
    (val) => !isNaN(Number(val)) && Number(val) > 0,
    { message: "Amount must be a positive number" }
  ),
  accountId: z.string().min(1, "Account is required"),
  expenseTypeId: z.string().min(1, "Expense type is required"),
  expenseSubcategoryId: z.string().optional(),
  date: z.string().optional(),
  description: z.string().optional(),
  isInstallment: z.boolean(),
  installmentDuration: z.coerce.number().int().positive().optional().nullable(),
  installmentStartDate: z.string().optional().nullable(),
  tagIds: z.array(z.string()).max(10).optional(),
});

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const parsed = parseListParams(searchParams, 'expense');
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { skip, take } = parsed.data;
    const whereClause = buildExpenseWhere(session.user.id, parsed.data);

    const [total, expenseTransactions, aggregate] = await Promise.all([
      db.expenseTransaction.count({
        where: whereClause,
      }),
      db.expenseTransaction.findMany({
        where: whereClause,
        include: {
          account: true,
          expenseType: true,
          expenseSubcategory: true,
          tags: true,
        },
        orderBy: {
          date: 'desc',
        },
        ...(skip !== undefined && { skip }),
        ...(take !== undefined && { take }),
      }),
      db.expenseTransaction.aggregate({
        where: whereClause,
        _sum: { amount: true },
      }),
    ]);

    // Calculate hasMore
    const currentCount = (skip || 0) + expenseTransactions.length;
    const hasMore = currentCount < total;

    return NextResponse.json({
      transactions: expenseTransactions,
      total,
      totalAmount: aggregate._sum.amount?.toString() ?? '0',
      hasMore,
    }, { status: 200 });
  } catch (error) {
    console.error('Error getting expense transactions: ', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 },
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const body = await request.json();

    const parseResult = ServerPostExpenseSchema.safeParse(body);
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
      date,
      description,
      isInstallment,
      installmentDuration,
      installmentStartDate,
      tagIds,
    } = parseResult.data;

    if (!isInstallment && !date) {
      return NextResponse.json(
        { error: 'Date is required for regular expenses' },
        { status: 400 }
      );
    }

    if (isInstallment && (!installmentDuration || !installmentStartDate)) {
      return NextResponse.json(
        { error: 'Installment duration and start date are required for installment expenses' },
        { status: 400 }
      )
    }

    // Independent reads run together: ownership of every referenced id and the subcategory
    const [unownedRef, subcategory] = await Promise.all([
      findUnownedRef(session.user.id, {
        accountIds: [accountId],
        expenseTypeId,
        tagIds,
      }),
      expenseSubcategoryId
        ? db.expenseSubcategory.findUnique({
            where: {
              id: expenseSubcategoryId,
              userId: session.user.id,
            },
          })
        : Promise.resolve(null),
    ]);

    if (unownedRef) {
      return NextResponse.json({ error: unownedRef }, { status: 404 });
    }

    // Validate subcategory belongs to expense type if provided
    if (expenseSubcategoryId) {
      if (!subcategory) {
        return NextResponse.json(
          { error: 'Subcategory not found' },
          { status: 404 }
        );
      }

      if (subcategory.expenseTypeId !== expenseTypeId) {
        return NextResponse.json(
          { error: 'Subcategory does not belong to the selected expense type' },
          { status: 400 }
        );
      }
    }

    const parsedAmount = parseFloat(amount);
    const expenseTransactionId = id ?? randomUUID();

    let monthlyAmount: number | null = null;
    let remainingInstallments: number | null = null;

    if (isInstallment && installmentDuration) {
      monthlyAmount = parsedAmount / installmentDuration;
      remainingInstallments = installmentDuration;
    }

    const operations: PrismaPromise<unknown>[] = [];

    operations.push(
      db.expenseTransaction.create({
        data: {
          id: expenseTransactionId,
          userId: session.user.id,
          name,
          amount: parsedAmount,
          accountId,
          expenseTypeId,
          expenseSubcategoryId: expenseSubcategoryId || null,
          date: isInstallment
            ? new Date(installmentStartDate!)
            : new Date(date!),
          description: description || null,
          isInstallment: isInstallment || false,
          installmentDuration: installmentDuration ?? null,
          remainingInstallments: remainingInstallments,
          installmentStartDate: installmentStartDate ? new Date(installmentStartDate) : null,
          monthlyAmount,
          isSystemGenerated: false,
          parentInstallmentId: null,
          ...(tagIds && tagIds.length > 0 && {
            tags: { connect: tagIds.map((id) => ({ id })) },
          }),
        },
      })
    );

    if (!isInstallment) {
      operations.push(
        db.financialAccount.update({
          where: {
            id: accountId,
            userId: session.user.id,
          },
          data: {
            currentBalance: {
              decrement: parsedAmount,
            },
          },
        })
      );
    } else {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const startDate = new Date(installmentStartDate!);
      startDate.setHours(0, 0, 0, 0);

      if (startDate <= today) {
        operations.push(
          db.financialAccount.update({
            where: {
              id: accountId,
              userId: session.user.id,
            },
            data: {
              currentBalance: {
                decrement: monthlyAmount!,
              },
            },
          })
        );

        operations.push(
          db.expenseTransaction.update({
            where: {
              id: expenseTransactionId,
            },
            data: {
              lastProcessedDate: startDate,
              remainingInstallments: {
                decrement: 1,
              }
            },
          })
        );

        operations.push(
          db.expenseTransaction.create({
            data: {
              userId: session.user.id,
              accountId,
              expenseTypeId,
              expenseSubcategoryId: expenseSubcategoryId || null,
              name: `${name} (Payment 1/${installmentDuration})`,
              amount: monthlyAmount!,
              date: startDate,
              description: `Installment payment 1 of ${installmentDuration}`,
              isInstallment: false,
              isSystemGenerated: true,
              parentInstallmentId: expenseTransactionId,
              installmentStatus: isInstallment ? INSTALLMENT_STATUS.active : null,
            },
          })
        );
      }
    }

    let results: unknown[];
    try {
      results = await db.$transaction(operations);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'P2002') {
        const existing = await db.expenseTransaction.findFirst({
          where: { id: expenseTransactionId, userId: session.user.id },
        });
        if (existing) {
          return NextResponse.json(existing, { status: 200 });
        }
        return NextResponse.json(
          { error: 'Transaction id already in use' },
          { status: 409 }
        );
      }
      throw error;
    }
    const result = results[0] as { accountId: string; date: Date };
    // The financialAccount.update result (when present) carries accountType
    const accountResult = results[1] as { accountType?: string } | undefined;
    const accountType = accountResult?.accountType;

    after(async () => {
      try {
        await onExpenseTransactionChange(result.accountId, result.date, undefined, accountType);
      } catch (err) {
        console.error('Error in deferred onExpenseTransactionChange (POST expense):', err);
      }
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error('Error creating expense transaction: ', error);

    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}