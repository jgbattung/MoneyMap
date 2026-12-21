import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/prisma';
import { addDays, nextOccurrenceOnOrAfter, phToday, toDateOnly } from '@/lib/recurring';
import { onExpenseTransactionChange } from '@/lib/statement-recalculator';

export const dynamic = 'force-dynamic';

interface CommittedCharge {
  accountId: string;
  accountType: string;
  date: Date;
}

interface RuleResult {
  id: string;
  posted: number;
  skipped: number;
  failed: number;
  error?: string;
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    const secret = process.env.CRON_SECRET;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : '';
    const tokenBuf = Buffer.from(token);
    const secretBuf = Buffer.from(secret ?? '');

    if (!secret || !token || tokenBuf.length !== secretBuf.length || !timingSafeEqual(tokenBuf, secretBuf)) {
      console.error('Unauthorized cron request');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const today = phToday();

    const rules = await db.recurringExpense.findMany({
      where: { isPaused: false, nextChargeDate: { lte: today } },
      include: { account: { select: { accountType: true } } },
      orderBy: { nextChargeDate: 'asc' },
    });

    // Phase A: post. Rules run concurrently; occurrences of one rule run serially, oldest first.
    const processed = await Promise.all(
      rules.map(async (rule) => {
        const result: RuleResult = { id: rule.id, posted: 0, skipped: 0, failed: 0 };
        const committed: CommittedCharge[] = [];
        const schedule = {
          frequency: rule.frequency,
          dayOfWeek: rule.dayOfWeek,
          dayOfMonth: rule.dayOfMonth,
          monthOfYear: rule.monthOfYear,
        };

        let d = rule.nextChargeDate;
        while (d <= today) {
          const next = nextOccurrenceOnOrAfter(schedule, addDays(d, 1));
          try {
            await db.$transaction([
              db.financialAccount.update({
                where: { id: rule.accountId, userId: rule.userId },
                data: { currentBalance: { decrement: rule.amount } },
              }),
              db.expenseTransaction.create({
                data: {
                  id: `rec_${rule.id}_${toDateOnly(d).replaceAll('-', '')}`,
                  userId: rule.userId,
                  accountId: rule.accountId,
                  expenseTypeId: rule.expenseTypeId,
                  expenseSubcategoryId: rule.expenseSubcategoryId,
                  name: rule.name,
                  amount: rule.amount,
                  description: rule.description,
                  date: d,
                  recurringExpenseId: rule.id,
                  isInstallment: false,
                  isSystemGenerated: false,
                },
              }),
              db.recurringExpense.update({
                where: { id: rule.id, userId: rule.userId, nextChargeDate: d, isPaused: false },
                data: { nextChargeDate: next, lastPostedDate: d },
              }),
            ]);
          } catch (error) {
            if (error instanceof Error && 'code' in error && (error.code === 'P2002' || error.code === 'P2025')) {
              result.skipped = 1;
            } else {
              console.error(`Error posting recurring expense ${rule.id}:`, error);
              result.failed = 1;
              result.error = error instanceof Error ? error.message : 'Unknown error';
            }
            break;
          }
          result.posted += 1;
          committed.push({ accountId: rule.accountId, accountType: rule.account.accountType, date: d });
          d = next;
        }

        return { result, committed };
      }),
    );

    // Phase B: recalculate credit card statements once all posting has resolved.
    const datesByCard = new Map<string, Date[]>();
    for (const { committed } of processed) {
      for (const charge of committed) {
        if (charge.accountType !== 'CREDIT_CARD') continue;
        const dates = datesByCard.get(charge.accountId) ?? [];
        if (!dates.some((existing) => existing.getTime() === charge.date.getTime())) {
          dates.push(charge.date);
        }
        datesByCard.set(charge.accountId, dates);
      }
    }
    await Promise.all(
      [...datesByCard].map(async ([accountId, dates]) => {
        for (const date of dates) {
          try {
            await onExpenseTransactionChange(accountId, date, undefined, 'CREDIT_CARD');
          } catch (err) {
            console.error('Error recalculating statement after recurring charge:', err);
          }
        }
      }),
    );

    const results = processed.map(({ result }) => result);
    return NextResponse.json({
      success: true,
      processed: rules.length,
      posted: results.reduce((sum, r) => sum + r.posted, 0),
      results,
    });
  } catch (error) {
    console.error('Error processing recurring expenses: ', error);
    return NextResponse.json({ error: 'Failed to process recurring expenses' }, { status: 500 });
  }
}
