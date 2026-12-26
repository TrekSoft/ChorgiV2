// Find duplicate chores — sets of chores in the same group sharing name,
// assignee set, and timePeriodId (the repeat-submission pattern behind the
// 2026-12-26 duplicate cleanups). Grouped chores only: ungrouped chores
// repeat legitimately as separate dated instances and are never flagged.
// Read-only.
//
//   node scripts/chores-find-duplicates.mjs [familyId]
//   Optional filter (environment):
//     CHORE_DUPLICATES_GROUP_ID   restrict the scan to one chore group
//
// Result: { familyId, groupId: <filter or null>, duplicateSets: [ ... ] }
// Each set: { groupId, groupName, type, name, assigneeIds, assignees,
// timePeriodId, count, chores: [{ id, createdAt, updatedAt, active }] },
// members oldest first — the usual keep candidate is the one the caller's
// app recorded; the rest are delete candidates for chore-delete.

import { parseArgs, resolveFamilyId } from './sync-helpers.mjs'
import { loadChoreSummaries, findDuplicateSets } from './chore-ops.mjs'

const { familyIdArg } = parseArgs(process.argv)
const groupId = process.env.CHORE_DUPLICATES_GROUP_ID || null

const familyId = await resolveFamilyId(familyIdArg)
const all = await loadChoreSummaries(familyId)
const scoped = groupId ? all.filter((c) => c.groupId === groupId) : all

console.log(JSON.stringify({ familyId, groupId, duplicateSets: findDuplicateSets(scoped) }))
