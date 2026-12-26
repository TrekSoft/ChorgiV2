import { describe, it, expect } from 'vitest'
import { filterAvailableNow, groupAccordionDefaultOpen, groupAssignedByTimeRange, groupEntriesIntoBlocks, groupScheduleByTimeSlot, slotAccordionDefaultOpen, sortHygieneFirstAssigned, sortHygieneFirstSchedule, sortYoungChildFlatList, timeRangeLabel } from './time-groups'
import type { AssignedEntry, Chore, ScheduleEntry, TimePeriod } from '../types/firebase'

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

  it('splits a range into blocks: grouped chores collapse, ungrouped stand alone', () => {
    const groups = groupAssignedByTimeRange(
      [
        entry({ timePeriodId: 'morning', groupId: 'g1' }, true),
        entry({ timePeriodId: 'morning' }),
        entry({ timePeriodId: 'morning', groupId: 'g1' }),
        entry({ timePeriodId: 'bedtime', groupId: 'g1' }),
      ],
      PERIODS,
      MORNING,
    )
    const morning = groups.find((g) => g.start === '07:00')!
    expect(morning.blocks.map((b) => b.type)).toEqual(['group', 'chore'])
    const block = morning.blocks[0]
    expect(block.type).toBe('group')
    if (block.type === 'group') {
      expect(block.groupId).toBe('g1')
      expect(block.totalCount).toBe(2)
      expect(block.doneCount).toBe(1)
    }
    // the same group in another slot is its own block there
    const bedtime = groups.find((g) => g.start === '17:00')!
    expect(bedtime.blocks).toHaveLength(1)
    expect(bedtime.blocks[0].type).toBe('group')
  })

  it('orders blocks within a range with groups at the top, ahead of earlier ungrouped chores', () => {
    const groups = groupAssignedByTimeRange(
      [
        entry({ timePeriodId: 'morning' }),
        entry({ timePeriodId: 'morning', groupId: 'g1' }),
        entry({ timePeriodId: 'morning' }),
      ],
      PERIODS,
      MORNING,
    )
    const morning = groups.find((g) => g.start === '07:00')!
    expect(morning.blocks.map((b) => b.type)).toEqual(['group', 'chore', 'chore'])
  })

  it('sorts hygiene above regular inside a slot: ungrouped rows and group block alike', () => {
    const groups = groupAssignedByTimeRange(
      [
        entry({ timePeriodId: 'morning', name: 'reg-a', category: 'regular' }),
        entry({ timePeriodId: 'morning', name: 'hyg-a', category: 'hygiene' }),
        entry({ timePeriodId: 'morning', name: 'g-reg', category: 'regular', groupId: 'g1' }),
        entry({ timePeriodId: 'morning', name: 'g-hyg', category: 'hygiene', groupId: 'g1' }),
      ],
      PERIODS,
      MORNING,
    )
    const morning = groups.find((g) => g.start === '07:00')!
    expect(morning.blocks.map((b) => b.type)).toEqual(['group', 'chore', 'chore'])
    const block = morning.blocks[0]
    if (block.type === 'group') {
      expect(block.entries.map((e) => e.chore.name)).toEqual(['g-hyg', 'g-reg'])
    }
    expect(morning.blocks.slice(1).map((b) => (b.type === 'chore' ? b.entry.chore.name : null))).toEqual(['hyg-a', 'reg-a'])
  })
})

function scheduleEntry(partial: Partial<Chore>): ScheduleEntry {
  const chore = { id: Math.random().toString(36).slice(2), name: 'chore', assigneeIds: [], active: true, kind: 'recurring', ...partial } as Chore
  return { key: `chore-${chore.id}`, item: chore, assignees: [], assignedToAll: false, claimable: false, sortKey: '99:99' }
}

