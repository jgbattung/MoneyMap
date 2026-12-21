import { auth } from "@/lib/auth";
import { db } from "@/lib/prisma";
import { ExpenseTypeValidation } from "@/lib/validations/expense";
import { PrismaPromise } from "@prisma/client";
import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params } : { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const session = await auth.api.getSession({
      headers: await headers()
    });

    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const expenseType = await db.expenseType.findUnique({
      where: {
        id: id,
        userId: session.user.id
      },
      include: {
        subcategories: {
          orderBy: {
            name: 'asc'
          }
        }
      }
    });

    if (!expenseType) {
      return NextResponse.json(
        { error: 'Expense type not found' },
        { status: 404 }
      );
    }

    return NextResponse.json(expenseType, { status: 200 });

  } catch (error) {
    console.error('Error getting expense type: ', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const session = await auth.api.getSession({
      headers: await headers()
    });

    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const body = await request.json();

    const parseResult = ExpenseTypeValidation.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parseResult.error.flatten() },
        { status: 400 }
      );
    }

    const { name, monthlyBudget } = parseResult.data;
    const { subcategoryChanges } = body;

    const operations: PrismaPromise<unknown>[] = [];

    // Update the expense type
    operations.push(
      db.expenseType.update({
        where: {
          id: id,
          userId: session.user.id,
        },
        data: {
          name,
          monthlyBudget: monthlyBudget ? parseFloat(monthlyBudget) : null,
        }
      })
    );

    // Handle subcategory changes if provided
    if (subcategoryChanges) {
      const { toCreate, toUpdate, toDelete } = subcategoryChanges;

      // Create new subcategories
      if (toCreate && Array.isArray(toCreate) && toCreate.length > 0) {
        operations.push(
          db.expenseSubcategory.createMany({
            data: toCreate.map((sub: { name: string }) => ({
              userId: session.user.id,
              expenseTypeId: id,
              name: sub.name,
            }))
          })
        );
      }

      // Update existing subcategories
      if (toUpdate && Array.isArray(toUpdate) && toUpdate.length > 0) {
        for (const sub of toUpdate) {
          operations.push(
            db.expenseSubcategory.update({
              where: {
                id: sub.id,
                userId: session.user.id,
              },
              data: {
                name: sub.name,
              }
            })
          );
        }
      }

      if (toDelete && Array.isArray(toDelete) && toDelete.length > 0) {
        operations.push(
          db.expenseSubcategory.deleteMany({
            where: {
              id: { in: toDelete },
              userId: session.user.id,
            }
          })
        );
      }
    }

    await db.$transaction(operations);

    // Re-read outside the transaction
    const result = await db.expenseType.findUnique({
      where: { id: id },
      include: {
        subcategories: {
          orderBy: {
            name: 'asc'
          }
        }
      }
    });

    return NextResponse.json(result, { status: 200 });
 
  } catch (error) {
    console.error('Error updating expense type: ', error);

    if (error instanceof Error && 'code' in error && error.code === 'P2002') {
      return NextResponse.json(
        { error: 'An expense type with this name already exists' },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

export async function DELETE(
    request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const session = await auth.api.getSession({
      headers: await headers()
    });

    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const expenseTypeToDelete = await db.expenseType.findUnique({
      where: {
        id: id,
        userId: session.user.id
      },
    });

    if (!expenseTypeToDelete) {
      return NextResponse.json(
        { error: 'Expense type not found' },
        { status: 404 }
      );
    }

    if (expenseTypeToDelete.name.toLocaleLowerCase() === "uncategorized") {
      return NextResponse.json(
        { error: 'Cannot delete Uncategorized expense type' },
        { status: 400 }
      );
    }

    // Find or create "Uncategorized" before the transaction (idempotent)
    let uncategorizedType = await db.expenseType.findFirst({
      where: {
        userId: session.user.id,
        name: 'Uncategorized',
      }
    });

    if (!uncategorizedType) {
      uncategorizedType = await db.expenseType.create({
        data: {
          userId: session.user.id,
          name: "Uncategorized",
          monthlyBudget: null,
        }
      });
    }

    const results = await db.$transaction([
      db.expenseTransaction.updateMany({
        where: {
          expenseTypeId: id,
        },
        data: {
          expenseTypeId: uncategorizedType.id,
        }
      }),
      db.recurringExpense.updateMany({
        where: {
          expenseTypeId: id,
          userId: session.user.id,
        },
        data: {
          expenseTypeId: uncategorizedType.id,
        }
      }),
      db.expenseType.delete({
        where: {
          id: id,
          userId: session.user.id,
        }
      }),
    ]);

    const reassignedCount = (results[0] as { count: number }).count;

    return NextResponse.json(
      {
        message: 'Budget deleted successfully',
        reassignedCount,
      },
      { status: 200 }
    );

  } catch (error) {
    console.error('Error deleting expense type: ', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}