// Parameterized chore read — the generic replacement for relayed one-off
// list pulls (e.g. "list every tidy in group X", "diff all tidies against
// my recorded ids"). Any subset of filters may be set; unset filters match
// everything.
//
//   node scripts/chores-query.mjs [familyId]
//   Filters (environment, all optional):
//     CHORE_QUERY_GROUP_ID        only chores in this chore group
//     CHORE_QUERY_ASSIGNEE_ID     only chores whose assigneeIds contain this
//                                 id (child id or "__parent_<uid>")
//     CHORE_QUERY_TYPE            "tidy" | "cleaning" (the group type;
//                                 "clean" also accepted) | "any"
//     CHORE_QUERY_TIME_PERIOD_ID  only chores with this timePeriodId
//     CHORE_QUERY_NAME_CONTAINS   case-insensitive substring of the name
//
// Result: { familyId, filters, count, chores: [summary, ...] } with the
// summary shape from chore-ops.mjs, ordered by group name, name, createdAt.

import { parseArgs, resolveFamilyId, failUsage } from './sync-helpers.mjs'
import { loadChoreSummaries } from './chore-ops.mjs'

const { familyIdArg } = parseArgs(process.argv)

const filters = {
  groupId: process.env.CHORE_QUERY_GROUP_ID || null,
  assigneeId: process.env.CHORE_QUERY_ASSIGNEE_ID || null,
  type: process.env.CHORE_QUERY_TYPE || 'any',
  timePeriodId: process.env.CHORE_QUERY_TIME_PERIOD_ID || null,
  nameContains: process.env.CHORE_QUERY_NAME_CONTAINS || null,
}
if (!['any', 'tidy', 'cleaning', 'clean'].includes(filters.type)) {
  failUsage(`CHORE_QUERY_TYPE must be "tidy", "cleaning", or "any", got "${filters.type}".`)
}
const wantedType = filters.type === 'any' ? null : filters.type === 'tidy' ? 'tidy' : 'clean'

const familyId = await resolveFamilyId(familyIdArg)
const all = await loadChoreSummaries(familyId)

const chores = all
  .filter((c) => !filters.groupId || c.groupId === filters.groupId)
  .filter((c) => !filters.assigneeId || c.assigneeIds.includes(filters.assigneeId))
  .filter((c) => !wantedType || c.type === wantedType)
  .filter((c) => !filters.timePeriodId || c.timePeriodId === filters.timePeriodId)
  .filter((c) => !filters.nameContains || String(c.name ?? '').toLowerCase().includes(filters.nameContains.toLowerCase()))
  .sort(
    (a, b) =>
      String(a.groupName ?? '').localeCompare(String(b.groupName ?? '')) ||
      String(a.name ?? '').localeCompare(String(b.name ?? '')) ||
      String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')),
  )

console.log(JSON.stringify({ familyId, filters, count: chores.length, chores }))