describe('groupScheduleByTimeSlot', () => {
  it('buckets entries by effective slot, timed slots first and Anytime last', () => {
    const slots = groupScheduleByTimeSlot(
      [
        scheduleEntry({}),
        scheduleEntry({ timePeriodId: 'bedtime' }),
        scheduleEntry({ timePeriodId: 'morning' }),
        scheduleEntry({ timePeriodId: 'morning' }),
      ],
      PERIODS,
    )
    expect(slots.map((s) => s.key)).toEqual(['07:00|12:00', '17:00|21:00', 'anytime'])
    expect(slots[0].entries).toHaveLength(2)
    expect(slots[0].name).toBe('Morning')
    expect(slots[2].label).toBe('Anytime')
    expect(slots[2].name).toBeNull()
  })

  it('merges a stored window into the matching period slot and leaves the name null', () => {
    const slots = groupScheduleByTimeSlot(
      [scheduleEntry({ timeWindow: { start: '07:00', end: '12:00' } }), scheduleEntry({ timePeriodId: 'morning' })],
      PERIODS,
    )
    expect(slots).toHaveLength(1)
    expect(slots[0].entries).toHaveLength(2)
    expect(slots[0].name).toBeNull()
  })

  it('splits a slot into blocks: grouped chores collapse per slot, ungrouped stand alone', () => {
    const slots = groupScheduleByTimeSlot(
      [
        scheduleEntry({ timePeriodId: 'morning', groupId: 'g1' }),
        scheduleEntry({ timePeriodId: 'morning' }),
        scheduleEntry({ timePeriodId: 'morning', groupId: 'g1' }),
        scheduleEntry({ timePeriodId: 'bedtime', groupId: 'g1' }),
      ],
      PERIODS,
    )
    const morning = slots.find((s) => s.start === '07:00')!
    expect(morning.blocks.map((b) => b.type)).toEqual(['group', 'chore'])
    const block = morning.blocks[0]
    expect(block.type).toBe('group')
    if (block.type === 'group') {
      expect(block.groupId).toBe('g1')
      expect(block.entries).toHaveLength(2)
    }
    // the same group in another slot is its own block there
    const bedtime = slots.find((s) => s.start === '17:00')!
    expect(bedtime.blocks).toHaveLength(1)
    expect(bedtime.blocks[0].type).toBe('group')
  })

  it('returns no slots for an empty day', () => {
    expect(groupScheduleByTimeSlot([], PERIODS)).toEqual([])
  })

  it('sorts hygiene above regular within a slot, stable within a category', () => {
    const slots = groupScheduleByTimeSlot(
      [
        scheduleEntry({ timePeriodId: 'morning', name: 'reg-a', category: 'regular' }),
        scheduleEntry({ timePeriodId: 'morning', name: 'hyg-a', category: 'hygiene' }),
        scheduleEntry({ timePeriodId: 'morning', name: 'reg-b', category: 'regular' }),
        scheduleEntry({ timePeriodId: 'morning', name: 'hyg-b', category: 'hygiene' }),
      ],
      PERIODS,
    )
    const morning = slots.find((s) => s.start === '07:00')!
    expect(morning.entries.map((e) => e.item.name)).toEqual(['hyg-a', 'hyg-b', 'reg-a', 'reg-b'])
    expect(morning.blocks.map((b) => (b.type === 'chore' ? b.entry.item.name : null))).toEqual(['hyg-a', 'hyg-b', 'reg-a', 'reg-b'])
  })

  it('sorts hygiene above regular inside a slot group block', () => {
    const slots = groupScheduleByTimeSlot(
      [
        scheduleEntry({ timePeriodId: 'morning', name: 'reg-a', category: 'regular', groupId: 'g1' }),
        scheduleEntry({ timePeriodId: 'morning', name: 'hyg-a', category: 'hygiene', groupId: 'g1' }),
        scheduleEntry({ timePeriodId: 'morning', name: 'reg-b', category: 'regular', groupId: 'g1' }),
      ],
      PERIODS,
    )
    const morning = slots.find((s) => s.start === '07:00')!
    const block = morning.blocks[0]
    expect(block.type).toBe('group')
    if (block.type === 'group') {
      expect(block.entries.map((e) => e.item.name)).toEqual(['hyg-a', 'reg-a', 'reg-b'])
    }
  })
})

describe('sortHygieneFirstAssigned / sortHygieneFirstSchedule', () => {
  it('puts hygiene above regular, stable within a category, missing category counts as regular', () => {
    const sorted = sortHygieneFirstAssigned([
      entry({ name: 'reg-a', category: 'regular' }),
      entry({ name: 'hyg-a', category: 'hygiene' }),
      entry({ name: 'plain' }),
      entry({ name: 'hyg-b', category: 'hygiene' }),
      entry({ name: 'reg-b', category: 'regular' }),
    ])
    expect(sorted.map((e) => e.chore.name)).toEqual(['hyg-a', 'hyg-b', 'reg-a', 'plain', 'reg-b'])
  })

  it('does not mutate the input array', () => {
    const input = [entry({ name: 'reg', category: 'regular' }), entry({ name: 'hyg', category: 'hygiene' })]
    sortHygieneFirstAssigned(input)
    expect(input.map((e) => e.chore.name)).toEqual(['reg', 'hyg'])
  })

  it('applies the same rule to schedule entries', () => {
    const sorted = sortHygieneFirstSchedule([
      scheduleEntry({ name: 'reg-a', category: 'regular' }),
      scheduleEntry({ name: 'hyg-a', category: 'hygiene' }),
      scheduleEntry({ name: 'hyg-b', category: 'hygiene' }),
      scheduleEntry({ name: 'reg-b', category: 'regular' }),
    ])
    expect(sorted.map((e) => e.item.name)).toEqual(['hyg-a', 'hyg-b', 'reg-a', 'reg-b'])
  })
})

