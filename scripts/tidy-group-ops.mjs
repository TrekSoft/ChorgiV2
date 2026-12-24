// Pure helpers for the tidy-group rename/delete scripts
// (tidy-group-rename.mjs, tidy-group-delete.mjs) — kept free of Firestore
// so the name rules can be unit-tested (see tidy-group-ops.test.mjs).
//
// Tidy group names are load-bearing: tidy-groups-create is idempotent by
// (type = tidy, name) and Sarah's app maps each room to a group by the id
// that name resolves to, so a rename must never land on a name another
// tidy group already carries.

/**
 * Normalize a proposed group name: it must be a string with non-whitespace
 * content. Returns the trimmed name; throws an Error otherwise.
 */
export function normalizeGroupName(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error('Group name must be a non-empty string.')
  }
  return raw.trim()
}

/**
 * Find a tidy group (from `groups`, [{ id, name }]) other than `groupId`
 * that already carries `name` — exact match, mirroring tidy-groups-create.
 * Returns the conflicting group, or null when the name is free.
 */
export function findGroupNameConflict(groups, groupId, name) {
  return groups.find((g) => g.id !== groupId && g.name === name) ?? null
}
