// Unit tests for the sync payload assignment contract (sync-assignment.mjs):
// parent-id direct assignment, the explicit unassigned shape, and the
// exactly-one-shape rule. Pure validation only — no Firestore involved.

import { describe, it, expect } from 'vitest'
import { resolveAssignment, parentAssigneeId, isParentAssigneeId } from './sync-assignment.mjs'

const CHILD_A = 'child-a'
const CHILD_B = 'child-b'
const MOM = parentAssigneeId('uid-mom')
const DAD = parentAssigneeId('uid-dad')

const validIds = {
  childIds: new Set([CHILD_A, CHILD_B]),
  parentIds: new Set([MOM, DAD]),
}
const L = 'Chore "Test"'
const resolve = (spec) => resolveAssignment(spec, validIds, L)

describe('parentAssigneeId', () => {
  it('prefixes the uid the way the app does', () => {
    expect(parentAssigneeId('abc123')).toBe('__parent_abc123')
    expect(isParentAssigneeId('__parent_abc123')).toBe(true)
    expect(isParentAssigneeId(CHILD_A)).toBe(false)
  })
})

describe('direct assignment (assigneeChildIds)', () => {
  it('assigns children directly', () => {
    expect(resolve({ assigneeChildIds: [CHILD_A, CHILD_B] })).toEqual({
      assigneeIds: [CHILD_A, CHILD_B],
      claimable: false,
    })
  })

  it('assigns a parent directly', () => {
    expect(resolve({ assigneeChildIds: [MOM] })).toEqual({
      assigneeIds: [MOM],
      claimable: false,
    })
  })

  it('mixes children and parents in one list', () => {
    expect(resolve({ assigneeChildIds: [CHILD_A, DAD] })).toEqual({
      assigneeIds: [CHILD_A, DAD],
      claimable: false,
    })
  })

  it('rejects an unknown child id', () => {
    expect(() => resolve({ assigneeChildIds: ['nobody'] })).toThrow(/unknown child id/)
  })

  it('rejects a well-formed but unknown parent id', () => {
    expect(() => resolve({ assigneeChildIds: [parentAssigneeId('uid-stranger')] })).toThrow(/unknown parent id/)
  })

  it('rejects an empty list', () => {
    expect(() => resolve({ assigneeChildIds: [] })).toThrow(/must not be empty/)
  })
})

describe('claimable (claimableEligibleChildIds)', () => {
  it('marks the listed children as the eligibility set', () => {
    expect(resolve({ claimableEligibleChildIds: [CHILD_B] })).toEqual({
      assigneeIds: [CHILD_B],
      claimable: true,
    })
  })

  it('rejects parent ids — parents cannot be claimable-eligible', () => {
    expect(() => resolve({ claimableEligibleChildIds: [MOM] })).toThrow(/cannot be claimable-eligible/)
  })

  it('rejects an empty list', () => {
    expect(() => resolve({ claimableEligibleChildIds: [] })).toThrow(/must not be empty/)
  })
})

describe('unassigned shape', () => {
  it('stores as assigned to nobody and NOT claimable', () => {
    expect(resolve({ unassigned: true })).toEqual({ assigneeIds: [], claimable: false })
  })

  it('rejects unassigned values other than true', () => {
    expect(() => resolve({ unassigned: false })).toThrow(/must be true when present/)
    expect(() => resolve({ unassigned: 'yes' })).toThrow(/must be true when present/)
  })
})

describe('exactly one shape', () => {
  it('rejects a chore with no assignment shape', () => {
    expect(() => resolve({})).toThrow(/exactly one of/)
    expect(() => resolve({ name: 'No assignment at all' })).toThrow(/exactly one of/)
  })

  it('rejects assigned + claimable together', () => {
    expect(() => resolve({ assigneeChildIds: [CHILD_A], claimableEligibleChildIds: [CHILD_A] })).toThrow(/exactly one of/)
  })

  it('rejects unassigned combined with an id list', () => {
    expect(() => resolve({ unassigned: true, assigneeChildIds: [MOM] })).toThrow(/exactly one of/)
    expect(() => resolve({ unassigned: true, claimableEligibleChildIds: [CHILD_A] })).toThrow(/exactly one of/)
  })
})
