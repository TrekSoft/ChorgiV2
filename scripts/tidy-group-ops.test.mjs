// Unit tests for the tidy-group rename/delete name rules
// (tidy-group-ops.mjs). Pure validation only — no Firestore involved.

import { describe, it, expect } from 'vitest'
import { normalizeGroupName, findGroupNameConflict } from './tidy-group-ops.mjs'

describe('normalizeGroupName', () => {
  it('accepts a plain name', () => {
    expect(normalizeGroupName('Girls Bathroom')).toBe('Girls Bathroom')
  })

  it('trims surrounding whitespace', () => {
    expect(normalizeGroupName('  Boys Bedroom  ')).toBe('Boys Bedroom')
  })

  it('rejects empty, blank, and non-string names', () => {
    expect(() => normalizeGroupName('')).toThrow('non-empty string')
    expect(() => normalizeGroupName('   ')).toThrow('non-empty string')
    expect(() => normalizeGroupName(null)).toThrow('non-empty string')
    expect(() => normalizeGroupName(undefined)).toThrow('non-empty string')
    expect(() => normalizeGroupName(42)).toThrow('non-empty string')
  })
})

describe('findGroupNameConflict', () => {
  const groups = [
    { id: 'g1', name: 'Girls Bathroom' },
    { id: 'g2', name: 'Boys Bedroom' },
  ]

  it('finds another group carrying the name', () => {
    expect(findGroupNameConflict(groups, 'g2', 'Girls Bathroom')).toEqual({
      id: 'g1',
      name: 'Girls Bathroom',
    })
  })

  it('ignores the group being renamed (rename to its own name)', () => {
    expect(findGroupNameConflict(groups, 'g1', 'Girls Bathroom')).toBeNull()
  })

  it('returns null when the name is unused', () => {
    expect(findGroupNameConflict(groups, 'g1', 'Laundry Room')).toBeNull()
  })

  it('matches exactly (no case folding), like tidy-groups-create', () => {
    expect(findGroupNameConflict(groups, 'g2', 'girls bathroom')).toBeNull()
  })
})
