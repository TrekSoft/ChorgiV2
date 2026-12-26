// Pure duplicate detection — no I/O, so it can be unit-tested
// (scripts/chore-duplicates.test.mjs). The pattern behind both 2026-12-26
// duplicate cleanups: within one group, chores sharing the same name, the
// same assignee set, and the same timePeriodId (a create that fired more
// than once, with the caller's app recording only one of the ids).
//
// Scope is GROUPED chores only: ungrouped chores repeat legitimately as
// separate dated instances (a dozen ungrouped "Socks" chores are a dozen
// days of laundry, not duplicates), so they are never flagged.

/**
 * Takes chore summaries ({ id, name, groupId, groupName, type,
 * assigneeIds, assignees, timePeriodId, createdAt, updatedAt, active } —
 * the shape chore-ops.mjs produces) and returns the sets with 2+ members:
 * { groupId, groupName, type, name, assigneeIds, assignees, timePeriodId,
 * count, chores: [{ id, createdAt, updatedAt, active }] }. Members are
 * oldest first; sets are ordered by group name, then chore name.
 */
export function findDuplicateSets(summaries) {
  const byKey = new Map()
  for (const s of summaries) {
    if (s.groupId == null) continue
    const key = [s.groupId ?? '', s.name ?? '', [...s.assigneeIds].sort().join(','), s.timePeriodId ?? ''].join('')
    if (!byKey.has(key)) byKey.set(key, [])
    byKey.get(key).push(s)
  }
  const sets = []
  for (const members of byKey.values()) {
    if (members.length < 2) continue
    members.sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')))
    const first = members[0]
    sets.push({
      groupId: first.groupId,
      groupName: first.groupName,
      type: first.type,
      name: first.name,
      assigneeIds: first.assigneeIds,
      assignees: first.assignees,
      timePeriodId: first.timePeriodId,
      count: members.length,
      chores: members.map((m) => ({ id: m.id, createdAt: m.createdAt, updatedAt: m.updatedAt, active: m.active })),
    })
  }
  sets.sort(
    (a, b) =>
      String(a.groupName ?? '').localeCompare(String(b.groupName ?? '')) || String(a.name ?? '').localeCompare(String(b.name ?? '')),
  )
  return sets
}
