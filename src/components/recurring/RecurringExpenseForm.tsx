"use client"

import React, { useEffect, useRef, useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { toast } from "sonner"
import { format } from "date-fns"
import { ChevronDownIcon } from "lucide-react"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { CurrencyInput } from "@/components/ui/currency-input"
import { Textarea } from "@/components/ui/textarea"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import DeleteDialog from "@/components/shared/DeleteDialog"
import { useAccountsQuery } from "@/hooks/useAccountsQuery"
import { useCardsQuery } from "@/hooks/useCardsQuery"
import { useExpenseTypesQuery } from "@/hooks/useExpenseTypesQuery"
import { useRecurringExpensesQuery, type RecurringExpense } from "@/hooks/useRecurringExpensesQuery"
import { useShakeOnError } from "@/hooks/useShakeOnError"
import { formatDateForAPI } from "@/lib/utils"
import {
  firstChargeDate,
  nextChargeDateError,
  parseDateOnly,
  phToday,
  scheduleEquals,
  toDateOnly,
  type Frequency,
  type Schedule,
} from "@/lib/recurring"
import {
  RecurringExpenseUpdateSchema,
  normalizeSchedule,
  type RecurringExpenseUpdateInput,
} from "@/lib/validations/recurring-expense"

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]
// Longest each month can be (Feb allows 29: Feb 29 falls back to Feb 28 in non-leap years).
const MAX_DAY_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

// The Calendar works in local days; the form holds a 'YYYY-MM-DD' string. These two helpers
// are the only local-date code in this form and are used only at the Calendar boundary.
function toCalendarDay(value: string): Date {
  const [y, m, d] = value.split("-").map(Number)
  return new Date(y, m - 1, d)
}

function fromCalendarDay(date: Date): string {
  return formatDateForAPI(date)
}

function isComplete(schedule: Schedule): boolean {
  switch (schedule.frequency) {
    case "WEEKLY":
      return schedule.dayOfWeek != null
    case "MONTHLY":
      return schedule.dayOfMonth != null
    case "YEARLY":
      return schedule.monthOfYear != null && schedule.dayOfMonth != null
  }
}

interface RecurringExpenseFormProps {
  /** Omit to create a new rule. */
  rule?: RecurringExpense | null
  onDone: () => void
}