describe('groupEntriesIntoBlocks', () => {
  it('puts group blocks first in first-appearance order, ungrouped below, and counts completions per group', () => {
    const blocks = groupEntriesIntoBlocks([
      entry({ groupId: 'g2' }),
      entry({}),
      entry({ groupId: 'g2' }, true),
      entry({ groupId: 'g1' }),
    ])
    expect(blocks.map((b) => b.type)).toEqual(['group', 'group', 'chore'])
    expect(blocks.map((b) => (b.type === 'group' ? b.groupId : null))).toEqual(['g2', 'g1', null])
    const g2 = blocks[0]
    if (g2.type === 'group') {
      expect(g2.groupId).toBe('g2')
      expect(g2.totalCount).toBe(2)
      expect(g2.doneCount).toBe(1)
    }
  })

  it('floats group blocks above ungrouped chores that came first', () => {
    const blocks = groupEntriesIntoBlocks([
      entry({}),
      entry({}),
      entry({ groupId: 'g1' }),
    ])
    expect(blocks.map((b) => b.type)).toEqual(['group', 'chore', 'chore'])
  })

  it('sorts hygiene above regular among the ungrouped chores, stable within a category', () => {
    const blocks = groupEntriesIntoBlocks([
      entry({ name: 'reg-a', category: 'regular' }),
      entry({ name: 'hyg-a', category: 'hygiene' }),
      entry({ name: 'reg-b', category: 'regular' }),
      entry({ name: 'hyg-b', category: 'hygiene' }),
    ])
    expect(blocks.map((b) => (b.type === 'chore' ? b.entry.chore.name : null))).toEqual(['hyg-a', 'hyg-b', 'reg-a', 'reg-b'])
  })

  it('sorts hygiene above regular inside a group block', () => {
    const blocks = groupEntriesIntoBlocks([
      entry({ name: 'reg-a', category: 'regular', groupId: 'g1' }),
      entry({ name: 'hyg-a', category: 'hygiene', groupId: 'g1' }),
      entry({ name: 'reg-b', category: 'regular', groupId: 'g1' }),
      entry({ name: 'hyg-b', category: 'hygiene', groupId: 'g1' }),
    ])
    expect(blocks).toHaveLength(1)
    const block = blocks[0]
    expect(block.type).toBe('group')
    if (block.type === 'group') {
      expect(block.entries.map((e) => e.chore.name)).toEqual(['hyg-a', 'hyg-b', 'reg-a', 'reg-b'])
    }
  })
})

describe('slotAccordionDefaultOpen', () => {
  it('opens the active slot until it is fully done', () => {
    expect(slotAccordionDefaultOpen({ active: true, doneCount: 1, totalCount: 2 })).toBe(true)
    expect(slotAccordionDefaultOpen({ active: true, doneCount: 2, totalCount: 2 })).toBe(false)
  })

  it('keeps inactive slots closed', () => {
    expect(slotAccordionDefaultOpen({ active: false, doneCount: 0, totalCount: 2 })).toBe(false)
    expect(slotAccordionDefaultOpen({ active: false, doneCount: 2, totalCount: 2 })).toBe(false)
  })

  it('opens an active slot with nothing in it yet', () => {
    expect(slotAccordionDefaultOpen({ active: true, doneCount: 0, totalCount: 0 })).toBe(true)
  })
})

