"use client"

import React from "react"
import { Badge } from "@/components/ui/badge"
import { Money } from "@/components/pay-division/Money"
import { describeSchedule } from "@/lib/recurring"
import type { RecurringExpense } from "@/hooks/useRecurringExpensesQuery"

// Stored dates are UTC midnight of a PH calendar day, so format them in UTC.
function formatStoredDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

interface RecurringExpenseListProps {
  rules: RecurringExpense[]
  onSelect: (rule: RecurringExpense) => void
}

const RecurringExpenseList = ({ rules, onSelect }: RecurringExpenseListProps) => {
  return (
    <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {rules.map((rule) => (
        <li key={rule.id}>
          <button
            type="button"
            onClick={() => onSelect(rule)}
            className="money-map-card-interactive w-full text-left flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-lg font-semibold">{rule.name}</span>
              <Money amount={rule.amount} className="text-lg" />
            </div>
            <p className="text-sm text-muted-foreground">
              {rule.account.name} - {describeSchedule(rule)}
            </p>
            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              {rule.isPaused ? (
                <Badge variant="outline">Paused</Badge>
              ) : (
                <span>Next: {formatStoredDay(rule.nextChargeDate)}</span>
              )}
              <span>
                {rule.lastPostedDate
                  ? `Last charged: ${formatStoredDay(rule.lastPostedDate)}`
                  : "Not charged yet"}
              </span>
            </div>
          </button>
        </li>
      ))}
    </ul>
  )
}

export default RecurringExpenseList
