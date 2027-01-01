"use client"

import React from 'react'
import { AlertCircle, TrendingUp, TrendingDown, Minus, BarChart3 } from 'lucide-react'
import { useMonthlySummary } from '@/hooks/useMonthlySummary'
import { EmptyState } from '@/components/shared/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { AnimatedNumber } from '@/components/shared/AnimatedNumber'

const MonthlySummaryChart = () => {
  const { summary, isLoading, error } = useMonthlySummary();

  const formatCurrency = (value: number) => {
    return `₱${value.toLocaleString('en-PH', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    })}`;
  };

  if (isLoading) {
    return (
      <div className='flex flex-col gap-4'>
        {/* Title */}
        <h2 className='text-lg font-semibold text-foreground tracking-tight'>Monthly Summary</h2>

        {/* Income & Expense Cards Skeleton */}
        <div className='grid grid-cols-2 gap-3'>
          {/* Income Card Skeleton */}
          <div className='flex flex-col gap-1 p-3 rounded-md bg-success-950/20 border border-success-900/30'>
            <span className='text-muted-foreground text-xs'>Income</span>
            <Skeleton className='h-7 w-28' />
            <Skeleton className='h-3 w-32' />
          </div>

          {/* Expense Card Skeleton */}
          <div className='flex flex-col gap-1 p-3 rounded-md bg-error-950/20 border border-error-900/30'>
            <span className='text-muted-foreground text-xs'>Expenses</span>
            <Skeleton className='h-7 w-28' />
            <Skeleton className='h-3 w-32' />
          </div>
        </div>

        {/* Net Savings Skeleton */}
        <div className='flex items-center justify-between p-3 rounded-md bg-secondary-950/50 border border-border'>
          <span className='text-muted-foreground text-sm'>Net savings this month</span>
          <Skeleton className='h-6 w-32' />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className='flex flex-col gap-3'>
        <h2 className='text-lg font-semibold text-foreground tracking-tight'>Monthly Summary</h2>
        <div className='flex flex-col items-center justify-center py-12 text-center'>
          <AlertCircle className='h-8 w-8 text-text-error mb-2' aria-hidden='true' />
          <p className='text-foreground font-semibold text-sm'>Failed to load summary</p>
          <p className='text-muted-foreground text-xs mt-1'>{error}</p>
        </div>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className='flex flex-col gap-3'>
        <h2 className='text-lg font-semibold text-foreground tracking-tight'>Monthly Summary</h2>
        <EmptyState
          icon={BarChart3}
          title="No data for this period"
          description="Data will appear once transactions are recorded."
          variant="widget"
        />
      </div>
    );
  }

  // Calculate percentage changes
  const incomeChange = summary.lastMonth.income > 0
    ? ((summary.currentMonth.income - summary.lastMonth.income) / summary.lastMonth.income) * 100
    : 0;
  
  const expenseChange = summary.lastMonth.expenses > 0
    ? ((summary.currentMonth.expenses - summary.lastMonth.expenses) / summary.lastMonth.expenses) * 100
    : 0;

  const getChangeIcon = (change: number) => {
    if (change > 0) return TrendingUp;
    if (change < 0) return TrendingDown;
    return Minus;
  };

  const getChangeColor = (change: number, isExpense = false) => {
    if (isExpense) {
      // For expenses, negative is good (less spending)
      if (change < 0) return 'text-text-success';
      if (change > 0) return 'text-text-error';
      return 'text-muted-foreground';
    }
    // For income, positive is good
    if (change > 0) return 'text-text-success';
    if (change < 0) return 'text-text-error';
    return 'text-muted-foreground';
  };

  const IncomeIcon = getChangeIcon(incomeChange);
  const ExpenseIcon = getChangeIcon(expenseChange);

  return (
    <div className='flex flex-col gap-4'>
      {/* Title */}
      <h2 className='text-lg font-semibold text-foreground tracking-tight'>Monthly Summary</h2>

      {/* Income & Expense Cards */}
      <div className='grid grid-cols-2 gap-3'>
        {/* Income Card */}
        <div className='flex flex-col gap-1 p-3 rounded-md bg-success-950/20 border border-success-900/30'>
          <span className='text-muted-foreground text-xs'>Income</span>
          <div className='flex items-end gap-1'>
            <span className='text-foreground text-lg font-semibold'>
              ₱<AnimatedNumber value={summary.currentMonth.income} format={(n) => n.toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} />
            </span>
          </div>
          <div className={`flex items-center gap-1 text-xs ${getChangeColor(incomeChange)}`}>
            <IncomeIcon className='w-3 h-3' />
            <span>{Math.abs(incomeChange).toFixed(0)}% from {formatCurrency(summary.lastMonth.income)}</span>
          </div>
        </div>

        {/* Expense Card */}
        <div className='flex flex-col gap-1 p-3 rounded-md bg-error-950/20 border border-error-900/30'>
          <span className='text-muted-foreground text-xs'>Expenses</span>
          <div className='flex items-end gap-1'>
            <span className='text-foreground text-lg font-semibold'>
              ₱<AnimatedNumber value={summary.currentMonth.expenses} format={(n) => n.toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} />
            </span>
          </div>
          <div className={`flex items-center gap-1 text-xs ${getChangeColor(expenseChange, true)}`}>
            <ExpenseIcon className='w-3 h-3' />
            <span>{Math.abs(expenseChange).toFixed(0)}% from {formatCurrency(summary.lastMonth.expenses)}</span>
          </div>
        </div>
      </div>

      {/* Net Savings */}
      <div className='flex items-center justify-between p-3 rounded-md bg-secondary-950/50 border border-border'>
        <span className='text-muted-foreground text-sm'>Net savings this month</span>
        <span className={`text-xl font-bold ${summary.currentMonth.savings >= 0 ? 'text-text-success' : 'text-text-error'}`}>
          ₱<AnimatedNumber value={summary.currentMonth.savings} format={(n) => n.toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} />
        </span>
      </div>
    </div>
  );
};

export default MonthlySummaryChart;