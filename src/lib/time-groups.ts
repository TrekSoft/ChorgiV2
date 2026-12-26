import { parse, format, setHours, setMinutes, setSeconds, setMilliseconds, startOfDay, endOfDay } from 'date-fns'
import { effectiveTimeWindow } from './recurrence'
import type { ChoreCategory, ChoreGroupType } from './constants'
import type { AssignedEntry, Chore, ScheduleEntry, TimePeriod } from '../types/firebase'

/** Sort rank for the hygiene-first rule: hygiene chores rank above regular. */
function categoryRank(category: ChoreCategory | undefined): number {
  return category === 'hygiene' ? 0 : 1
}

/**
 * David's app-wide ordering rule for chore lists: hygiene chores always
 * display above regular chores. The sort is stable and ranks by category
 * only, so entries within the same category keep their existing relative
 * order (a missing category counts as 'regular'). Returns a new array.
 */
export function sortHygieneFirstAssigned(entries: AssignedEntry[]): AssignedEntry[] {
  return [...entries].sort((a, b) => categoryRank(a.chore.category) - categoryRank(b.chore.category))
}

/** Schedule-entry twin of sortHygieneFirstAssigned (see its doc). */
export function sortHygieneFirstSchedule(entries: ScheduleEntry[]): ScheduleEntry[] {
  return [...entries].sort((a, b) => categoryRank(a.item.category) - categoryRank(b.item.category))
}

/** One accordion's worth of assigned chores: every entry sharing a time range. */
export interface TimeRangeGroup {
  /** Stable key for the range: '<start>|<end>', or 'anytime' when unbounded. */
  key: string
  /** 'HH:mm' bounds of the range; null when that side is unbounded. */
  start: string | null
  end: string | null
  /** Header label, e.g. '7:00 AM – 12:00 PM', 'From 7:00 AM', 'By 9:00 PM', 'Anytime'. */
  label: string
  /**
   * The linked time period's name (e.g. 'Morning') when every entry in the
   * group comes from that same period; null when the group mixes sources or
   * no entry is period-linked, so the header falls back to the time range.
   */
  name: string | null
  /** True when the current time falls inside the range (Anytime always is). */
  active: boolean
  /** True once the range's start time has arrived; future ranges are read-only. */
  started: boolean
  entries: AssignedEntry[]
  /**
   * The same entries split into render blocks: chores sharing a groupId
   * collapse into one group block that the views render as a nested
   * accordion; group blocks come first, then the ungrouped chores.
   */
  blocks: TimeBlock[]
  doneCount: number
  totalCount: number
}

/** One ungrouped chore in a time range. */
export interface ChoreBlock {
  type: 'chore'
  entry: AssignedEntry
}

/** All of a chore group's chores within one time range (or one flat list). */
export interface GroupBlock {
  type: 'group'
  groupId: string
  entries: AssignedEntry[]
  doneCount: number
  totalCount: number
}

export type TimeBlock = ChoreBlock | GroupBlock

/**
 * Split entries into render blocks: chores sharing a groupId collapse into
 * a single group block, and all group blocks come first (in first-appearance
 * order among themselves); ungrouped chores stand alone below them. Within
 * a group block and among the ungrouped chores alike, hygiene chores sort
 * above regular ones (see sortHygieneFirstAssigned).
 */
export function groupEntriesIntoBlocks(entries: AssignedEntry[]): TimeBlock[] {
  const groupBlocks: GroupBlock[] = []
  const choreBlocks: ChoreBlock[] = []
  const byGroup = new Map<string, GroupBlock>()
  for (const entry of entries) {
    const groupId = entry.chore.groupId || null
    if (!groupId) {
      choreBlocks.push({ type: 'chore', entry })
      continue
    }
    let block = byGroup.get(groupId)
    if (!block) {
      block = { type: 'group', groupId, entries: [], doneCount: 0, totalCount: 0 }
      byGroup.set(groupId, block)
      groupBlocks.push(block)
    }
    block.entries.push(entry)
    block.totalCount += 1
    if (entry.completed) block.doneCount += 1
  }
  for (const block of groupBlocks) block.entries = sortHygieneFirstAssigned(block.entries)
  choreBlocks.sort((a, b) => categoryRank(a.entry.chore.category) - categoryRank(b.entry.chore.category))
  return [...groupBlocks, ...choreBlocks]
}

