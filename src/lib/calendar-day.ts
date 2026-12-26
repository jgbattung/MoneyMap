import type { CalendarDayBucket } from "@/types/calendar"

export type NetTone = "success" | "error"

/** Income minus expense, rounded to centavos so float noise cannot move a half. */
export function dayNet(bucket: Pick<CalendarDayBucket, "income" | "expense">): number {
  return Math.round((bucket.income - bucket.expense) * 100) / 100
}

/** Largest absolute net across the loaded days; 0 when there are none. */
export function largestAbsNet(days: CalendarDayBucket[]): number {
  return days.reduce((largest, day) => Math.max(largest, Math.abs(dayNet(day))), 0)
}

/** null when the net rounds to 0 whole pesos. */
export function netTint(net: number, maxAbsNet: number): { tone: NetTone; percent: number } | null {
  if (Math.round(Math.abs(net)) === 0) return null
  return {
    tone: net > 0 ? "success" : "error",
    percent: 6 + 22 * Math.sqrt(Math.abs(net) / maxAbsNet),
  }
}

/**
 * Shortens a whole, unsigned peso amount. Each step rounds with integer
 * division, never `toFixed`, which turns 1,950 into "1.9k".
 */
function shortStep(whole: number): string {
  if (whole < 1_000) return String(whole)
  if (whole < 9_950) return `${Math.round(whole / 100) / 10}k`
  if (whole < 999_500) return `${Math.round(whole / 1_000)}k`
  if (whole < 9_950_000) return `${Math.round(whole / 100_000) / 10}M`
  if (whole < 999_500_000) return `${Math.round(whole / 1_000_000)}M`
  if (whole < 9_950_000_000) return `${Math.round(whole / 100_000_000) / 10}B`
  if (whole < 999_500_000_000) return `${Math.round(whole / 1_000_000_000)}B`
  if (whole < 9_950_000_000_000) return `${Math.round(whole / 100_000_000_000) / 10}T`
  return `${Math.round(whole / 1_000_000_000_000)}T`
}

function signOf(net: number, whole: number): string {
  if (whole === 0) return ""
  return net > 0 ? "+" : "-"
}

/** "-5.3k", "+12M", "0" */
export function formatShortNet(net: number): string {
  const whole = Math.round(Math.abs(net))
  return `${signOf(net, whole)}${shortStep(whole)}`
}

/** "-₱5,335", "-₱1.2M" from a rounded 999,500, "₱0" */
export function formatFullNet(net: number): string {
  const whole = Math.round(Math.abs(net))
  const amount = whole < 999_500 ? whole.toLocaleString("en-PH") : shortStep(whole)
  return `${signOf(net, whole)}₱${amount}`
}