const RecurringExpenseForm = ({ rule, onDone }: RecurringExpenseFormProps) => {
  const isEdit = Boolean(rule)
  const { accounts } = useAccountsQuery()
  const { cards } = useCardsQuery()
  const { budgets } = useExpenseTypesQuery()
  const {
    createRecurringExpense,
    updateRecurringExpense,
    setRecurringExpensePaused,
    deleteRecurringExpense,
    isCreating,
    isUpdating,
    isDeleting,
  } = useRecurringExpensesQuery()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const isSaving = isCreating || isUpdating
  const allAccounts = [...accounts, ...cards]

  const lastPostedDate = rule?.lastPostedDate ? parseDateOnly(rule.lastPostedDate.slice(0, 10)) : null
  const storedSchedule: Schedule | null = rule
    ? {
        frequency: rule.frequency,
        dayOfWeek: rule.dayOfWeek,
        dayOfMonth: rule.dayOfMonth,
        monthOfYear: rule.monthOfYear,
      }
    : null

  const dateFieldId = React.useId()
  const dateLabelId = `${dateFieldId}-next-charge-date-label`
  const dateTriggerId = `${dateFieldId}-next-charge-date-trigger`
  const today = phToday()
  const defaultSchedule: Schedule = {
    frequency: "MONTHLY",
    dayOfWeek: null,
    dayOfMonth: today.getUTCDate(),
    monthOfYear: null,
  }

  const form = useForm<RecurringExpenseUpdateInput>({
    resolver: zodResolver(RecurringExpenseUpdateSchema),
    mode: "onTouched",
    defaultValues: {
      name: rule?.name ?? "",
      amount: rule?.amount ?? "",
      accountId: rule?.accountId ?? "",
      expenseTypeId: rule?.expenseTypeId ?? "",
      expenseSubcategoryId: rule?.expenseSubcategoryId ?? "none",
      description: rule?.description ?? "",
      frequency: rule?.frequency ?? defaultSchedule.frequency,
      dayOfWeek: rule?.dayOfWeek ?? defaultSchedule.dayOfWeek,
      dayOfMonth: rule?.dayOfMonth ?? defaultSchedule.dayOfMonth,
      monthOfYear: rule?.monthOfYear ?? defaultSchedule.monthOfYear,
    },
  })
  const { shakeClassName } = useShakeOnError(form.formState)

  const [nextChargeDate, setNextChargeDate] = useState<string>(
    rule
      ? rule.nextChargeDate.slice(0, 10)
      : toDateOnly(firstChargeDate(defaultSchedule, today, null))
  )
  const [datePicked, setDatePicked] = useState(false)

  const frequency = form.watch("frequency")
  const dayOfWeek = form.watch("dayOfWeek")
  const dayOfMonth = form.watch("dayOfMonth")
  const monthOfYear = form.watch("monthOfYear")
  const schedule = normalizeSchedule({ frequency, dayOfWeek, dayOfMonth, monthOfYear })

  const selectedExpenseTypeId = form.watch("expenseTypeId")
  const selectedExpenseType = budgets.find((b) => b.id === selectedExpenseTypeId)
  const hasSubcategories = Boolean(selectedExpenseType?.subcategories?.length)

  // A schedule change recomputes the date. Create: the first charge on or after today.
  // Edit: mirrors PATCH - the stored date when the schedule is the stored one, else recomputed.
  const scheduleKey = `${schedule.frequency}|${schedule.dayOfWeek}|${schedule.dayOfMonth}|${schedule.monthOfYear}`
  const lastScheduleKey = useRef(scheduleKey)
  useEffect(() => {
    if (lastScheduleKey.current === scheduleKey) return
    lastScheduleKey.current = scheduleKey
    setDatePicked(false)
    if (!isComplete(schedule)) return
    if (rule && storedSchedule && scheduleEquals(schedule, storedSchedule)) {
      setNextChargeDate(rule.nextChargeDate.slice(0, 10))
    } else {
      setNextChargeDate(toDateOnly(firstChargeDate(schedule, phToday(), lastPostedDate)))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleKey])

  const onFrequencyChange = (value: Frequency) => {
    const now = phToday()
    form.setValue("frequency", value, { shouldValidate: true })
    if (value === "WEEKLY" && form.getValues("dayOfWeek") == null) {
      form.setValue("dayOfWeek", now.getUTCDay(), { shouldValidate: true })
    }
    if (value === "MONTHLY" && form.getValues("dayOfMonth") == null) {
      form.setValue("dayOfMonth", now.getUTCDate(), { shouldValidate: true })
    }
    if (value === "YEARLY") {
      if (form.getValues("monthOfYear") == null) {
        form.setValue("monthOfYear", now.getUTCMonth() + 1, { shouldValidate: true })
      }
      if (form.getValues("dayOfMonth") == null) {
        form.setValue("dayOfMonth", now.getUTCDate(), { shouldValidate: true })
      }
    }
  }

  const onMonthChange = (month: number) => {
    form.setValue("monthOfYear", month, { shouldValidate: true })
    const day = form.getValues("dayOfMonth")
    if (day != null && day > MAX_DAY_IN_MONTH[month - 1]) {
      form.setValue("dayOfMonth", MAX_DAY_IN_MONTH[month - 1], { shouldValidate: true })
    }
  }

  const onSubmit = async (values: RecurringExpenseUpdateInput) => {
    const payload = {
      ...values,
      expenseSubcategoryId: values.expenseSubcategoryId === "none" ? null : values.expenseSubcategoryId,
      description: values.description?.trim() ? values.description : null,
    }
    try {
      if (rule) {
        await updateRecurringExpense({
          id: rule.id,
          ...payload,
          ...(datePicked ? { nextChargeDate } : {}),
        })
        toast.success("Recurring expense updated", {
          description: `${values.name} has been saved.`,
          duration: 5000,
        })
      } else {
        await createRecurringExpense({ ...payload, nextChargeDate })
        toast.success("Recurring expense created", {
          description: `${values.name} has been added.`,
          duration: 5000,
        })
      }
      onDone()
    } catch (error) {
      toast.error(isEdit ? "Failed to update recurring expense" : "Failed to create recurring expense", {
        description: error instanceof Error ? error.message : "Please check your information and try again.",
        duration: 6000,
      })
    }
  }

  const onTogglePause = async () => {
    if (!rule) return
    try {
      await setRecurringExpensePaused({ id: rule.id, isPaused: !rule.isPaused })
      toast.success(rule.isPaused ? "Recurring expense resumed" : "Recurring expense paused", {
        description: rule.name,
        duration: 5000,
      })
      onDone()
    } catch (error) {
      toast.error("Failed to update recurring expense", {
        description: error instanceof Error ? error.message : "Please try again.",
        duration: 6000,
      })
    }
  }

  const onDelete = async () => {
    if (!rule) return
    try {
      await deleteRecurringExpense(rule.id)
      toast.success("Recurring expense deleted", {
        description: "Charges already posted stay as normal expenses.",
        duration: 5000,
      })
      setDeleteOpen(false)
      onDone()
    } catch (error) {
      toast.error("Failed to delete recurring expense", {
        description: error instanceof Error ? error.message : "Please try again.",
        duration: 6000,
      })
    }
  }

  const numberSelect = (
    name: "dayOfWeek" | "dayOfMonth" | "monthOfYear",
    label: string,
    options: Array<{ value: number; label: string }>,
    onChange?: (value: number) => void
  ) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <Select
            value={field.value != null ? String(field.value) : ""}
            onValueChange={(v) => (onChange ? onChange(Number(v)) : field.onChange(Number(v)))}
            disabled={isSaving}
          >
            <FormControl>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={`Select ${label.toLowerCase()}`} />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={String(option.value)}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  )

  const maxDay = frequency === "YEARLY" && monthOfYear ? MAX_DAY_IN_MONTH[monthOfYear - 1] : 31
  const dayOptions = Array.from({ length: maxDay }, (_, i) => ({ value: i + 1, label: String(i + 1) }))
  const showClampHint = frequency === "MONTHLY" && dayOfMonth != null && dayOfMonth > 28

  return (
    <>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4 p-4" noValidate>
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Name</FormLabel>
                <FormControl>
                  <Input placeholder="e.g., Netflix" {...field} disabled={isSaving} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="amount"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Amount</FormLabel>
                <FormControl>
                  <CurrencyInput
                    placeholder="0"
                    value={field.value}
                    onValueChange={field.onChange}
                    onBlur={field.onBlur}
                    name={field.name}
                    ref={field.ref}
                    disabled={isSaving}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="accountId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Account</FormLabel>
                <Select onValueChange={field.onChange} defaultValue={field.value} disabled={isSaving}>
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select account" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {allAccounts.map((account) => (
                      <SelectItem key={account.id} value={account.id}>
                        {account.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="expenseTypeId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Expense type</FormLabel>
                <Select
                  onValueChange={(value) => {
                    field.onChange(value)
                    form.setValue("expenseSubcategoryId", "none")
                  }}
                  defaultValue={field.value}
                  disabled={isSaving}
                >
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select expense type" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {budgets.map((expense) => (
                      <SelectItem key={expense.id} value={expense.id}>
                        {expense.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />

          {hasSubcategories && (
            <FormField
              control={form.control}
              name="expenseSubcategoryId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Subcategory (Optional)</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value || "none"} disabled={isSaving}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Select subcategory (optional)" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {selectedExpenseType?.subcategories?.map((subcategory) => (
                        <SelectItem key={subcategory.id} value={subcategory.id}>
                          {subcategory.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Notes</FormLabel>
                <FormControl>
                  <Textarea {...field} value={field.value ?? ""} disabled={isSaving} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="frequency"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Repeats</FormLabel>
                <Select
                  value={field.value}
                  onValueChange={(value) => onFrequencyChange(value as Frequency)}
                  disabled={isSaving}
                >
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="WEEKLY">Weekly</SelectItem>
                    <SelectItem value="MONTHLY">Monthly</SelectItem>
                    <SelectItem value="YEARLY">Yearly</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />

          {frequency === "WEEKLY" &&
            numberSelect(
              "dayOfWeek",
              "Day of week",
              WEEKDAYS.map((label, value) => ({ value, label }))
            )}

          {frequency === "MONTHLY" && (
            <div className="flex flex-col gap-1">
              {numberSelect("dayOfMonth", "Day of month", dayOptions)}
              {showClampHint && (
                <p className="text-sm text-muted-foreground">Shorter months use their last day</p>
              )}
            </div>
          )}

          {frequency === "YEARLY" && (
            <div className="grid grid-cols-2 gap-4">
              {numberSelect(
                "monthOfYear",
                "Month",
                MONTHS.map((label, i) => ({ value: i + 1, label })),
                onMonthChange
              )}
              {numberSelect("dayOfMonth", "Day", dayOptions)}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label id={dateLabelId} htmlFor={dateTriggerId}>Next charge date</Label>
            {rule?.isPaused && (
              <p className="text-sm text-muted-foreground">
                This rule is paused. Resume it to charge again.
              </p>
            )}
            <Popover open={calendarOpen} onOpenChange={setCalendarOpen} modal>
              <PopoverTrigger asChild>
                <Button
                  id={dateTriggerId}
                  aria-labelledby={`${dateLabelId} ${dateTriggerId}`}
                  type="button"
                  variant="outline"
                  className="w-full justify-between font-normal hover:text-white"
                  disabled={isSaving}
                >
                  {format(toCalendarDay(nextChargeDate), "MMMM d, yyyy")}
                  <ChevronDownIcon className="h-4 w-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto overflow-hidden p-0" align="start">
                <Calendar
                  mode="single"
                  selected={toCalendarDay(nextChargeDate)}
                  defaultMonth={toCalendarDay(nextChargeDate)}
                  captionLayout="dropdown"
                  startMonth={toCalendarDay(toDateOnly(today))}
                  endMonth={new Date(today.getUTCFullYear() + 10, 11)}
                  onDayClick={(date) => {
                    setNextChargeDate(fromCalendarDay(date))
                    setDatePicked(true)
                    setCalendarOpen(false)
                  }}
                  disabled={(date) =>
                    nextChargeDateError(
                      schedule,
                      parseDateOnly(fromCalendarDay(date)),
                      phToday(),
                      lastPostedDate
                    ) !== null
                  }
                />
              </PopoverContent>
            </Popover>
          </div>

          <div className="flex flex-col gap-2 pt-2">
            <Button type="submit" disabled={isSaving} className={shakeClassName}>
              {isSaving ? "Saving" : isEdit ? "Save changes" : "Create recurring expense"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="hover:text-white"
              onClick={onDone}
              disabled={isSaving}
            >
              Cancel
            </Button>
            {rule && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="hover:text-white"
                  onClick={onTogglePause}
                  disabled={isSaving}
                >
                  {rule.isPaused ? "Resume" : "Pause"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="border-error-700 text-error-700 hover:bg-error-700 hover:text-white"
                  onClick={() => setDeleteOpen(true)}
                  disabled={isSaving}
                >
                  Delete recurring expense
                </Button>
              </>
            )}
          </div>
        </form>
      </Form>

      {rule && (
        <DeleteDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          onConfirm={onDelete}
          itemName={rule.name}
          isDeleting={isDeleting}
          description={
            <>
              Delete <span className="font-semibold">{rule.name}</span>? Charges already posted stay as
              normal expenses.
            </>
          }
        />
      )}
    </>
  )
}

export default RecurringExpenseForm