/** One ungrouped chore in a parent-schedule time slot. */
export interface ScheduleChoreBlock {
  type: 'chore'
  entry: ScheduleEntry
}

/** All of a chore group's chores within one parent-schedule time slot. */
export interface ScheduleGroupBlock {
  type: 'group'
  groupId: string
  entries: ScheduleEntry[]
}

export type ScheduleBlock = ScheduleChoreBlock | ScheduleGroupBlock

/** One time slot's worth of parent-schedule entries for a day. */
export interface ScheduleSlotGroup {
  /** Stable key for the slot: '<start>|<end>', or 'anytime' when unbounded. */
  key: string
  /** 'HH:mm' bounds of the slot; null when that side is unbounded. */
  start: string | null
  end: string | null
  /** Header label, e.g. '7:00 AM – 12:00 PM', 'Anytime'. */
  label: string
  /**
   * The linked time period's name (e.g. 'Morning') when every entry in the
   * slot comes from that same period; null when the slot mixes sources.
   */
  name: string | null
  entries: ScheduleEntry[]
  /**
   * The same entries split into render blocks: ungrouped chores stand alone,
   * while chores sharing a groupId collapse into one group block (in
   * first-appearance order) that the view renders as a nested accordion.
   */
  blocks: ScheduleBlock[]
}

/** Split parent-schedule entries into per-slot render blocks (see ScheduleSlotGroup.blocks). */
export function groupScheduleEntriesIntoBlocks(entries: ScheduleEntry[]): ScheduleBlock[] {
  const blocks: ScheduleBlock[] = []
  const byGroup = new Map<string, ScheduleGroupBlock>()
  for (const entry of entries) {
    const groupId = entry.item.groupId || null
    if (!groupId) {
      blocks.push({ type: 'chore', entry })
      continue
    }
    let block = byGroup.get(groupId)
    if (!block) {
      block = { type: 'group', groupId, entries: [] }
      byGroup.set(groupId, block)
      blocks.push(block)
    }
    block.entries.push(entry)
  }
  return blocks
}

/**
 * Group a day's parent-schedule entries by their unique effective time slot
 * (linked time period wins over the stored window snapshot; windowless chores
 * land in an "Anytime" slot). Slots are ordered by start time with Anytime
 * last; within a slot, hygiene chores sort above regular ones (see
 * sortHygieneFirstSchedule), and the slot's blocks inherit that order.
 */
export function groupScheduleByTimeSlot(entries: ScheduleEntry[], periods: TimePeriod[]): ScheduleSlotGroup[] {
  const byKey = new Map<string, ScheduleSlotGroup>()
  const namesByKey = new Map<string, Set<string | null>>()
  for (const entry of entries) {
    const window = effectiveTimeWindow(entry.item, periods)
    const start = window?.start || null
    const end = window?.end || null
    const key = start || end ? `${start ?? ''}|${end ?? ''}` : 'anytime'
    let slot = byKey.get(key)
    if (!slot) {
      slot = { key, start, end, label: timeRangeLabel(start, end), name: null, entries: [], blocks: [] }
      byKey.set(key, slot)
      namesByKey.set(key, new Set())
    }
    const period = entry.item.timePeriodId ? periods.find((p) => p.id === entry.item.timePeriodId) : undefined
    namesByKey.get(key)!.add(period?.label ?? null)
    slot.entries.push(entry)
  }
  for (const slot of byKey.values()) {
    const names = namesByKey.get(slot.key)!
    slot.name = names.size === 1 ? [...names][0] : null
    slot.entries = sortHygieneFirstSchedule(slot.entries)
    slot.blocks = groupScheduleEntriesIntoBlocks(slot.entries)
  }
  return [...byKey.values()].sort((a, b) => {
    if (a.key === 'anytime') return 1
    if (b.key === 'anytime') return -1
    const startCmp = (a.start ?? '00:00').localeCompare(b.start ?? '00:00')
    if (startCmp !== 0) return startCmp
    return (a.end ?? '23:59').localeCompare(b.end ?? '23:59')
  })
}

/**
 * The entries available right now: those whose effective time range
 * contains `now`, plus windowless ("Anytime") entries, which always count
 * as available. Ranges that haven't started yet — and ones already over —
 * are excluded entirely. Input order and completion state are untouched.
 * Backs the young-child flat list (see isYoungChild), which shows only
 * what the child can do at this moment instead of time-slot accordions.
 */
