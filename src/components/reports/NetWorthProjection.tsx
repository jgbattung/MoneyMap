"use client"

import React, { useMemo } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ArrowDown, ArrowRight, ArrowUp } from 'lucide-react'
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart'
import { useReducedMotion } from 'framer-motion'
import { CHART_DRAW_MS } from '@/lib/motion'
import type { HistoryPoint, Pace } from '@/lib/net-worth-periods'

interface NetWorthProjectionProps {
  actual: HistoryPoint[]
  projected: HistoryPoint[]
  pace: Pace | null
  target: number | null
}

interface Row {
  month: string
  actual?: number
  projected?: number
}

const chartConfig = {
  actual: { label: 'Actual', color: 'var(--chart-1)' },
  projected: { label: 'Projected', color: 'var(--muted-foreground)' },
} satisfies ChartConfig

const compactCurrency = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  notation: 'compact',
  maximumFractionDigits: 2,
})

const formatPeso = (value: number) =>
  `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`

const shortYear = (month: string) => {
  const [m, y] = month.split(' ')
  return `${m} '${y.slice(2)}`
}

const formatRange = (from: string, to: string) => {
  const [fromMonth, fromYear] = from.split(' ')
  const [toMonth, toYear] = to.split(' ')
  return fromYear === toYear ? `${fromMonth}-${toMonth}` : `${shortYear(from)}-${shortYear(to)}`
}

const LegendItem = ({ label, dash, color }: { label: string; dash?: string; color: string }) => (
  <span className='flex items-center gap-1.5'>
    <svg width='16' height='4' aria-hidden='true'>
      <line x1='0' y1='2' x2='16' y2='2' stroke={color} strokeWidth='2' strokeDasharray={dash} />
    </svg>
    <span>{label}</span>
  </span>
)

const NetWorthProjection = ({ actual, projected, pace, target }: NetWorthProjectionProps) => {
  const prefersReducedMotion = !!useReducedMotion()

  const data = useMemo<Row[]>(() => {
    const rows: Row[] = actual.map((p) => ({ month: p.month, actual: p.netWorth }))
    if (projected.length > 0 && rows.length > 0) {
      // The joining row carries both keys so the dashed line starts on the solid one.
      rows[rows.length - 1].projected = rows[rows.length - 1].actual
      projected.forEach((p) => rows.push({ month: p.month, projected: p.netWorth }))
    }
    return rows
  }, [actual, projected])

  const spansMultipleYears = new Set(data.map((d) => d.month.split(' ')[1])).size > 1
  const formatXTick = (value: string) => {
    const [month, year] = value.split(' ')
    return spansMultipleYears ? `${month} '${year.slice(2)}` : month
  }

  const lastProjected = projected.length > 0 ? projected[projected.length - 1] : null

  let paceTone = 'text-secondary-400'
  let PaceIcon = ArrowRight
  let paceSign = ''
  if (pace && pace.amount > 0) {
    paceTone = 'text-text-success'
    PaceIcon = ArrowUp
    paceSign = '+'
  } else if (pace && pace.amount < 0) {
    paceTone = 'text-text-error'
    PaceIcon = ArrowDown
    paceSign = '-'
  }

  return (
    <div className='flex flex-col gap-2'>
      <div className='flex items-center justify-between gap-2 flex-wrap'>
        <p className='text-xs md:text-sm font-medium text-muted-foreground'>At your current pace</p>
        <div className='flex items-center gap-3 text-xs text-muted-foreground'>
          <LegendItem label='Actual' color='var(--chart-1)' />
          <LegendItem label='Projected' color='var(--muted-foreground)' dash='4 3' />
          {target != null && <LegendItem label='Target' color='var(--chart-2)' dash='1 3' />}
        </div>
      </div>

      <ChartContainer config={chartConfig} className='h-[160px] md:h-[200px] w-full'>
        <ComposedChart
          accessibilityLayer
          data={data}
          margin={{ top: 10, right: 10, left: 10, bottom: 0 }}
        >
          <CartesianGrid vertical={false} strokeDasharray='3 3' />
          <XAxis
            dataKey='month'
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickFormatter={formatXTick}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickFormatter={(v: number) => compactCurrency.format(v)}
          />
          {target != null && (
            <ReferenceLine
              y={target}
              ifOverflow='extendDomain'
              stroke='var(--chart-2)'
              strokeDasharray='2 4'
              strokeWidth={1.5}
            />
          )}
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(value) => value}
                formatter={(value, name, item) => {
                  const row = item?.payload as Row | undefined
                  // On the joining row, show only the actual value.
                  if (name === 'projected' && row?.actual !== undefined) return null
                  const label = name === 'projected' ? 'Projected' : 'Actual'
                  return (
                    <span className='flex w-full items-center justify-between gap-4'>
                      <span className='text-muted-foreground'>{label}</span>
                      <span className='text-numeric font-medium text-foreground'>
                        {formatPeso(value as number)}
                      </span>
                    </span>
                  )
                }}
              />
            }
          />
          <Area
            type='monotone'
            dataKey='actual'
            stroke='var(--color-actual)'
            fill='var(--color-actual)'
            fillOpacity={0.2}
            strokeWidth={2}
            connectNulls={false}
            isAnimationActive={!prefersReducedMotion}
            animationDuration={CHART_DRAW_MS}
            animationEasing='ease-out'
          />
          <Line
            type='monotone'
            dataKey='projected'
            stroke='var(--muted-foreground)'
            strokeDasharray='6 5'
            strokeWidth={2}
            dot={false}
            connectNulls={false}
            isAnimationActive={!prefersReducedMotion}
            animationDuration={CHART_DRAW_MS}
            animationEasing='ease-out'
          />
        </ComposedChart>
      </ChartContainer>

      {pace && lastProjected ? (
        <p className='flex flex-wrap items-center gap-x-1 text-xs md:text-sm text-muted-foreground'>
          <span className={`flex items-center gap-1 text-numeric font-medium ${paceTone}`}>
            <PaceIcon className='h-3.5 w-3.5' aria-hidden='true' />
            {paceSign}₱{Math.abs(pace.amount).toLocaleString(
              'en-PH',
              Math.abs(pace.amount) > 0 && Math.abs(pace.amount) < 1
                ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                : { maximumFractionDigits: 0 },
            )}/mo
          </span>
          <span>
            · average of the last {pace.months} months ({formatRange(pace.fromMonth, pace.toMonth)}, {pace.toMonth.split(' ')[0]} so far) ·
          </span>
          <span className='text-numeric text-foreground'>{formatPeso(lastProjected.netWorth)}</span>
          <span>by {lastProjected.month}</span>
        </p>
      ) : (
        <p className='text-xs md:text-sm text-muted-foreground'>
          Not enough history to project. Needs 3 months of history.
        </p>
      )}
    </div>
  )
}

export default NetWorthProjection
