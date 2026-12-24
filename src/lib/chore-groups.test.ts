import { describe, it, expect } from 'vitest'
import { pickerGroups, filterGroupsByName } from './chore-groups'
import type { ChoreGroup } from '../types/firebase'

function group(partial: Partial<ChoreGroup> & { id: string; name: string }): ChoreGroup {
  return { type: 'tidy', active: true, ...partial } as ChoreGroup
}

const GROUPS: ChoreGroup[] = [
  group({ id: 'kitchen', name: 'Kitchen' }),
  group({ id: 'bathroom', name: 'Bathroom' }),
  group({ id: 'kids-bath', name: 'Kids Bathroom' }),
  group({ id: 'old-room', name: 'Old Room', active: false }),
]

describe('pickerGroups', () => {
  it('drops inactive groups and sorts alphabetically', () => {
    expect(pickerGroups(GROUPS).map((g) => g.id)).toEqual(['bathroom', 'kids-bath', 'kitchen'])
  })

  it('does not mutate the input list', () => {
    const input = [...GROUPS]
    pickerGroups(input)
    expect(input.map((g) => g.id)).toEqual(['kitchen', 'bathroom', 'kids-bath', 'old-room'])
  })
})

describe('filterGroupsByName', () => {
  it('matches a case-insensitive substring of the name', () => {
    expect(filterGroupsByName(GROUPS, 'bath').map((g) => g.id)).toEqual(['bathroom', 'kids-bath'])
    expect(filterGroupsByName(GROUPS, 'KITCHEN').map((g) => g.id)).toEqual(['kitchen'])
  })

  it('trims the query and returns everything for a blank query', () => {
    expect(filterGroupsByName(GROUPS, '  ')).toHaveLength(GROUPS.length)
    expect(filterGroupsByName(GROUPS, '')).toHaveLength(GROUPS.length)
  })

  it('returns nothing when no name matches', () => {
    expect(filterGroupsByName(GROUPS, 'garage')).toEqual([])
  })
})
