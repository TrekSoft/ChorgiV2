// Unit tests for the child-tasks-get read logic (child-tasks.mjs):
// occurrence, assignment/eligibility visibility, and completion/claim
// status — all mirroring the app's read paths (src/lib/recurrence.ts,
// src/lib/chore-utils.ts, useDoerChores). Pure logic only, no Firestore.

import { describe, it, expect } from 'vitest'
import {
  occursOnChore,
  isClaimableChore,
  isEligibleClaimant,
  periodKeyForChore,
  claimKeyForChore,
  buildChildTasks,
} from './child-tasks.mjs'

const KID = 'kid-arrow'
const SIBLING = 'kid-samuel'
const MOM = '__parent_uid-mom'

// Thursday 2026-12-24 (getDay() === 4), local time like the script builds it.
const DATE = new Date(2026, 11, 24)
const DATE_STR = '2026-12-24'
const YESTERDAY = new Date(2026, 11, 23, 18, 0)

const PERIODS = [
  { id: 'morning', label: 'Morning', start: '07:00', end: '12:00' },
  { id: 'bedtime', label: 'Evening', start: '17:00', end: '21:00' },
]
const GROUPS = new Map([
  ['g-tidy', { id: 'g-tidy', name: 'Boys Bedroom', type: 'tidy' }],
  ['g-clean', { id: 'g-clean', name: 'Girls Bathroom', type: 'clean' }],
])

let seq = 0
function chore(overrides = {}) {
  seq += 1
  return {
    id: `chore-${seq}`,
    name: `Chore ${seq}`,
    kind: 'recurring',
    recurrence: { type: 'daily' },
    assigneeIds: [KID],
    claimable: false,
    active: true,
    ...overrides,
  }
}

function build(chores, { personId = KID, completions = new Map(), claims = new Map(), date = DATE, dateStr = DATE_STR } = {}) {
  return buildChildTasks({
    chores,
    groupsById: GROUPS,
    periods: PERIODS,
    personId,
    date,
    dateStr,
    weekStartsOn: 0,
    completions,
    claims,
  })
}

describe('occursOnChore', () => {
  it('daily recurring occurs every day', () => {
    expect(occursOnChore(chore(), DATE)).toBe(true)
  })

  it('weekdays pattern matches the weekday list (2026-12-24 is a Thursday)', () => {
    expect(occursOnChore(chore({ recurrence: { type: 'weekdays', days: [4] } }), DATE)).toBe(true)
    expect(occursOnChore(chore({ recurrence: { type: 'weekdays', days: [1, 2] } }), DATE)).toBe(false)
  })

  it('odd/even day patterns follow the day of month (24 is even)', () => {
    expect(occursOnChore(chore({ recurrence: { type: 'evenDays' } }), DATE)).toBe(true)
    expect(occursOnChore(chore({ recurrence: { type: 'oddDays' } }), DATE)).toBe(false)
  })

  it('dayOfMonth matches, clamped to the days in the month', () => {
    expect(occursOnChore(chore({ recurrence: { type: 'dayOfMonth', day: 24 } }), DATE)).toBe(true)
    expect(occursOnChore(chore({ recurrence: { type: 'dayOfMonth', day: 31 } }), new Date(2026, 1, 28))).toBe(true) // Feb 2026: 31 -> 28
    expect(occursOnChore(chore({ recurrence: { type: 'dayOfMonth', day: 25 } }), DATE)).toBe(false)
  })

  it('one-offs match only their stored date; no-deadline one-offs occur daily', () => {
    expect(occursOnChore(chore({ kind: 'oneoff', date: '2026-12-24', recurrence: null }), DATE)).toBe(true)
    expect(occursOnChore(chore({ kind: 'oneoff', date: '2026-12-25', recurrence: null }), DATE)).toBe(false)
    expect(occursOnChore(chore({ kind: 'oneoff', noDeadline: true, recurrence: null }), DATE)).toBe(true)
  })

  it('weekly and no-deadline recurring chores occur; patternless recurring do not', () => {
    expect(occursOnChore(chore({ weekly: true, recurrence: null }), DATE)).toBe(true)
    expect(occursOnChore(chore({ noDeadline: true, recurrence: null }), DATE)).toBe(true)
    expect(occursOnChore(chore({ recurrence: null }), DATE)).toBe(false)
  })
})

