import { format, startOfWeek } from 'date-fns'
import { CHORE_KIND, PARENT_ASSIGNEE_PREFIX, WEEK_START_SUNDAY, type ChoreFrameKind, type ChoreGroupType } from './constants'
import { DATE_FORMAT, WEEK_KEY_FORMAT } from './format'
import { occursOn, startsAt } from './recurrence'
import type { Chore, Claim, Child, ClaimableItem, Member } from '../types/firebase'

export function isParentAssignee(assigneeId: string | null | undefined): boolean {
  return !!assigneeId && assigneeId.startsWith(PARENT_ASSIGNEE_PREFIX)
}

export interface ParentAssigneeDisplay {
  name: string
  photoURL: string | null
}

/** Name/photo to show for a chore assigned to a parent, resolved from the family's member list. */
export function parentAssigneeDisplay(
  assigneeId: string,
  members: Member[],
): ParentAssigneeDisplay {
  const uid = assigneeId.slice(PARENT_ASSIGNEE_PREFIX.length)
  const found = members.find((m) => m.id === uid)
  return { name: found?.name || 'Parent', photoURL: found?.photoURL || null }
}

export function isActiveChore(chore: Chore): boolean {
  return chore.active !== false
}

export function getAssigneeIds(chore: Chore): string[] {
  return chore.assigneeIds || []
}

/**
 * Is this chore claimed rather than directly assigned?
 *
 * New-model docs carry an explicit `claimable` flag: when true, `assigneeIds`
 * is the set of children ELIGIBLE to claim (the chore is invisible to everyone
 * else); when false, `assigneeIds` are directly assigned.
 *
 * Legacy docs have no flag: an empty `assigneeIds` meant "claimable by any
 * kid", a non-empty one meant direct assignment. Those read exactly as
 * before — legacy claimables are eligible to all children.
 */
export function isClaimableChore(chore: Chore): boolean {
  if (typeof chore.claimable === 'boolean') return chore.claimable
  return getAssigneeIds(chore).length === 0
}

/**
 * Can this person claim the chore? Only meaningful for claimable chores:
 * new-model chores restrict claiming to their `assigneeIds` eligibility set;
 * legacy claimables (empty assignees, no flag) are open to everyone.
 */
export function isEligibleClaimant(chore: Chore, personId: string): boolean {
  if (!isClaimableChore(chore)) return false
  const ids = getAssigneeIds(chore)
  if (ids.length === 0) return true // legacy: claimable by any kid
  return ids.includes(personId)
}

/** Eligible claimant ids for display: the eligibility set, or all children for legacy open claimables. */
export function eligibleClaimantIds(chore: Chore, allChildIds: string[]): string[] {
  const ids = getAssigneeIds(chore)
  return ids.length > 0 ? ids : allChildIds
}

/**
 * Visual frame kind for a chore: a grouped chore takes its group's type
 * (tidy = yellow, clean = green); an ungrouped chore takes its category
 * (regular = purple, hygiene = blue).
 */
export function choreFrameKind(chore: Chore, groupType?: ChoreGroupType | null): ChoreFrameKind {
  if (chore.groupId && groupType) return groupType
  return chore.category === 'hygiene' ? 'hygiene' : 'regular'
}

export function isClaimableOneoff(chore: Chore, dateStr: string): boolean {
  return (
    chore.kind === CHORE_KIND.ONEOFF &&
    isActiveChore(chore) &&
    isClaimableChore(chore) &&
    chore.date === dateStr
  )
}

/**
 * Key scoping a claim to one occurrence of an item: 'anytime' for no-deadline
 * one-offs, the week for weekly recurring chores, otherwise the calendar day.
 */
export function claimKeyFor(item: ClaimableItem, date: Date, weekStartsOn: 0 | 1 = WEEK_START_SUNDAY): string {
  if (item.kind === CHORE_KIND.ONEOFF && item.noDeadline) return 'anytime'
  if (item.kind === CHORE_KIND.RECURRING && item.weekly) {
    return format(startOfWeek(date, { weekStartsOn }), WEEK_KEY_FORMAT, { weekStartsOn })
  }
  return format(date, DATE_FORMAT)
}

/**
 * Claimable chore occurring on the given day. When `childId` is given, the
 * chore must also be claimable BY that child (eligibility, Item E) — a
 * restricted claimable is invisible to non-eligible children. Pass no
 * childId for an eligibility-agnostic check (e.g. reports).
 */
export function isClaimableOn(
  chore: Chore,
  date: Date,
  claims: Record<string, Claim>,
  claimIdForFn: (item: ClaimableItem, dateStr: string) => string,
  weekStartsOn: 0 | 1 = WEEK_START_SUNDAY,
  periods: import('../types/firebase').TimePeriod[] = [],
  now: Date | null = null,
  childId: string | null = null,
): boolean {
  if (!isActiveChore(chore)) return false
  if (!isClaimableChore(chore)) return false
  if (childId !== null && !isEligibleClaimant(chore, childId)) return false
  if (chore.kind === CHORE_KIND.ONEOFF && chore.noDeadline) {
    const claim = claims[claimIdForFn(chore, claimKeyFor(chore, date, weekStartsOn))]
    if (claim?.completed) {
      const completedDate = claim.completedAt?.toDate()
      if (completedDate && format(completedDate, DATE_FORMAT) !== format(date, DATE_FORMAT)) return false
    }
    return true
  }
  if (!occursOn(chore, date)) return false
  if (now) {
    const start = startsAt(chore, date, periods)
    if (start && now < start) return false
  }
  return true
}

/** Directly-assigned (non-claimable) chore for this child occurring on the date. */
export function assignedChoresForChild(chore: Chore, childId: string, date: Date | string, now: Date, periods: import('../types/firebase').TimePeriod[] = []): boolean {
  if (!isActiveChore(chore)) return false
  if (isClaimableChore(chore)) return false
  if (!getAssigneeIds(chore).includes(childId)) return false
  if (!occursOn(chore, date)) return false
  const start = startsAt(chore, date, periods)
  if (start && now < start) return false
  return true
}

export interface ClaimState {
  claim: Claim | null
  owner: Child | null
}

export function claimStateForItem(
  item: ClaimableItem,
  dateStr: string,
  claims: Record<string, Claim>,
  claimIdForFn: (item: ClaimableItem, dateStr: string) => string,
  children: Child[],
): ClaimState {
  const claim = claims[claimIdForFn(item, dateStr)] || null
  const owner = claim ? children.find((c) => c.id === claim.childId) || null : null
  return { claim, owner }
}
