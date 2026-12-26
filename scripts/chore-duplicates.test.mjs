// Unit tests for the duplicate-set detection (chore-duplicates.mjs):
// same group + name + assignee set + timePeriodId. Pure logic only —
// summaries are fabricated, no Firestore involved.

import { describe, it, expect } from 'vitest'
import { findDuplicateSets } from './chore-duplicates.mjs'

const summary = (over) => ({
  id: 'x',
  name: 'Add water to pitcher',
  groupId: 'kitchen',
  groupName: 'Kitchen',
  type: 'tidy',
  assigneeIds: ['samuel'],
  assignees: [{ id: 'samuel', name: 'Samuel' }],
  timePeriodId: 'bedtime',
  createdAt: '2026-12-26T17:59:52.443Z',
  updatedAt: '2026-12-26T17:59:52.443Z',
  active: true,
  ...over,
})

describe('findDuplicateSets', () => {
  it('flags a repeat-submission burst as one set, oldest first', () => {
    const sets = findDuplicateSets([
      summary({ id: 'c', createdAt: '2026-12-26T17:59:59.831Z' }),
      summary({ id: 'a', createdAt: '2026-12-26T17:59:52.443Z' }),
      summary({ id: 'b', createdAt: '2026-12-26T17:59:56.658Z' }),
    ])
    expect(sets).toHaveLength(1)
    expect(sets[0].count).toBe(3)
    expect(sets[0].chores.map((c) => c.id)).toEqual(['a', 'b', 'c'])
  })

  it('treats assignee order as irrelevant (set, not list)', () => {
    const sets = findDuplicateSets([
      summary({ id: 'a', assigneeIds: ['samuel', 'micah'] }),
      summary({ id: 'b', assigneeIds: ['micah', 'samuel'] }),
    ])
    expect(sets).toHaveLength(1)
  })

  it('does not flag chores differing in period, assignee, name, or group', () => {
    const sets = findDuplicateSets([
      summary({ id: 'a' }),
      summary({ id: 'b', timePeriodId: 'morning' }),
      summary({ id: 'c', assigneeIds: ['micah'] }),
      summary({ id: 'd', name: 'Clean counters' }),
      summary({ id: 'e', groupId: 'bathroom', groupName: 'Boys bathroom' }),
    ])
    expect(sets).toHaveLength(0)
  })

  it('never flags ungrouped chores — they repeat as separate dated instances', () => {
    const sets = findDuplicateSets([
      summary({ id: 'a', groupId: null, groupName: null, type: null, name: 'Socks' }),
      summary({ id: 'b', groupId: null, groupName: null, type: null, name: 'Socks' }),
      summary({ id: 'c', groupId: null, groupName: null, type: null, name: 'Socks' }),
    ])
    expect(sets).toHaveLength(0)
  })

  it('returns nothing when there are no duplicates', () => {
    expect(findDuplicateSets([summary({ id: 'a' }), summary({ id: 'b', name: 'Vacuum floor' })])).toEqual([])
    expect(findDuplicateSets([])).toEqual([])
  })
})
