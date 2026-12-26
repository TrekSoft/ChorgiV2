// Fetch ONE chore's full record by id — the generic single-chore read.
//
//   CHORE_ID=<id> node scripts/chore-get.mjs [familyId]
//
// Result when found:     { familyId, found: true, chore: <summary>, record: <full chore doc> }
// Result when missing:   { familyId, found: false, choreId } — a successful
// run, mirroring completion-status-get's per-item "chore not found" style,
// so callers can branch on the JSON instead of on run failure.

import { db } from './bible-db.mjs'
import { parseArgs, resolveFamilyId, plain, failUsage } from './sync-helpers.mjs'
import { loadGroupMap, loadPeopleNames, summarizeChore } from './chore-ops.mjs'

const { familyIdArg } = parseArgs(process.argv)
const choreId = process.env.CHORE_ID
if (!choreId) failUsage('Usage: CHORE_ID=<id> node scripts/chore-get.mjs [familyId]')

const familyId = await resolveFamilyId(familyIdArg)
const snap = await db.doc(`families/${familyId}/chores/${choreId}`).get()
if (!snap.exists) {
  console.log(JSON.stringify({ familyId, found: false, choreId }))
  process.exit(0)
}

const [groupMap, peopleNames] = await Promise.all([loadGroupMap(familyId), loadPeopleNames(familyId)])
const data = snap.data()
console.log(
  JSON.stringify({
    familyId,
    found: true,
    chore: summarizeChore(snap.id, data, groupMap, peopleNames),
    record: plain(data),
  }),
)
