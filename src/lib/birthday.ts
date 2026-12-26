import { differenceInCalendarDays, differenceInYears, addYears, startOfDay, parseISO } from 'date-fns'

export function nextBirthday(birthdateStr: string, today: Date = new Date()): Date {
  const birth = parseISO(birthdateStr)
  const start = startOfDay(today)
  let next = new Date(start.getFullYear(), birth.getMonth(), birth.getDate())
  if (next < start) next = addYears(next, 1)
  return next
}

export function daysUntilBirthday(birthdateStr: string, today: Date = new Date()): number {
  return differenceInCalendarDays(nextBirthday(birthdateStr, today), startOfDay(today))
}

export function isBirthdayToday(birthdateStr: string, today: Date = new Date()): boolean {
  return daysUntilBirthday(birthdateStr, today) === 0
}

export function ageTurning(birthdateStr: string, today: Date = new Date()): number {
  const birth = parseISO(birthdateStr)
  return nextBirthday(birthdateStr, today).getFullYear() - birth.getFullYear()
}

/** The child's current age in whole years. */
export function currentAge(birthdateStr: string, today: Date = new Date()): number {
  return differenceInYears(startOfDay(today), parseISO(birthdateStr))
}

/**
 * David's display cutoff (2026-12-26): children this age or younger get the
 * simple chore page — a flat list of what's available now, no accordions.
 */
export const YOUNG_CHILD_MAX_AGE = 4

/** True when the child is at or under the young-child display cutoff. */
export function isYoungChild(birthdateStr: string, today: Date = new Date()): boolean {
  return currentAge(birthdateStr, today) <= YOUNG_CHILD_MAX_AGE
}
