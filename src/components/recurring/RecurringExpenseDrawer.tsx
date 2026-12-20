"use client"

import React from "react"
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import type { RecurringExpense } from "@/hooks/useRecurringExpensesQuery"
import RecurringExpenseForm from "./RecurringExpenseForm"

interface RecurringExpenseDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Omit to create a new rule. */
  rule?: RecurringExpense | null
  className?: string
}

const RecurringExpenseDrawer = ({ open, onOpenChange, rule, className }: RecurringExpenseDrawerProps) => {
  return (
    <Drawer repositionInputs={false} open={open} onOpenChange={onOpenChange}>
      <DrawerContent className={`h-[85dvh] ${className ?? ""}`}>
        <DrawerHeader className="flex-shrink-0">
          <DrawerTitle className="text-xl">{rule ? "Edit recurring expense" : "New recurring expense"}</DrawerTitle>
          <DrawerDescription>
            An expense that repeats on a schedule.
          </DrawerDescription>
        </DrawerHeader>
        <div className="flex-1 min-h-0 overflow-y-auto">
          <RecurringExpenseForm key={rule?.id ?? "new"} rule={rule} onDone={() => onOpenChange(false)} />
        </div>
      </DrawerContent>
    </Drawer>
  )
}

export default RecurringExpenseDrawer
