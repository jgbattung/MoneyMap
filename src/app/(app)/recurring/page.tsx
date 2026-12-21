"use client"

import { Icons } from '@/components/icons'
import { EmptyState } from '@/components/shared/EmptyState'
import { PageHeader } from '@/components/shared/PageHeader'
import { Money } from '@/components/pay-division/Money'
import RecurringExpenseDrawer from '@/components/recurring/RecurringExpenseDrawer'
import RecurringExpenseList from '@/components/recurring/RecurringExpenseList'
import RecurringExpenseSheet from '@/components/recurring/RecurringExpenseSheet'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRecurringExpensesQuery, type RecurringExpense } from '@/hooks/useRecurringExpensesQuery'
import { monthlyRecurringTotal } from '@/lib/recurring'
import { Repeat } from 'lucide-react'
import React, { useState } from 'react'

const Recurring = () => {
  const { recurringExpenses, isLoading, error } = useRecurringExpensesQuery()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  // null means "new rule"
  const [editingRule, setEditingRule] = useState<RecurringExpense | null>(null)

  const openEditor = (rule: RecurringExpense | null) => {
    setEditingRule(rule)
    if (window.innerWidth >= 768) {
      setSheetOpen(true)
    } else {
      setDrawerOpen(true)
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 pt-0 pb-36 md:pb-6 flex flex-col">
      <PageHeader title="Recurring" />

      <RecurringExpenseSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        rule={editingRule}
        className="hidden md:block"
      />
      <RecurringExpenseDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        rule={editingRule}
        className="block md:hidden"
      />

      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="recurring-skeleton">
          {Array.from({ length: 2 }, (_, index) => (
            <Skeleton key={index} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      ) : error ? (
        <div className="flex-1 flex flex-col items-center justify-center py-16">
          <Icons.error className="h-24 w-24 mb-10" strokeWidth={1.25} />
          <div className="flex flex-col px-4 items-center justify-center gap-3 text-center">
            <p className="text-2xl min-md:text-4xl font-semibold">Failed to load recurring expenses</p>
            <p className="text-muted-foreground">{error}</p>
          </div>
          <Button onClick={() => window.location.reload()} className="mt-10">
            Try again
          </Button>
        </div>
      ) : recurringExpenses.length === 0 ? (
        <EmptyState
          icon={Repeat}
          title="Add your first recurring expense"
          description="Rent, subscriptions and bills that repeat on a schedule."
          action={{ label: "New recurring expense", onClick: () => openEditor(null) }}
          variant="page"
        />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-end justify-between gap-4">
            <div className="flex flex-col">
              <span className="text-sm text-muted-foreground">Monthly recurring total</span>
              <Money amount={monthlyRecurringTotal(recurringExpenses)} className="text-2xl font-semibold" />
              <span className="text-xs text-muted-foreground">Active rules only</span>
            </div>
            <Button onClick={() => openEditor(null)}>New recurring expense</Button>
          </div>
          <RecurringExpenseList rules={recurringExpenses} onSelect={openEditor} />
        </div>
      )}
    </div>
  )
}

export default Recurring
