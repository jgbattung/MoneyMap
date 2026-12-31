import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/lib/prisma";
import { currentPhMonth, monthRange } from "@/lib/mcp/dates";

export const dynamic = 'force-dynamic';

interface ExpenseBreakdownItem {
  id: string;
  name: string;
  amount: number;
  percentage: number;
}

interface ExpenseBreakdownResponse {
  month: number;
  year: number;
  totalSpent: number;
  data: ExpenseBreakdownItem[];
  earliestMonth: number | null;
  earliestYear: number | null;
}

export async function GET(req: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const userId = session.user.id;

    const { searchParams } = new URL(req.url);
    const monthParam = searchParams.get("month");
    const yearParam = searchParams.get("year");

    // Validate params exist
    if (!monthParam || !yearParam) {
      return NextResponse.json(
        { error: "Missing required query parameters: month and year" },
        { status: 400 }
      );
    }

    const month = parseInt(monthParam, 10);
    const year = parseInt(yearParam, 10);

    // Validate month and year values
    if (isNaN(month) || isNaN(year) || month < 1 || month > 12 || year < 1000 || year > 9999) {
      return NextResponse.json(
        { error: "Invalid month or year. Month must be 1–12, year must be a 4-digit number." },
        { status: 400 }
      );
    }

    // Reject future months, judged by the Philippine calendar. The server clock is
    // UTC, which is still in the previous month until 08:00 PH on the 1st.
    const requestedMonth = `${year}-${String(month).padStart(2, "0")}`;

    if (requestedMonth > currentPhMonth()) {
      return NextResponse.json(
        { error: "Cannot retrieve expense breakdown for future months." },
        { status: 400 }
      );
    }

    const dateRange = monthRange(requestedMonth);

    // Fetch all expense types for the user
    const expenseTypes = await db.expenseType.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
      },
    });

    // Find the earliest expense transaction for this user
    const earliestTransaction = await db.expenseTransaction.findFirst({
      where: {
        userId,
        isInstallment: false,
      },
      orderBy: {
        date: 'asc',
      },
      select: {
        date: true,
      },
    });

    // Extract earliest month/year
    let earliestMonth: number | null = null;
    let earliestYear: number | null = null;

    if (earliestTransaction) {
      const earliestDate = new Date(earliestTransaction.date);
      earliestMonth = earliestDate.getMonth() + 1; // 1-indexed
      earliestYear = earliestDate.getFullYear();
    }

    // Use groupBy to let PostgreSQL aggregate spending per expense type
    const spendingGroups = await db.expenseTransaction.groupBy({
      by: ['expenseTypeId'],
      where: {
        userId,
        date: dateRange,
        isInstallment: false,
      },
      _sum: { amount: true },
    });

    const spendingByType: Record<string, number> = {};
    for (const group of spendingGroups) {
      spendingByType[group.expenseTypeId] = parseFloat((group._sum.amount ?? 0).toString());
    }

    // Calculate total spending
    const totalSpent = Object.values(spendingByType).reduce((sum, amt) => sum + amt, 0);

    // Build response, excluding types with zero spending
    const data: ExpenseBreakdownItem[] = expenseTypes
      .filter((type) => (spendingByType[type.id] ?? 0) > 0)
      .map((type) => {
        const amount = Math.round(spendingByType[type.id] * 100) / 100;
        const percentage = totalSpent > 0
          ? Math.round((amount / totalSpent) * 10000) / 100
          : 0;

        return {
          id: type.id,
          name: type.name,
          amount,
          percentage,
        };
      })
      .sort((a, b) => b.amount - a.amount);

    const response: ExpenseBreakdownResponse = {
      month,
      year,
      totalSpent: Math.round(totalSpent * 100) / 100,
      data,
      earliestMonth,
      earliestYear,
    };

    return NextResponse.json(response);

  } catch (error) {
    console.error("Error fetching expense breakdown:", error);
    return NextResponse.json(
      { error: "Failed to fetch expense breakdown" },
      { status: 500 }
    );
  }
}