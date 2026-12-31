"use client"

import React, { useState, useEffect } from 'react'
import { Pie, PieChart, Cell } from "recharts"
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import { Skeleton } from "@/components/ui/skeleton"
import { useExpenseBreakdown } from '@/hooks/useExpenseBreakdown'
import { useIncomeBreakdown } from '@/hooks/useIncomeBreakdown'
import { EmptyState } from '@/components/shared/EmptyState'
import { getCategoryColorMap, getReadableTextColor } from '@/lib/chart-colors'
import { AlertCircle, PieChart as PieChartIcon, HandCoins } from 'lucide-react'

type BreakdownType = 'expense' | 'income'

interface CategoryBreakdownChartProps {
  type: BreakdownType
  month: number
  year: number
}

// Config per type for labels and messaging
const TYPE_CONFIG = {
  expense: {
    errorMessage: "Couldn't load your expenses",
    emptyIcon: PieChartIcon,
    emptyNoun: 'expenses',
    emptyDescription: 'Your spending by category will show up here.',
    emptyAction: { label: 'Go to Expenses', href: '/expenses' },
  },
  income: {
    errorMessage: "Couldn't load your income",
    emptyIcon: HandCoins,
    emptyNoun: 'income',
    emptyDescription: 'Your income by category will show up here.',
    emptyAction: { label: 'Go to Income', href: '/income' },
  },
} as const

const INITIAL_DISPLAY_COUNT = 10

const CategoryBreakdownChart = ({ type, month, year }: CategoryBreakdownChartProps) => {
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    setShowAll(false)
  }, [type, month, year])

  const expenseResult = useExpenseBreakdown(month, year)
  const incomeResult = useIncomeBreakdown(month, year)

  const config = TYPE_CONFIG[type]

  // Select the appropriate data based on type
  const activeResult = type === 'expense' ? expenseResult : incomeResult
  const { isLoading, error, refetch } = activeResult

  // Normalize the breakdown data shape
  const breakdown = activeResult.breakdown
    ? {
        data: activeResult.breakdown.data,
        total: type === 'expense'
          ? (activeResult.breakdown as { totalSpent: number }).totalSpent
          : (activeResult.breakdown as { totalEarned: number }).totalEarned,
        earliestMonth: activeResult.breakdown.earliestMonth,
        earliestYear: activeResult.breakdown.earliestYear,
      }
    : null

  const formatCurrency = (value: number) => {
    return `₱${value.toLocaleString('en-PH', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    })}`
  }

  // Set-aware color assignment: build the map once from the full ordered
  // list so colors stay stable within this render and are guaranteed
  // distinct for up to 20 categories.
  const colorMap = getCategoryColorMap(breakdown?.data.map((d) => d.name) ?? [])

  // Prepare chart data with the assigned colors
  const chartData = breakdown?.data.map((item) => ({
    name: item.name,
    value: item.amount,
    percentage: item.percentage,
    fill: colorMap.get(item.name)!,
  })) || []

  // Chart config with stable, on-brand category colors
  const chartConfig = breakdown?.data.reduce((acc, item) => {
    acc[item.name] = {
      label: item.name,
      color: colorMap.get(item.name)!,
    }
    return acc
  }, {} as ChartConfig) || {} satisfies ChartConfig

  if (isLoading) {
    return (
      <div className='flex flex-col gap-4'>
        {/* Chart skeleton */}
        <div className='flex items-center justify-center py-12'>
          <Skeleton className='h-[250px] w-[250px] rounded-full' />
        </div>

        {/* Legend skeleton */}
        <div className='flex flex-col gap-2'>
          <Skeleton className='h-4 w-full' />
          <Skeleton className='h-4 w-full' />
          <Skeleton className='h-4 w-full' />
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className='flex flex-col gap-4'>
        <div className='flex flex-col items-center justify-center py-12 text-center'>
          <AlertCircle className='h-8 w-8 text-text-error mb-2' aria-hidden='true' />
          <p className='text-foreground font-medium text-sm'>{config.errorMessage}</p>
          <p className='text-muted-foreground text-xs mt-1'>Something went wrong. Please try again.</p>
          <button
            type='button'
            onClick={() => refetch()}
            className='cursor-pointer text-sm font-medium text-primary hover:text-primary/80 transition-colors mt-3'
          >
            Try again
          </button>
        </div>
      </div>
    )
  }

  // Empty state
  if (!breakdown || breakdown.data.length === 0) {
    const monthLabel = new Date(year, month - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    return (
      <EmptyState
        icon={config.emptyIcon}
        title={`No ${config.emptyNoun} in ${monthLabel}`}
        description={config.emptyDescription}
        action={config.emptyAction}
        variant="widget"
      />
    )
  }

  return (
    <div className='flex flex-col gap-4'>
      {/* Chart */}
      <div>
        <ChartContainer config={chartConfig} className="h-[250px] md:h-[300px] w-full">
          <PieChart>
            <ChartTooltip
              content={
                <ChartTooltipContent
                  hideLabel
                  formatter={(value, name, item) => (
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <div
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: item.payload.fill }}
                        />
                        <span className="font-medium">{name}</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="text-numeric">{formatCurrency(value as number)}</span>
                        <span>({item.payload.percentage.toFixed(1)}%)</span>
                      </div>
                    </div>
                  )}
                />
              }
            />
            <Pie
              data={chartData}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={60}
              outerRadius={90}
              paddingAngle={2}
              label={({
                cx,
                cy,
              }) => {
                return (
                  <text
                    x={cx}
                    y={cy}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="fill-foreground text-xl font-bold"
                  >
                    {formatCurrency(breakdown.total)}
                  </text>
                );
              }}
              labelLine={false}
            >
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.fill} />
              ))}
            </Pie>
          </PieChart>
        </ChartContainer>
      </div>

      {/* Legend - rendered outside chart for full layout control */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-x-4 gap-y-2 min-md:place-items-center">
        {chartData.map((item, index) => (
          <div key={`legend-${index}`} className="flex items-center gap-2">
            <div
              className="h-3 w-3 rounded-sm shrink-0"
              style={{ backgroundColor: item.fill }}
            />
            <span className="text-xs text-muted-foreground">
              {item.name} ({item.percentage.toFixed(1)}%)
            </span>
          </div>
        ))}
      </div>

      {/* Divider */}
      <div className="border-t border-border" />

      {/* Breakdown list */}
      <div className="flex flex-col">
        {(showAll ? chartData : chartData.slice(0, INITIAL_DISPLAY_COUNT)).map((item, index, arr) => (
          <div
            key={`breakdown-${index}`}
            className={`flex items-center justify-between py-3 px-3 ${
              index < arr.length - 1 ? 'border-b border-border' : ''
            }`}
          >
            <div className="flex items-center gap-3">
              <span
                className="text-xs font-semibold px-2 py-0.5 rounded min-w-[40px] text-center"
                style={{ backgroundColor: item.fill, color: getReadableTextColor(item.fill) }}
              >
                {Math.round(item.percentage)}%
              </span>
              <span className="text-sm text-foreground">{item.name}</span>
            </div>
            <span className="text-numeric text-sm text-foreground">
              {formatCurrency(item.value)}
            </span>
          </div>
        ))}
      </div>
      {chartData.length > INITIAL_DISPLAY_COUNT && (
        <button
          type="button"
          onClick={() => setShowAll((prev) => !prev)}
          className="w-full py-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          {showAll
            ? "Show Less"
            : `Show More (${chartData.length - INITIAL_DISPLAY_COUNT} remaining)`}
        </button>
      )}
    </div>
  )
}

export default CategoryBreakdownChart