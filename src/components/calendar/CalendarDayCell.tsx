"use client"

import * as React from "react"
import { ArrowLeftRight } from "lucide-react"
import { CalendarDayBucket } from "@/types/calendar"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { dayNet, formatFullNet, formatShortNet, netTint } from "@/lib/calendar-day"

/**
 * Extends the full set of native button props so react-day-picker's own
 * `DayButton` props (`tabIndex`, `aria-label`, `onKeyDown`, `onFocus`,
 * `onBlur`, `disabled`, `ref`, ...) can be forwarded straight through. Those
 * props are what make the grid keyboard-navigable and screen-reader legible;
 * dropping them silently reduces the cell to a mouse-only control.
 */
export interface CalendarDayCellProps
  extends Omit<React.ComponentProps<"button">, "children"> {
  /** The calendar day this cell represents. */
  day: Date
  /** This day's activity bucket, or undefined for a day with no activity. */
  bucket?: CalendarDayBucket
  /** Largest absolute net across the loaded days, the top of the tint scale. */
  maxAbsNet: number
  isToday?: boolean
  isSelected?: boolean
  isOutside?: boolean
  /**
   * Whether this cell is a real control. Defaults to `true` (the calendar
   * grid). Pass `false` for read-only surfaces like the dashboard strip,
   * which have no click handler to give a cell - rendering a `<button>`
   * there ships a false affordance (hover highlight, focus ring, tab stop)
   * for a control that does nothing. When `false`, renders a plain `<div>`
   * with no button semantics and no hover/focus styling.
   */
  interactive?: boolean
  /**
   * Whether this month's activity is still being fetched. The day number is
   * known without the data, so it keeps rendering; only the figures that
   * depend on the response are replaced with placeholders. This lets the
   * calendar stay mounted while loading - see CalendarView - so the month
   * caption and prev/next nav never disappear and the grid never reflows.
   */
  isLoading?: boolean
}

/**
 * Local calendar-day key ("YYYY-MM-DD") for the `data-day` attribute.
 * Deliberately NOT `toISOString()` - `day` is a local-midnight Date built by
 * react-day-picker, and `.toISOString()` converts to UTC first, which rolls
 * the date back a day for any positive-UTC-offset viewer (e.g. the app's
 * assumed UTC+8). Must stay local to match CalendarView's own bucket-key
 * matching (see CalendarView.tsx's `toLocalDayKey`).
 */
function toLocalDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

/**
 * The custom react-day-picker DayButton for the Activity Calendar. A money
 * day is tinted by its net and shows that net, short in a narrow cell and in
 * full in a wide one; a transfer day carries an icon in the top-right corner.
 */
export function CalendarDayCell({
  day,
  bucket,
  maxAbsNet,
  isToday,
  isSelected,
  isOutside,
  interactive = true,
  isLoading = false,
  className,
  style,
  ...buttonProps
}: CalendarDayCellProps) {
  const hasActivity =
    !isLoading &&
    !!bucket &&
    bucket.expenseCount + bucket.incomeCount + bucket.transferCount > 0
  const hasTransfer = !isLoading && !!bucket && bucket.transferCount > 0
  const isMoneyDay = !isLoading && !!bucket && bucket.incomeCount + bucket.expenseCount > 0
  const net = bucket ? dayNet(bucket) : 0
  const tint = isMoneyDay ? netTint(net, maxAbsNet) : null
  const amountColor = !tint
    ? "text-muted-foreground"
    : tint.tone === "success"
      ? "text-text-success"
      : "text-text-error"

  const sharedClassName = cn(
    // `min-h-(--cell-size)` must live on the cell itself, not only on the
    // grid slot around it. `h-full` is `height: 100%`, which resolves against
    // the PARENT's height - and the parent only carries a min-height, so the
    // cell would fall back to content height and a day with no activity would
    // render shorter than an active one. Owning the min-height here makes
    // every cell uniform in both the month grid and the dashboard strip, and
    // keeps it driven by the `--cell-size` custom property (which each surface
    // sets for its own breakpoints) rather than a hardcoded pixel value.
    //
    // The root is the query container, so it carries no padding: the inner
    // span does.
    "@container/day-cell relative flex h-full min-h-(--cell-size) w-full flex-col rounded-lg border text-left transition-colors",
    // Border and outline only, so hover and focus never repaint the tint and
    // focus does not replace the selected day's ring.
    interactive &&
      "hover:border-foreground/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
    hasActivity ? "border-border/40" : "border-transparent",
    // Mixed into transparent, so it lies over whatever surface the cell is on.
    tint?.tone === "success" &&
      "bg-[color-mix(in_oklab,var(--text-success)_var(--day-tint),transparent)]",
    tint?.tone === "error" &&
      "bg-[color-mix(in_oklab,var(--text-error)_var(--day-tint),transparent)]",
    isSelected && "ring-2 ring-primary/60",
    isOutside && "opacity-40",
    className
  )

  const sharedStyle = tint
    ? ({ ...style, "--day-tint": `${tint.percent}%` } as React.CSSProperties)
    : style

  const content = (
    // Vertical padding stays at 3px below `md` even in a wide cell: the stack
    // has to fit the 44px cell, or active weeks grow past empty ones. 82px is
    // the content box of an 84px cell.
    <span className="flex w-full flex-1 flex-col items-start gap-0.5 p-[3px] @min-[82px]/day-cell:px-1.5 md:@min-[82px]/day-cell:py-1.5">
      <span className="flex w-full items-start justify-between">
        <span
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-medium leading-none",
            isToday
              ? "bg-primary text-primary-foreground"
              : hasActivity
                ? "text-foreground"
                : "text-muted-foreground/50"
          )}
        >
          {day.getDate()}
        </span>
        {hasTransfer && (
          <ArrowLeftRight
            role="img"
            aria-label="Transfer"
            className="size-2.5 shrink-0 text-muted-foreground @min-[82px]/day-cell:size-3"
          />
        )}
      </span>

      {isLoading && !isOutside && (
        <Skeleton
          data-testid="cell-net-skeleton"
          className="h-2.5 w-6 rounded @min-[82px]/day-cell:h-3 @min-[82px]/day-cell:w-12"
        />
      )}

      {isMoneyDay && (
        <>
          <span
            data-testid="day-amount-short"
            className={cn(
              "text-numeric text-xxs leading-none whitespace-nowrap @min-[82px]/day-cell:hidden",
              amountColor
            )}
          >
            {formatShortNet(net)}
          </span>
          <span
            data-testid="day-amount-full"
            className={cn(
              "text-numeric hidden text-xs leading-none whitespace-nowrap @min-[82px]/day-cell:block",
              amountColor
            )}
          >
            {formatFullNet(net)}
          </span>
        </>
      )}
    </span>
  )

  if (!interactive) {
    return (
      <div
        data-slot="calendar-day-cell"
        data-day={toLocalDateKey(day)}
        data-selected={isSelected || undefined}
        data-today={isToday || undefined}
        data-has-activity={hasActivity || undefined}
        data-tint={tint?.tone}
        className={sharedClassName}
        style={sharedStyle}
      >
        {content}
      </div>
    )
  }

  return (
    <button
      {...buttonProps}
      type="button"
      data-slot="calendar-day-cell"
      data-day={toLocalDateKey(day)}
      data-selected={isSelected || undefined}
      data-today={isToday || undefined}
      data-has-activity={hasActivity || undefined}
      data-tint={tint?.tone}
      className={sharedClassName}
      style={sharedStyle}
    >
      {content}
    </button>
  )
}