describe('claimable shape and eligibility', () => {
  it('explicit flag wins; legacy docs infer from empty assignees', () => {
    expect(isClaimableChore(chore({ claimable: true, assigneeIds: [KID] }))).toBe(true)
    expect(isClaimableChore(chore({ claimable: false, assigneeIds: [] }))).toBe(false)
    const legacyOpen = chore({ assigneeIds: [] })
    delete legacyOpen.claimable
    expect(isClaimableChore(legacyOpen)).toBe(true)
    const legacyAssigned = chore({ assigneeIds: [KID] })
    delete legacyAssigned.claimable
    expect(isClaimableChore(legacyAssigned)).toBe(false)
  })

  it('restricted claimables are eligible only to their set; legacy open ones to anyone', () => {
    const restricted = chore({ claimable: true, assigneeIds: [KID] })
    expect(isEligibleClaimant(restricted, KID)).toBe(true)
    expect(isEligibleClaimant(restricted, SIBLING)).toBe(false)
    expect(isEligibleClaimant(restricted, MOM)).toBe(false) // parents never in a claimable set
    const legacyOpen = chore({ assigneeIds: [] })
    delete legacyOpen.claimable
    expect(isEligibleClaimant(legacyOpen, SIBLING)).toBe(true)
    expect(isEligibleClaimant(chore(), KID)).toBe(false) // not claimable at all
  })
})

describe('occurrence keys', () => {
  it('daily chores key completions and claims by the date itself', () => {
    const c = chore()
    expect(periodKeyForChore(c, DATE, 0)).toBe('2026-12-24')
    expect(claimKeyForChore(c, DATE, 0)).toBe('2026-12-24')
  })

  it('no-deadline one-offs key by "anytime"', () => {
    const c = chore({ kind: 'oneoff', noDeadline: true, recurrence: null })
    expect(periodKeyForChore(c, DATE, 0)).toBe('anytime')
    expect(claimKeyForChore(c, DATE, 0)).toBe('anytime')
  })

  it('weekly chores share one key across their week', () => {
    const c = chore({ weekly: true, recurrence: null })
    const sunday = new Date(2026, 11, 20)
    const saturday = new Date(2026, 11, 26)
    const nextSunday = new Date(2026, 11, 27)
    expect(periodKeyForChore(c, sunday, 0)).toBe(periodKeyForChore(c, saturday, 0))
    expect(periodKeyForChore(c, sunday, 0)).not.toBe(periodKeyForChore(c, nextSunday, 0))
    expect(claimKeyForChore(c, DATE, 0)).toBe(periodKeyForChore(c, DATE, 0))
  })
})

