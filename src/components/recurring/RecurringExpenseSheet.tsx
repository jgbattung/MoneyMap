"use client"

import React from "react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import type { RecurringExpense } from "@/hooks/useRecurringExpensesQuery"
import RecurringExpenseForm from "./RecurringExpenseForm"

interface RecurringExpenseSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Omit to create a new rule. */
  rule?: RecurringExpense | null
  className?: string
}

const RecurringExpenseSheet = ({ open, onOpenChange, rule, className }: RecurringExpenseSheetProps) => {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className={`${className ?? ""} w-[600px] sm:max-w-[600px] py-3 px-2 overflow-y-auto`}>
        <SheetHeader>
          <SheetTitle className="text-2xl">{rule ? "Edit recurring expense" : "New recurring expense"}</SheetTitle>
          <SheetDescription>
            An expense that repeats on a schedule.
          </SheetDescription>
        </SheetHeader>
        <RecurringExpenseForm key={rule?.id ?? "new"} rule={rule} onDone={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  )
}

export default RecurringExpenseSheet
