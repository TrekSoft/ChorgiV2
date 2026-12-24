// Pure task-list logic for child-tasks-get — no I/O, so it can be
// unit-tested (scripts/child-tasks.test.mjs). child-tasks-get.mjs wraps it
// with Firestore reads.
//
// Everything here MIRRORS the app's own read paths, so what this returns is
// what the child (or parent) sees in the app for the date:
//
//   - Occurrence: occursOn in src/lib/recurrence.ts — one-offs match their
//     stored date (no-deadline one-offs occur every day), recurring chores
//     follow their pattern (daily / weekdays / oddDays / evenDays /
//     dayOfMonth), weekly chores occur every day of their active week.
//   - Assigned pane (useDoerChores): active, non-claimable chores whose
//     assigneeIds include the person, occurring that day. A no-deadline
//     one-off completed on a PREVIOUS day no longer shows.
//   - Claimable pane (isClaimableOn in src/lib/chore-utils.ts): active,
//     claimable chores the person is eligible for (their id is in the
//     eligibility set; legacy flag-less chores with empty assignees are
//     open to everyone), occurring that day, with the same
//     completed-on-a-previous-day hiding for no-deadline one-offs.
//   - Completion: assigned chores complete via a doc in
//     families/<id>/completions keyed `<periodKey>_<choreId>_<personId>`;
//     claimable chores via families/<id>/claims keyed
//     `<claimKey>_<choreId>` carrying childId + completed — the same
//     probing completion-status-get.mjs does.
//
// One deliberate deviation from the live "today" view: the app also hides
// not-yet-started chores behind their time window's start (startsAt) when
// rendering RIGHT NOW. That is a time-of-day effect, meaningless for a
// date query (and the app's assigned pane doesn't apply it), so it is not
// applied here — a task is listed for its day regardless of the hour.

import { format, startOfWeek } from 'date-fns'

export const DATE_FORMAT = 'yyyy-MM-dd'
export const WEEK_KEY_FORMAT = "yyyy-'W'ww"

/** Mirror of occursOn (src/lib/recurrence.ts). `date` is a local Date. */
export function occursOnChore(chore, date) {
  if (chore.kind === 'oneoff') {
    if (chore.noDeadline) return true
    return chore.date === format(date, DATE_FORMAT)
  }

  // recurring
  if (chore.weekly) return true
  if (chore.noDeadline) return true

  const pattern = chore.recurrence
  if (!pattern) return false

  switch (pattern.type) {
    case 'daily':
      return true
    case 'weekdays':
      return (pattern.days || []).includes(date.getDay())
    case 'oddDays':
      return date.getDate() % 2 === 1
    case 'evenDays':
      return date.getDate() % 2 === 0
    case 'dayOfMonth': {
      const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
      const targetDay = Math.min(pattern.day || 1, daysInMonth)
      return date.getDate() === targetDay
    }
    default:
      return false
  }
}

/** Mirror of isClaimableChore (src/lib/chore-utils.ts), legacy rule included. */
export function isClaimableChore(chore) {
  if (typeof chore.claimable === 'boolean') return chore.claimable
  return (chore.assigneeIds || []).length === 0
}

/** Mirror of isEligibleClaimant (src/lib/chore-utils.ts). */
export function isEligibleClaimant(chore, personId) {
  if (!isClaimableChore(chore)) return false
  const ids = chore.assigneeIds || []
  if (ids.length === 0) return true // legacy: claimable by anyone
  return ids.includes(personId)
}

/** Mirror of periodKeyFor (src/lib/recurrence.ts): the completions scope key. */
export function periodKeyForChore(chore, date, weekStartsOn = 0) {
  if (chore.kind === 'recurring' && chore.weekly) {
    return format(startOfWeek(date, { weekStartsOn }), WEEK_KEY_FORMAT, { weekStartsOn })
  }
  if (chore.kind === 'oneoff' && chore.noDeadline) return 'anytime'
  return format(date, DATE_FORMAT)
}

/** Mirror of claimKeyFor (src/lib/chore-utils.ts): the claims scope key. */
export function claimKeyForChore(chore, date, weekStartsOn = 0) {
  if (chore.kind === 'oneoff' && chore.noDeadline) return 'anytime'
  if (chore.kind === 'recurring' && chore.weekly) {
    return format(startOfWeek(date, { weekStartsOn }), WEEK_KEY_FORMAT, { weekStartsOn })
  }
  return format(date, DATE_FORMAT)
}

/**
 * The completion/claim document ids worth probing for a set of chores:
 * one completion id per chore for THIS person, one claim id per chore.
 * (Probing a non-occurring chore's ids is harmless — the docs won't exist
 * for that occurrence.)
 */
