// Shared read-side helpers for the generic chore actions (chores-query,
// chore-get, chores-find-duplicates) — the parameterized surface Eva
// dispatches directly instead of relaying one-off checks through us.
//
// A chore's "type" is its group's type ("tidy" | "clean"); an ungrouped
// chore has type null. Summaries are the stable shape every read action
// returns: ids plus resolved group/assignee names, so a caller never has
// to join against the sync pack just to read a list.

import { db } from './bible-db.mjs'
import { plain, loadParents } from './sync-helpers.mjs'

export { findDuplicateSets } from './chore-duplicates.mjs'

/** Map of groupId -> { id, name, type } for the family's chore groups. */
export async function loadGroupMap(familyId) {
  const snap = await db.collection(`families/${familyId}/choreGroups`).get()
  return new Map(snap.docs.map((d) => [d.id, { id: d.id, name: d.data().name ?? null, type: d.data().type ?? null }]))
}

/** Map of assignee id -> display name, covering children and parents. */
export async function loadPeopleNames(familyId) {
  const names = new Map()
  const childrenSnap = await db.collection(`families/${familyId}/children`).get()
  for (const d of childrenSnap.docs) names.set(d.id, d.data().name ?? null)
  for (const p of await loadParents(familyId)) names.set(p.id, p.name ?? null)
  return names
}

/** The stable summary shape for one chore document. */
export function summarizeChore(id, data, groupMap, peopleNames) {
  const group = data.groupId ? groupMap.get(data.groupId) ?? null : null
  const assigneeIds = Array.isArray(data.assigneeIds) ? data.assigneeIds : []
  return {
    id,
    name: data.name ?? null,
    groupId: data.groupId ?? null,
    groupName: group?.name ?? null,
    type: group?.type ?? null,
    assigneeIds,
    assignees: assigneeIds.map((a) => ({ id: a, name: peopleNames.get(a) ?? null })),
    claimable: data.claimable ?? false,
    timePeriodId: data.timePeriodId ?? null,
    active: data.active ?? null,
    createdAt: plain(data.createdAt ?? null),
    updatedAt: plain(data.updatedAt ?? null),
  }
}

/** Load every chore in the family as summaries (unsorted). */
export async function loadChoreSummaries(familyId) {
  const [snap, groupMap, peopleNames] = await Promise.all([
    db.collection(`families/${familyId}/chores`).get(),
    loadGroupMap(familyId),
    loadPeopleNames(familyId),
  ])
  return snap.docs.map((d) => summarizeChore(d.id, d.data(), groupMap, peopleNames))
}