describe('buildChildTasks', () => {
  it('lists a daily assigned tidy chore with group, period, and category resolved', () => {
    const c = chore({ name: 'Make bed', groupId: 'g-tidy', timePeriodId: 'morning', category: 'hygiene' })
    const tasks = build([c])
    expect(tasks).toHaveLength(1)
    expect(tasks[0]).toEqual({
      choreId: c.id,
      name: 'Make bed',
      assignment: 'assigned',
      category: 'hygiene',
      group: { id: 'g-tidy', name: 'Boys Bedroom', type: 'tidy' },
      timePeriodId: 'morning',
      timePeriod: 'Morning',
      timeWindow: { start: '07:00', end: '12:00' },
      completed: false,
    })
  })

  it('ungrouped windowless chores read as Anytime with category defaulting to regular', () => {
    const tasks = build([chore()])
    expect(tasks[0].group).toBeNull()
    expect(tasks[0].timePeriodId).toBeNull()
    expect(tasks[0].timePeriod).toBe('Anytime')
    expect(tasks[0].timeWindow).toBeNull()
    expect(tasks[0].category).toBe('regular')
  })

  it('excludes chores assigned to someone else, inactive chores, and non-occurring chores', () => {
    const tasks = build([
      chore({ assigneeIds: [SIBLING] }),
      chore({ active: false }),
      chore({ recurrence: { type: 'weekdays', days: [1] } }),
      chore({ kind: 'oneoff', date: '2026-12-25', recurrence: null }),
    ])
    expect(tasks).toHaveLength(0)
  })

  it('excludes the explicit unassigned shape (empty assignees, claimable false) for everyone', () => {
    const c = chore({ assigneeIds: [], claimable: false })
    expect(build([c])).toHaveLength(0)
    expect(build([c], { personId: MOM })).toHaveLength(0)
  })

  it('marks an assigned chore completed from its completion doc', () => {
    const c = chore()
    const completions = new Map([[`${DATE_STR}_${c.id}_${KID}`, { completedAt: new Date(2026, 11, 24, 9) }]])
    const tasks = build([c], { completions })
    expect(tasks[0].completed).toBe(true)
    expect(tasks[0].completedByChildId).toBe(KID)
  })

  it('includes eligible claimables after assigned ones, and hides ineligible ones', () => {
    const mine = chore({ name: 'Assigned' })
    const open = chore({ name: 'Open extra', claimable: true, assigneeIds: [KID, SIBLING] })
    const notMine = chore({ name: 'Not for me', claimable: true, assigneeIds: [SIBLING] })
    const tasks = build([open, notMine, mine])
    expect(tasks.map((t) => t.name)).toEqual(['Assigned', 'Open extra'])
    expect(tasks[1].assignment).toBe('claimable')
    expect(tasks[1].completed).toBe(false)
  })

  it('reports claim state: claimed by a sibling, and completed by the claimer', () => {
    const claimed = chore({ name: 'Claimed', claimable: true, assigneeIds: [KID, SIBLING] })
    const done = chore({ name: 'Done', claimable: true, assigneeIds: [KID] })
    const claims = new Map([
      [`${DATE_STR}_${claimed.id}`, { childId: SIBLING, completed: false }],
      [`${DATE_STR}_${done.id}`, { childId: KID, completed: true, completedAt: new Date(2026, 11, 24, 10) }],
    ])
    const tasks = build([claimed, done], { claims })
    const byName = Object.fromEntries(tasks.map((t) => [t.name, t]))
    expect(byName['Claimed'].claimedByChildId).toBe(SIBLING)
    expect(byName['Claimed'].completed).toBe(false)
    expect(byName['Done'].claimedByChildId).toBe(KID)
    expect(byName['Done'].completed).toBe(true)
    expect(byName['Done'].completedByChildId).toBe(KID)
  })

  it('dated cleaning one-offs (Anytime, clean group) appear on their date only', () => {
    const c = chore({ kind: 'oneoff', date: DATE_STR, recurrence: null, groupId: 'g-clean', name: 'Scrub tub' })
    const tasks = build([c])
    expect(tasks).toHaveLength(1)
    expect(tasks[0].group).toEqual({ id: 'g-clean', name: 'Girls Bathroom', type: 'clean' })
    expect(tasks[0].timePeriod).toBe('Anytime')
    expect(build([c], { date: new Date(2026, 11, 25), dateStr: '2026-12-25' })).toHaveLength(0)
  })

  it('hides no-deadline one-offs completed on a previous day, keeps ones completed today', () => {
    const assignedOld = chore({ kind: 'oneoff', noDeadline: true, recurrence: null, name: 'Old assigned' })
    const assignedToday = chore({ kind: 'oneoff', noDeadline: true, recurrence: null, name: 'Today assigned' })
    const completions = new Map([
      [`anytime_${assignedOld.id}_${KID}`, { completedAt: YESTERDAY }],
      [`anytime_${assignedToday.id}_${KID}`, { completedAt: new Date(2026, 11, 24, 8) }],
    ])
    const tasks = build([assignedOld, assignedToday], { completions })
    expect(tasks.map((t) => t.name)).toEqual(['Today assigned'])
    expect(tasks[0].completed).toBe(true)

    const claimableOld = chore({ kind: 'oneoff', noDeadline: true, recurrence: null, claimable: true, assigneeIds: [KID] })
    const claims = new Map([
      [`anytime_${claimableOld.id}`, { childId: KID, completed: true, completedAt: YESTERDAY }],
    ])
    expect(build([claimableOld], { claims })).toHaveLength(0)
  })

  it('serves a parent query: own assignments in, restricted claimables out, legacy open claimables in', () => {
    const moms = chore({ name: "Mommy's tidy", assigneeIds: [MOM], groupId: 'g-tidy' })
    const restricted = chore({ name: 'Kids extra', claimable: true, assigneeIds: [KID] })
    const legacyOpen = chore({ name: 'Legacy extra', assigneeIds: [] })
    delete legacyOpen.claimable
    const tasks = build([moms, restricted, legacyOpen], { personId: MOM })
    expect(tasks.map((t) => t.name)).toEqual(["Mommy's tidy", 'Legacy extra'])
    expect(tasks[0].assignment).toBe('assigned')
  })

  it("a parent's completion is keyed by the parent assignee id", () => {
    const c = chore({ assigneeIds: [MOM] })
    const completions = new Map([[`${DATE_STR}_${c.id}_${MOM}`, { completedAt: new Date(2026, 11, 24, 7) }]])
    const tasks = build([c], { personId: MOM, completions })
    expect(tasks[0].completed).toBe(true)
    expect(tasks[0].completedByChildId).toBe(MOM)
  })
})
