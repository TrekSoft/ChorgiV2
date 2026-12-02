import { parse, format, setHours, setMinutes, setSeconds, setMilliseconds, startOfDay, endOfDay } from 'date-fns'
import { effectiveTimeWindow } from './recurrence'
import type { AssignedEntry, TimePeriod } from '../types/firebase'

/** One accordion's worth of assigned chores: every entry sharing a time range. */
export interface TimeRangeGroup {
  /** Stable key for the range: '<start>|<end>', or 'anytime' when unbounded. */
  key: string
  /** 'HH:mm' bounds of the range; null when that side is unbounded. */
  start: string | null
  end: string | null
  /** Header label, e.g. '7:00 AM – 12:00 PM', 'From 7:00 AM', 'By 9:00 PM', 'Anytime'. */
  label: string
  /** True when the current time falls inside the range (Anytime always is). */
  active: boolean
  /** True once the range's start time has arrived; future ranges are read-only. */
  started: boolean
  entries: AssignedEntry[]
  doneCount: number
  totalCount: number
}

function formatTime(hhmm: string): string {
  return format(parse(hhmm, 'HH:mm', new Date()), 'h:mm a')
}

/** Header label for a time range; mirrors ScheduleItem's wording. */
export function timeRangeLabel(start: string | null, end: string | null): string {
  if (start && end) return `${formatTime(start)} – ${formatTime(end)}`
  if (start) return `From ${formatTime(start)}`
  if (end) return `By ${formatTime(end)}`
  return 'Anytime'
}

function atTime(day: Date, hhmm: string, endOfMinute: boolean): Date {
  const [hours, minutes] = hhmm.split(':').map(Number)
  const base = setMilliseconds(setSeconds(setMinutes(setHours(day, hours), minutes), endOfMinute ? 59 : 0), endOfMinute ? 999 : 0)
  return base
}

/**
 * Group a child's assigned chores for the day by their unique effective time
 * range (linked time period wins over the stored window snapshot). Groups are
 * ordered by start time, with the unbounded "Anytime" group last; entries keep
 * the order they were passed in.
 */
export function groupAssignedByTimeRange(entries: AssignedEntry[], periods: TimePeriod[], now: Date): TimeRangeGroup[] {
  const byKey = new Map<string, TimeRangeGroup>()
  for (const entry of entries) {
    const window = effectiveTimeWindow(entry.chore, periods)
    const start = window?.start || null
    const end = window?.end || null
    const key = start || end ? `${start ?? ''}|${end ?? ''}` : 'anytime'
    let group = byKey.get(key)
    if (!group) {
      const starts = start ? atTime(now, start, false) : startOfDay(now)
      const ends = end ? atTime(now, end, true) : endOfDay(now)
      group = {
        key,
        start,
        end,
        label: timeRangeLabel(start, end),
        active: now >= starts && now <= ends,
        started: now >= starts,
        entries: [],
        doneCount: 0,
        totalCount: 0,
      }
      byKey.set(key, group)
    }
    group.entries.push(entry)
    group.totalCount += 1
    if (entry.completed) group.doneCount += 1
  }
  return [...byKey.values()].sort((a, b) => {
    if (a.key === 'anytime') return 1
    if (b.key === 'anytime') return -1
    const startCmp = (a.start ?? '00:00').localeCompare(b.start ?? '00:00')
    if (startCmp !== 0) return startCmp
    return (a.end ?? '23:59').localeCompare(b.end ?? '23:59')
  })
}
