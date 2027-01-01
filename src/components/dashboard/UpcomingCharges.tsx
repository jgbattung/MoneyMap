"use client"

import { AlertCircle } from 'lucide-react'
import React from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Money } from '@/components/pay-division/Money'
import { useRecurringExpensesQuery } from '@/hooks/useRecurringExpensesQuery'
import {
  addDays,
  formatStoredDay,
  monthlyRecurringTotal,
  occurrencesBetween,
  phToday,
  toDateOnly,
} from '@/lib/recurring'

const Heading = () => (
  <h2 className='text-lg font-semibold text-foreground tracking-tight'>Upcoming charges</h2>
)

const SeeAll = () => (
  <div className="pt-3 border-t border-border">
    <Button asChild variant="outline" className="w-full hover:text-white">
      <Link href="/recurring">See All Recurring</Link>
    </Button>
  </div>
)

const UpcomingCharges = () => {
  const { recurringExpenses, isLoading, error } = useRecurringExpensesQuery()

  if (isLoading) {
    return (
      <div className='flex flex-col gap-4'>
        <Heading />
        <div className='flex flex-col gap-3' data-testid="upcoming-charges-skeleton">
          {[...Array(3)].map((_, index) => (
            <div key={index} className="flex items-center justify-between">
              <div className="flex flex-col gap-1">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-24" />
              </div>
              <div className="flex flex-col items-end gap-1">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className='flex flex-col gap-3'>
        <Heading />
        <div className='flex flex-col items-center justify-center py-8 text-center'>
          <AlertCircle className='h-8 w-8 text-text-error mb-2' aria-hidden='true' />
          <p className='text-foreground font-semibold'>Failed to load upcoming charges</p>
          <p className='text-muted-foreground text-sm mt-2'>{error}</p>
        </div>
      </div>
    )
  }

  const windowEnd = addDays(phToday(), 6)
  const charges = recurringExpenses
    .filter((rule) => !rule.isPaused)
    .flatMap((rule) =>
      occurrencesBetween(rule, new Date(rule.nextChargeDate), windowEnd).map((date) => ({ rule, date })),
    )
    .sort((a, b) => a.date.getTime() - b.date.getTime())

  if (charges.length === 0) {
    return (
      <div className='flex flex-col gap-4'>
        <Heading />
        <div className='flex flex-col gap-1'>
          <p className="text-sm text-muted-foreground">No charges in the next 7 days</p>
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-foreground">Monthly recurring total</span>
            <Money amount={monthlyRecurringTotal(recurringExpenses)} className="text-sm font-semibold text-foreground" />
          </div>
        </div>
        <SeeAll />
      </div>
    )
  }

  return (
    <div className='flex flex-col gap-4'>
      <Heading />
      <ul className='grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-3'>
        {charges.map(({ rule, date }) => (
          <li key={`${rule.id}-${toDateOnly(date)}`} className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-semibold text-foreground">{rule.name}</span>
              <span className="truncate text-xs text-muted-foreground">{rule.account.name}</span>
            </div>
            <div className="flex shrink-0 flex-col items-end">
              <Money amount={rule.amount} className="text-sm font-semibold text-foreground" />
              <span className="text-xs text-muted-foreground">{formatStoredDay(date)}</span>
            </div>
          </li>
        ))}
      </ul>
      <SeeAll />
    </div>
  )
}

export default UpcomingCharges
