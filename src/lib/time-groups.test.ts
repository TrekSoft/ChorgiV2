import { describe, it, expect } from 'vitest'
import { groupAssignedByTimeRange, timeRangeLabel } from './time-groups'
import type { AssignedEntry, Chore, TimePeriod } from '../types/firebase'

const PERIODS: TimePeriod[] = [
  { id: 'morning', label: 'Morning', start: '07:00', end: '12:00' },
  { id: 'bedtime', label: 'Bedtime', start: '17:00', end: '21:00' },
]

function entry(partial: Partial<Chore>, completed = false): AssignedEntry {
  const chore = { id: Math.random().toString(36).slice(2), name: 'chore', assigneeIds: [], active: true, kind: 'recurring', ...partial } as Chore
  return { chore, completed, late: false, overdue: false, deadline: null }
}

// 2026-03-16 09:30 local — inside the morning period
const MORNING = new Date(2026, 2, 16, 9, 30)

describe('timeRangeLabel', () => {
  it('formats both bounds, one bound, and unbounded', () => {
    expect(timeRangeLabel('07:00', '12:00')).toBe('7:00 AM – 12:00 PM')
    expect(timeRangeLabel('07:00', null)).toBe('From 7:00 AM')
    expect(timeRangeLabel(null, '21:00')).toBe('By 9:00 PM')
    expect(timeRangeLabel(null, null)).toBe('Anytime')
  })
})

describe('groupAssignedByTimeRange', () => {
  it('groups chores sharing a range and counts completions', () => {
    const groups = groupAssignedByTimeRange(
      [
        entry({ timePeriodId: 'morning' }, true),
        entry({ timePeriodId: 'morning' }),
        entry({ timePeriodId: 'bedtime' }),
      ],
      PERIODS,
      MORNING,
    )
    expect(groups).toHaveLength(2)
    expect(groups[0].label).toBe('7:00 AM – 12:00 PM')
    expect(groups[0].totalCount).toBe(2)
    expect(groups[0].doneCount).toBe(1)
    expect(groups[1].label).toBe('5:00 PM – 9:00 PM')
  })

  it('marks only the range containing now as active', () => {
    const groups = groupAssignedByTimeRange(
      [entry({ timePeriodId: 'morning' }), entry({ timePeriodId: 'bedtime' })],
      PERIODS,
      MORNING,
    )
    expect(groups.find((g) => g.label.startsWith('7:00'))?.active).toBe(true)
    expect(groups.find((g) => g.label.startsWith('5:00'))?.active).toBe(false)
  })

  it('uses the stored window when no period is linked, and merges equal ranges', () => {
    const groups = groupAssignedByTimeRange(
      [
        entry({ timeWindow: { start: '07:00', end: '12:00' } }),
        entry({ timePeriodId: 'morning' }),
      ],
      PERIODS,
      MORNING,
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].totalCount).toBe(2)
  })

  it('marks future ranges as not started, current and past ranges as started', () => {
    const groups = groupAssignedByTimeRange(
      [entry({ timePeriodId: 'morning' }), entry({ timePeriodId: 'bedtime' }), entry({})],
      PERIODS,
      MORNING,
    )
    expect(groups.find((g) => g.start === '07:00')?.started).toBe(true)
    expect(groups.find((g) => g.start === '17:00')?.started).toBe(false)
    expect(groups.find((g) => g.key === 'anytime')?.started).toBe(true)
  })

  it('puts windowless chores in an always-active Anytime group, sorted last', () => {
    const groups = groupAssignedByTimeRange(
      [entry({}), entry({ timePeriodId: 'bedtime' })],
      PERIODS,
      MORNING,
    )
    expect(groups).toHaveLength(2)
    expect(groups[1].key).toBe('anytime')
    expect(groups[1].label).toBe('Anytime')
    expect(groups[1].active).toBe(true)
  })

  it('names a group after its period when every entry is linked to it', () => {
    const groups = groupAssignedByTimeRange(
      [entry({ timePeriodId: 'morning' }), entry({ timePeriodId: 'morning' }), entry({ timePeriodId: 'bedtime' })],
      PERIODS,
      MORNING,
    )
    expect(groups.find((g) => g.start === '07:00')?.name).toBe('Morning')
    expect(groups.find((g) => g.start === '17:00')?.name).toBe('Bedtime')
  })

  it('leaves the name null when a group mixes period-linked and stored-window entries', () => {
    const groups = groupAssignedByTimeRange(
      [entry({ timeWindow: { start: '07:00', end: '12:00' } }), entry({ timePeriodId: 'morning' })],
      PERIODS,
      MORNING,
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].name).toBeNull()
  })

  it('leaves the Anytime group unnamed', () => {
    const groups = groupAssignedByTimeRange([entry({})], PERIODS, MORNING)
    expect(groups[0].name).toBeNull()
  })

  it('orders timed groups by start time', () => {
    const groups = groupAssignedByTimeRange(
      [entry({ timePeriodId: 'bedtime' }), entry({ timePeriodId: 'morning' })],
      PERIODS,
      MORNING,
    )
    expect(groups.map((g) => g.start)).toEqual(['07:00', '17:00'])
  })
})
