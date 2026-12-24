// Print the sync pack for a family: the child ids, parent ids, and
// time-period ids that Sarah's app keys everything by (assignees,
// eligibility sets, tidy time slots). Sarah's Muse re-requests this
// whenever the family changes (e.g. a new child is added in Chorgi).
//
//   node scripts/sync-pack-get.mjs [familyId]
//
// Output:
//   { familyId,
//     children:    [ { id, name } ],                  // sorted by the app's order
//     parents:     [ { id, name } ],                  // id is "__parent_<uid>", sorted by name
//     timePeriods: [ { id, name, start, end } ] }     // 'name' is the period's label
//
// Parents are the family's members (the account-holding adults); a parent
// id may appear in a chore's direct-assignment list, never in a claimable
// eligibility set. Time periods come from the family document; when the
// family has none stored, the app's defaults apply (see sync-helpers
// DEFAULT_TIME_PERIODS).

import { db } from './bible-db.mjs'
import { parseArgs, resolveFamilyId, loadFamily, loadParents, effectiveTimePeriods, plain } from './sync-helpers.mjs'

const { familyIdArg } = parseArgs(process.argv)
const familyId = await resolveFamilyId(familyIdArg)
const family = await loadFamily(familyId)

const childrenSnap = await db.collection(`families/${familyId}/children`).get()
const children = childrenSnap.docs
  .map((d) => ({ id: d.id, name: d.data().name, order: d.data().order ?? 0 }))
  .sort((a, b) => a.order - b.order)
  .map(({ id, name }) => ({ id, name }))

const parents = await loadParents(familyId)

const timePeriods = effectiveTimePeriods(family).map((p) => ({
  id: p.id,
  name: p.label,
  start: p.start,
  end: p.end,
}))

console.log(JSON.stringify(plain({ familyId, children, parents, timePeriods }), null, 2))
