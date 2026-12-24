// Print the sync pack for a family: the child ids and time-period ids that
// Sarah's app keys everything by (assignees, eligibility sets, tidy time
// slots). Sarah's Muse re-requests this whenever the family changes
// (e.g. a new child is added in Chorgi).
//
//   node scripts/sync-pack-get.mjs [familyId]
//
// Output:
//   { familyId,
//     children:    [ { id, name } ],                  // sorted by the app's order
//     timePeriods: [ { id, name, start, end } ] }     // 'name' is the period's label
//
// Time periods come from the family document; when the family has none
// stored, the app's defaults apply (see sync-helpers DEFAULT_TIME_PERIODS).

import { db } from './bible-db.mjs'
import { parseArgs, resolveFamilyId, loadFamily, effectiveTimePeriods, plain } from './sync-helpers.mjs'

const { familyIdArg } = parseArgs(process.argv)
const familyId = await resolveFamilyId(familyIdArg)
const family = await loadFamily(familyId)

const childrenSnap = await db.collection(`families/${familyId}/children`).get()
const children = childrenSnap.docs
  .map((d) => ({ id: d.id, name: d.data().name, order: d.data().order ?? 0 }))
  .sort((a, b) => a.order - b.order)
  .map(({ id, name }) => ({ id, name }))

const timePeriods = effectiveTimePeriods(family).map((p) => ({
  id: p.id,
  name: p.label,
  start: p.start,
  end: p.end,
}))

console.log(JSON.stringify(plain({ familyId, children, timePeriods }), null, 2))