describe('filterAvailableNow', () => {
  it('keeps only the range containing now, plus windowless chores', () => {
    const morning = entry({ name: 'morning', timePeriodId: 'morning' })
    const bedtime = entry({ name: 'bedtime', timePeriodId: 'bedtime' })
    const anytime = entry({ name: 'anytime' })
    const result = filterAvailableNow([morning, bedtime, anytime], PERIODS, MORNING)
    expect(result.map((e) => e.chore.name)).toEqual(['morning', 'anytime'])
  })

  it('drops a range that is already over, and keeps completed chores in the active range', () => {
    const doneEvening = entry({ name: 'done-evening', timePeriodId: 'bedtime' }, true)
    const morning = entry({ name: 'morning', timePeriodId: 'morning' })
    const result = filterAvailableNow([doneEvening, morning], PERIODS, new Date(2026, 2, 16, 18, 0))
    expect(result.map((e) => e.chore.name)).toEqual(['done-evening'])
    expect(result[0].completed).toBe(true)
  })

  it('honors one-sided stored windows', () => {
    const fromSeven = entry({ name: 'from', timeWindow: { start: '07:00', end: null } })
    const byNine = entry({ name: 'by', timeWindow: { start: null, end: '09:00' } })
    const atSixAm = filterAvailableNow([fromSeven, byNine], PERIODS, new Date(2026, 2, 16, 6, 0))
    expect(atSixAm.map((e) => e.chore.name)).toEqual(['by'])
    const atTenAm = filterAvailableNow([fromSeven, byNine], PERIODS, new Date(2026, 2, 16, 10, 0))
    expect(atTenAm.map((e) => e.chore.name)).toEqual(['from'])
  })

  it('preserves input order', () => {
    const a = entry({ name: 'a' })
    const b = entry({ name: 'b', timePeriodId: 'morning' })
    const c = entry({ name: 'c' })
    expect(filterAvailableNow([a, b, c], PERIODS, MORNING).map((e) => e.chore.name)).toEqual(['a', 'b', 'c'])
  })
})

describe('sortYoungChildFlatList', () => {
  const GROUP_TYPES: Record<string, 'tidy' | 'clean'> = { 'tidy-g': 'tidy', 'clean-g': 'clean' }
  const groupTypeFor = (chore: Chore) => (chore.groupId ? (GROUP_TYPES[chore.groupId] ?? null) : null)

  it('orders hygiene, tidy, regular, cleaning and is stable within a rank', () => {
    const clean = entry({ name: 'clean', groupId: 'clean-g' })
    const regA = entry({ name: 'reg-a' })
    const tidy = entry({ name: 'tidy', groupId: 'tidy-g' })
    const hygiene = entry({ name: 'hygiene', category: 'hygiene' })
    const regB = entry({ name: 'reg-b', category: 'regular' })
    const result = sortYoungChildFlatList([clean, regA, tidy, hygiene, regB], groupTypeFor)
    expect(result.map((e) => e.chore.name)).toEqual(['hygiene', 'tidy', 'reg-a', 'reg-b', 'clean'])
  })

  it('hygiene wins over group type: a hygiene chore in a tidy or clean group ranks first', () => {
    const tidyHygiene = entry({ name: 'tidy-hygiene', category: 'hygiene', groupId: 'tidy-g' })
    const cleanHygiene = entry({ name: 'clean-hygiene', category: 'hygiene', groupId: 'clean-g' })
    const plainTidy = entry({ name: 'tidy', groupId: 'tidy-g' })
    const result = sortYoungChildFlatList([plainTidy, cleanHygiene, tidyHygiene], groupTypeFor)
    expect(result.map((e) => e.chore.name)).toEqual(['clean-hygiene', 'tidy-hygiene', 'tidy'])
  })

  it('a grouped chore whose group type cannot be resolved ranks with the regular chores', () => {
    const unknownGroup = entry({ name: 'unknown-group', groupId: 'missing-g' })
    const clean = entry({ name: 'clean', groupId: 'clean-g' })
    const tidy = entry({ name: 'tidy', groupId: 'tidy-g' })
    const result = sortYoungChildFlatList([clean, unknownGroup, tidy], groupTypeFor)
    expect(result.map((e) => e.chore.name)).toEqual(['tidy', 'unknown-group', 'clean'])
  })

  it('does not mutate the input array', () => {
    const reg = entry({ name: 'reg' })
    const hygiene = entry({ name: 'hygiene', category: 'hygiene' })
    const input = [reg, hygiene]
    sortYoungChildFlatList(input, groupTypeFor)
    expect(input.map((e) => e.chore.name)).toEqual(['reg', 'hygiene'])
  })
})

describe('groupAccordionDefaultOpen', () => {
  it('always starts collapsed, whatever the done state', () => {
    expect(groupAccordionDefaultOpen({ doneCount: 0, totalCount: 2 })).toBe(false)
    expect(groupAccordionDefaultOpen({ doneCount: 1, totalCount: 2 })).toBe(false)
    expect(groupAccordionDefaultOpen({ doneCount: 2, totalCount: 2 })).toBe(false)
    expect(groupAccordionDefaultOpen({ doneCount: 0, totalCount: 0 })).toBe(false)
  })
})