export function statusDocIds(chores, personId, date, weekStartsOn = 0) {
  const completionIds = []
  const claimIds = []
  for (const chore of chores) {
    completionIds.push(`${periodKeyForChore(chore, date, weekStartsOn)}_${chore.id}_${personId}`)
    claimIds.push(`${claimKeyForChore(chore, date, weekStartsOn)}_${chore.id}`)
  }
  return { completionIds, claimIds }
}

function dateStringOf(value) {
  if (!value) return null
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return null
  return format(d, DATE_FORMAT)
}

/**
 * Build the person's task list for one date.
 *
 * Input:
 *   chores      — [{ id, ...ChoreDoc }] for the family
 *   groupsById  — Map/object: groupId -> { id, name, type }
 *   periods     — the family's effective time periods [{ id, label, start, end }]
 *   personId    — a child id or a parent assignee id ("__parent_<uid>")
 *   date        — local Date for the queried day (family timezone)
 *   dateStr     — the same day as 'yyyy-MM-dd'
 *   weekStartsOn— 0 | 1 from the family doc
 *   completions — Map/object: completion doc id -> { completedAt } (Date ok)
 *   claims      — Map/object: claim doc id -> { childId, completed, completedAt }
 *
 * Output: [{ choreId, name, assignment: 'assigned'|'claimable', category,
 *            group: { id, name, type } | null,
 *            timePeriodId: string|null, timePeriod: string,
 *            timeWindow: { start, end } | null,
 *            completed: boolean, completedByChildId?, claimedByChildId? }]
 * Assigned tasks come first, then claimable ones; within each, by the
 * chore's `order`, then name.
 */
export function buildChildTasks({
  chores,
  groupsById,
  periods,
  personId,
  date,
  dateStr,
  weekStartsOn = 0,
  completions,
  claims,
}) {
  const groupOf = (id) => (groupsById instanceof Map ? groupsById.get(id) : groupsById?.[id])
  const docOf = (map, id) => (map instanceof Map ? map.get(id) : map?.[id])

  const tasks = []
  for (const chore of chores) {
    if (chore.active === false) continue

    const groupDoc = chore.groupId ? groupOf(chore.groupId) : null
    const group = groupDoc ? { id: groupDoc.id, name: groupDoc.name, type: groupDoc.type } : null
    const period = chore.timePeriodId ? periods.find((p) => p.id === chore.timePeriodId) : null
    const window = period
      ? { start: period.start, end: period.end }
      : chore.timeWindow
        ? { start: chore.timeWindow.start ?? null, end: chore.timeWindow.end ?? null }
        : null
    const base = {
      choreId: chore.id,
      name: chore.name,
      category: chore.category || 'regular',
      group,
      timePeriodId: period ? period.id : null,
      timePeriod: period ? period.label : 'Anytime',
      timeWindow: window,
      _order: chore.order ?? 0,
    }

    if (isClaimableChore(chore)) {
      if (!isEligibleClaimant(chore, personId)) continue
      const claim = docOf(claims, `${claimKeyForChore(chore, date, weekStartsOn)}_${chore.id}`)
      if (chore.kind === 'oneoff' && chore.noDeadline) {
        // Shows every day until claimed-and-completed; once completed it
        // only still shows on the day it was completed.
        if (claim?.completed && dateStringOf(claim.completedAt) !== dateStr) continue
      } else if (!occursOnChore(chore, date)) {
        continue
      }
      const task = { ...base, assignment: 'claimable', completed: !!claim?.completed }
      if (claim) {
        task.claimedByChildId = claim.childId
        if (claim.completed) task.completedByChildId = claim.childId
      }
      tasks.push(task)
    } else {
      if (!(chore.assigneeIds || []).includes(personId)) continue
      if (!occursOnChore(chore, date)) continue
      const completion = docOf(
        completions,
        `${periodKeyForChore(chore, date, weekStartsOn)}_${chore.id}_${personId}`,
      )
      // No-deadline one-offs completed on a previous day no longer show.
      if (
        chore.kind === 'oneoff' &&
        chore.noDeadline &&
        completion &&
        dateStringOf(completion.completedAt) !== dateStr
      ) {
        continue
      }
      const task = { ...base, assignment: 'assigned', completed: !!completion }
      if (completion) task.completedByChildId = personId
      tasks.push(task)
    }
  }

  const byOrderThenName = (a, b) =>
    a._order - b._order || String(a.name).localeCompare(String(b.name))
  const assigned = tasks.filter((t) => t.assignment === 'assigned').sort(byOrderThenName)
  const claimable = tasks.filter((t) => t.assignment === 'claimable').sort(byOrderThenName)
  return [...assigned, ...claimable].map(({ _order, ...task }) => task)
}
