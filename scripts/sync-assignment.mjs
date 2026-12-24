// Pure assignment validation for the Sarah-app sync payloads — no I/O, so
// it can be unit-tested (scripts/sync-assignment.test.mjs). sync-helpers.mjs
// wraps resolveAssignment with the scripts' exit-2-on-bad-input convention.
//
// The contract: every chore carries exactly ONE assignment shape —
//
//   "assigneeChildIds": ["<id>", ...]
//       Direct assignment. Despite the field name (kept from the original
//       contract), an entry may be a child id OR a parent id from the sync
//       pack ("__parent_<uid>"); the two may be mixed. Stored as
//       assigneeIds = the list, claimable = false.
//   "claimableEligibleChildIds": ["<childId>", ...]
//       Claimable; ONLY those children can see and claim the chore. Parent
//       ids are not allowed here — parents don't claim chores. Stored as
//       assigneeIds = the list, claimable = true.
//   "unassigned": true
//       Explicitly assigned to nobody. Stored as assigneeIds = [],
//       claimable = false — the explicit flag is what keeps this from
//       reading as the legacy "empty assignees = claimable by anyone"
//       shape. Never substitute a claimable-all-children list for it.

export const PARENT_ASSIGNEE_PREFIX = '__parent_'

/** The sync-pack parent id for a family member's uid. */
export function parentAssigneeId(uid) {
  return `${PARENT_ASSIGNEE_PREFIX}${uid}`
}

export function isParentAssigneeId(id) {
  return typeof id === 'string' && id.startsWith(PARENT_ASSIGNEE_PREFIX)
}

/**
 * Translate a payload chore's assignment into ChoreDoc fields.
 * `validIds` is { childIds: Set<string>, parentIds: Set<string> } where
 * parentIds holds full "__parent_<uid>" strings. Throws an Error with a
 * caller-ready message on any contract violation.
 */
export function resolveAssignment(spec, validIds, label) {
  const { childIds, parentIds } = validIds
  const hasAssigned = Array.isArray(spec?.assigneeChildIds)
  const hasClaimable = Array.isArray(spec?.claimableEligibleChildIds)
  const hasUnassigned = spec?.unassigned !== undefined
  if (hasUnassigned && spec.unassigned !== true) {
    throw new Error(`${label}: "unassigned" must be true when present.`)
  }
  const shapes = [hasAssigned, hasClaimable, hasUnassigned].filter(Boolean).length
  if (shapes !== 1) {
    throw new Error(
      `${label}: provide exactly one of "assigneeChildIds", "claimableEligibleChildIds", or "unassigned": true.`,
    )
  }
  if (hasUnassigned) {
    return { assigneeIds: [], claimable: false }
  }
  const ids = hasAssigned ? spec.assigneeChildIds : spec.claimableEligibleChildIds
  if (ids.length === 0) {
    throw new Error(`${label}: the id array must not be empty (use "unassigned": true for a chore assigned to nobody).`)
  }
  for (const id of ids) {
    if (typeof id !== 'string') {
      throw new Error(`${label}: every id must be a string.`)
    }
    if (childIds.has(id)) continue
    if (isParentAssigneeId(id)) {
      if (!parentIds.has(id)) {
        throw new Error(`${label}: unknown parent id "${id}" (ids come from sync-pack-get).`)
      }
      if (hasClaimable) {
        throw new Error(`${label}: parent id "${id}" cannot be claimable-eligible — claimable sets list children only; use "assigneeChildIds" to assign a parent directly.`)
      }
      continue
    }
    throw new Error(`${label}: unknown child id "${id}" (ids come from sync-pack-get).`)
  }
  return { assigneeIds: [...ids], claimable: hasClaimable }
}
