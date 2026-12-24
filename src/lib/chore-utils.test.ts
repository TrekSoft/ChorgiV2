import { describe, it, expect } from 'vitest'
import { claimKeyFor, isClaimableOn, isClaimableChore, isEligibleClaimant, choreFrameKind } from './chore-utils'
import { CHORE_KIND, RECURRENCE_TYPE } from './constants'
import type { Chore } from '../types/firebase'

function makeChore(overrides: Partial<Chore>): Chore {
  return {
    id: 'c1',
    kind: CHORE_KIND.RECURRING,
    name: 'Chore',
    assigneeIds: [],
    active: true,
    ...overrides,
  } as Chore
}

const claimIdFor = (item: { id: string }, dateStr: string) => `${dateStr}_${item.id}`

describe('claimKeyFor', () => {
  const friday = new Date(2026, 7, 28, 12) // Fri Aug 28 2026

  it('uses the day for daily recurring chores and dated one-offs', () => {
    expect(claimKeyFor(makeChore({ recurrence: { type: RECURRENCE_TYPE.DAILY } }), friday)).toBe('2026-08-28')
    expect(claimKeyFor(makeChore({ kind: CHORE_KIND.ONEOFF, date: '2026-08-28' }), friday)).toBe('2026-08-28')
  })

  it('uses the week for weekly recurring chores', () => {
    const weekly = makeChore({ weekly: true })
    expect(claimKeyFor(weekly, friday, 0)).toBe(claimKeyFor(weekly, new Date(2026, 7, 23, 12), 0))
    expect(claimKeyFor(weekly, friday, 0)).not.toBe(claimKeyFor(weekly, new Date(2026, 7, 30, 12), 0))
  })

  it("uses 'anytime' for no-deadline one-offs", () => {
    expect(claimKeyFor(makeChore({ kind: CHORE_KIND.ONEOFF, noDeadline: true }), friday)).toBe('anytime')
  })
})

describe('isClaimableChore', () => {
  it('honors the explicit flag either way', () => {
    expect(isClaimableChore(makeChore({ claimable: true, assigneeIds: ['kid'] }))).toBe(true)
    expect(isClaimableChore(makeChore({ claimable: false, assigneeIds: [] }))).toBe(false)
  })

  it('reads legacy docs by their assignees: empty = claimable, non-empty = assigned', () => {
    expect(isClaimableChore(makeChore({ assigneeIds: [] }))).toBe(true)
    expect(isClaimableChore(makeChore({ assigneeIds: ['kid'] }))).toBe(false)
  })
})

describe('isEligibleClaimant', () => {
  it('restricts a flagged claimable to its assigneeIds set', () => {
    const chore = makeChore({ claimable: true, assigneeIds: ['kid-a'] })
    expect(isEligibleClaimant(chore, 'kid-a')).toBe(true)
    expect(isEligibleClaimant(chore, 'kid-b')).toBe(false)
  })

  it('leaves legacy claimables open to everyone', () => {
    const chore = makeChore({ assigneeIds: [] })
    expect(isEligibleClaimant(chore, 'kid-a')).toBe(true)
    expect(isEligibleClaimant(chore, 'kid-b')).toBe(true)
  })

  it('is false for directly assigned chores', () => {
    expect(isEligibleClaimant(makeChore({ assigneeIds: ['kid-a'] }), 'kid-a')).toBe(false)
  })
})

describe('choreFrameKind', () => {
  it('uses the group type for grouped chores', () => {
    expect(choreFrameKind(makeChore({ groupId: 'g1' }), 'tidy')).toBe('tidy')
    expect(choreFrameKind(makeChore({ groupId: 'g1' }), 'clean')).toBe('clean')
  })

  it('uses the category for ungrouped chores, defaulting to regular', () => {
    expect(choreFrameKind(makeChore({ category: 'hygiene' }))).toBe('hygiene')
    expect(choreFrameKind(makeChore({ category: 'regular' }))).toBe('regular')
    expect(choreFrameKind(makeChore({}))).toBe('regular')
  })
})

describe('isClaimableOn', () => {
  const friday = new Date(2026, 7, 28, 12)

  it('includes legacy unassigned recurring chores that occur on the day', () => {
    const weekdays = makeChore({ recurrence: { type: RECURRENCE_TYPE.WEEKDAYS, days: [5] } })
    expect(isClaimableOn(weekdays, friday, {}, claimIdFor)).toBe(true)
    expect(isClaimableOn(weekdays, new Date(2026, 7, 27, 12), {}, claimIdFor)).toBe(false)
    expect(isClaimableOn(makeChore({ weekly: true }), friday, {}, claimIdFor)).toBe(true)
  })

  it('excludes directly assigned and inactive chores', () => {
    expect(isClaimableOn(makeChore({ weekly: true, assigneeIds: ['kid'] }), friday, {}, claimIdFor)).toBe(false)
    expect(isClaimableOn(makeChore({ weekly: true, active: false }), friday, {}, claimIdFor)).toBe(false)
  })

  it('includes a flagged claimable only for eligible children', () => {
    const chore = makeChore({ weekly: true, claimable: true, assigneeIds: ['kid-a'] })
    expect(isClaimableOn(chore, friday, {}, claimIdFor, 0, [], null, 'kid-a')).toBe(true)
    expect(isClaimableOn(chore, friday, {}, claimIdFor, 0, [], null, 'kid-b')).toBe(false)
    // no child context (reports): eligibility-agnostic
    expect(isClaimableOn(chore, friday, {}, claimIdFor)).toBe(true)
  })

  it('respects the start of a daily time window when now is given', () => {
    const morning = makeChore({ claimable: true, assigneeIds: ['kid-a'], recurrence: { type: RECURRENCE_TYPE.DAILY }, timeWindow: { start: '14:00' } })
    expect(isClaimableOn(morning, friday, {}, claimIdFor, 0, [], friday, 'kid-a')).toBe(false)
    expect(isClaimableOn(morning, friday, {}, claimIdFor, 0, [], new Date(2026, 7, 28, 15), 'kid-a')).toBe(true)
  })

  it('includes dated one-offs only on their date', () => {
    const oneoff = makeChore({ kind: CHORE_KIND.ONEOFF, date: '2026-08-28' })
    expect(isClaimableOn(oneoff, friday, {}, claimIdFor)).toBe(true)
    expect(isClaimableOn(oneoff, new Date(2026, 7, 29, 12), {}, claimIdFor)).toBe(false)
  })
})
