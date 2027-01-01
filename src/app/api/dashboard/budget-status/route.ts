import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/lib/prisma";
import { currentPhMonth, monthRange } from "@/lib/mcp/dates";

export const dynamic = 'force-dynamic';

interface BudgetStatusItem {
  id: string;
  name: string;
  monthlyBudget: number | null;
  spentAmount: number;
  progressPercentage: number;
  isOverBudget: boolean;
}

export async function GET(req: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers()
    });

    if (!session) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const userId = session.user.id;

    const [expenseTypes, spendingGroups] = await Promise.all([
      db.expenseType.findMany({
        where: {
          userId,
        },
        select: {
          id: true,
          name: true,
          monthlyBudget: true,
        },
      }),
      // Use groupBy to let PostgreSQL aggregate spending per expense type
      db.expenseTransaction.groupBy({
        by: ['expenseTypeId'],
        where: {
          userId,
          date: monthRange(currentPhMonth()),
          isInstallment: false,
        },
        _sum: { amount: true },
      }),
    ]);

    const spendingByType: Record<string, number> = {};
    for (const group of spendingGroups) {
      spendingByType[group.expenseTypeId] = parseFloat((group._sum.amount ?? 0).toString());
    }

    // Combine expense types with spending data and calculate percentages
    const budgetStatus: BudgetStatusItem[] = expenseTypes.map(type => {
      const spentAmount = spendingByType[type.id] || 0;
      const monthlyBudget = type.monthlyBudget 
        ? parseFloat(type.monthlyBudget.toString()) 
        : null;
      
      const progressPercentage = monthlyBudget && monthlyBudget > 0
        ? (spentAmount / monthlyBudget) * 100
        : 0;
      
      const isOverBudget = monthlyBudget 
        ? spentAmount > monthlyBudget
        : false;

      return {
        id: type.id,
        name: type.name,
        monthlyBudget,
        spentAmount: Math.round(spentAmount * 100) / 100,
        progressPercentage: Math.round(progressPercentage * 100) / 100,
        isOverBudget,
      };
    });

    // ?all=true returns every category (budgets page); default is top-5 (dashboard widget).
    const returnAll = req.nextUrl.searchParams.get('all') === 'true';
    const sorted = budgetStatus.sort((a, b) => b.spentAmount - a.spentAmount);

    return NextResponse.json({
      budgets: returnAll ? sorted : sorted.slice(0, 5)
    });

  } catch (error) {
    console.error("Error fetching budget status:", error);
    return NextResponse.json(
      { error: "Failed to fetch budget status" },
      { status: 500 }
    );
  }
}