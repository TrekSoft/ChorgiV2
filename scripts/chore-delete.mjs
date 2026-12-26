// Delete ONE chore by id — any chore, in any group (or ungrouped), of any
// type. The generic counterpart of tidy-task-sync's delete (which only
// covers tidy-group members and needs the groupId in the payload); new
// callers should prefer this one.
//
//   CHORE_ID=<id> node scripts/chore-delete.mjs [familyId] [--dry-run]
//
// Result: { choreId, name, groupId, deleted: true, dryRun } — name/groupId
// are the chore's values just before deletion, for the caller's records.
// Fails (exit 1) when the chore does not exist; read-back verifies the
// delete, exactly as tidy-task-sync does.

import { db } from './bible-db.mjs'
import { parseArgs, resolveFamilyId, failUsage, failRun } from './sync-helpers.mjs'

const { dryRun, familyIdArg } = parseArgs(process.argv)
const choreId = process.env.CHORE_ID
if (!choreId) failUsage('Usage: CHORE_ID=<id> node scripts/chore-delete.mjs [familyId] [--dry-run]')

const familyId = await resolveFamilyId(familyIdArg)
const choreRef = db.doc(`families/${familyId}/chores/${choreId}`)
const snap = await choreRef.get()
if (!snap.exists) failRun(`No chore ${choreId} to delete.`)
const { name = null, groupId = null } = snap.data()

if (!dryRun) {
  await choreRef.delete()
  const after = await choreRef.get()
  if (after.exists) failRun(`Read-back failed: chore ${choreId} still exists after delete.`)
}

console.log(JSON.stringify({ choreId, name, groupId, deleted: true, dryRun }))