export function filterAvailableNow(entries: AssignedEntry[], periods: TimePeriod[], now: Date): AssignedEntry[] {
  return entries.filter((entry) => {
    const window = effectiveTimeWindow(entry.chore, periods)
    const start = window?.start || null
    const end = window?.end || null
    if (!start && !end) return true
    const starts = start ? atTime(now, start, false) : startOfDay(now)
    const ends = end ? atTime(now, end, true) : endOfDay(now)
    return now >= starts && now <= ends
  })
}

/** Resolves the type ('tidy' | 'clean') of the group a chore belongs to, or null. */
export type ChoreGroupTypeLookup = (chore: Chore) => ChoreGroupType | null | undefined

/**
 * Sort rank for the young-child flat list (David's rule, 2026-12-26):
 * hygiene first, then tidy, then regular, then cleaning. Category (on the
 * chore) and group type (on the group) are orthogonal, so a hygiene chore
 * outranks everything — even one sitting in a tidy or clean group. Below
 * hygiene, group type decides: tidy-group chores rank above ungrouped
 * regular chores, and clean-group chores rank last. A grouped chore whose
 * group type can't be resolved ranks with the ungrouped regular chores.
 */
function youngChildRank(chore: Chore, groupTypeFor: ChoreGroupTypeLookup): number {
  if (chore.category === 'hygiene') return 0
  const groupType = chore.groupId ? groupTypeFor(chore) : null
  if (groupType === 'tidy') return 1
  if (groupType === 'clean') return 3
  return 2
}

/**
 * David's ordering for the young-child flat list (see youngChildRank):
 * hygiene, tidy, regular, cleaning. The sort is stable and ranks by that
 * rule only, so entries within a rank keep their existing relative order.
 * Returns a new array. Used ONLY by the young-child branch of ChildView —
 * every other list keeps its own ordering.
 */
export function sortYoungChildFlatList(entries: AssignedEntry[], groupTypeFor: ChoreGroupTypeLookup): AssignedEntry[] {
  return [...entries].sort((a, b) => youngChildRank(a.chore, groupTypeFor) - youngChildRank(b.chore, groupTypeFor))
}

/**
 * Default open state for a time-slot accordion (shared by the child and
 * parent "My chores" views): the slot we're currently in starts open, but a
 * slot that is fully done collapses instead of staying open — it reopens
 * only when someone taps it open.
 */
export function slotAccordionDefaultOpen(group: Pick<TimeRangeGroup, 'active' | 'doneCount' | 'totalCount'>): boolean {
  return group.active && !(group.totalCount > 0 && group.doneCount === group.totalCount)
}

/**
 * Default open state for a chore-group accordion nested in a time slot in
 * the doer views (child / parent My Chores): always collapsed — a group
 * opens only when someone taps it open, whatever its done state.
 */
export function groupAccordionDefaultOpen(_block: Pick<GroupBlock, 'doneCount' | 'totalCount'>): boolean {
  return false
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
  const namesByKey = new Map<string, Set<string | null>>()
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
        name: null,
        active: now >= starts && now <= ends,
        started: now >= starts,
        entries: [],
        blocks: [],
        doneCount: 0,
        totalCount: 0,
      }
      byKey.set(key, group)
      namesByKey.set(key, new Set())
    }
    const period = entry.chore.timePeriodId ? periods.find((p) => p.id === entry.chore.timePeriodId) : undefined
    namesByKey.get(key)!.add(period?.label ?? null)
    group.entries.push(entry)
    group.totalCount += 1
    if (entry.completed) group.doneCount += 1
  }
  for (const group of byKey.values()) {
    const names = namesByKey.get(group.key)!
    group.name = names.size === 1 ? [...names][0] : null
    group.blocks = groupEntriesIntoBlocks(group.entries)
  }
  return [...byKey.values()].sort((a, b) => {
    if (a.key === 'anytime') return 1
    if (b.key === 'anytime') return -1
    const startCmp = (a.start ?? '00:00').localeCompare(b.start ?? '00:00')
    if (startCmp !== 0) return startCmp
    return (a.end ?? '23:59').localeCompare(b.end ?? '23:59')
  })
}
