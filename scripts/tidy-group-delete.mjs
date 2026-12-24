// Delete ONE tidy-type chore group — Sarah's app calls this when a room
// is deleted; the room's tidy group id comes from tidy-groups-create.
//
//   TIDY_GROUP_ID='<id>' node scripts/tidy-group-delete.mjs [familyId] [--dry-run]
//
// The group must exist under the family and be type "tidy". Member chores
// are NEVER deleted: each chore still carrying this groupId is ungrouped
// (groupId set to null — the app's own representation of an ungrouped
// chore) and only then is the group document deleted.
// Result: { groupId, name, ungroupedChores, dryRun } — ungroupedChores is
// how many chores had their groupId cleared (in dry-run, how many would).

import { FieldValue } from 'firebase-admin/firestore'
import { db } from './bible-db.mjs'
import { parseArgs, resolveFamilyId, failUsage, failRun } from './sync-helpers.mjs'

const groupId = process.env.TIDY_GROUP_ID
if (!groupId) {
  failUsage('Usage: TIDY_GROUP_ID=<id> node scripts/tidy-group-delete.mjs [familyId] [--dry-run]')
}

const { dryRun, familyIdArg } = parseArgs(process.argv)
const familyId = await resolveFamilyId(familyIdArg)

const groupRef = db.doc(`families/${familyId}/choreGroups/${groupId}`)
const groupSnap = await groupRef.get()
if (!groupSnap.exists) failRun(`No chore group at families/${familyId}/choreGroups/${groupId}`)
const group = groupSnap.data()
if (group.type !== 'tidy') {
  failUsage(`Group ${groupId} is type "${group.type}", not "tidy".`)
}

const choresRef = db.collection(`families/${familyId}/chores`)
const memberSnap = await choresRef.where('groupId', '==', groupId).get()
const memberRefs = memberSnap.docs.map((d) => d.ref)

if (!dryRun) {
  // Ungroup first, delete the group second: if anything fails midway the
  // group still exists and the run can simply be retried.
  for (let i = 0; i < memberRefs.length; i += 400) {
    const batch = db.batch()
    for (const ref of memberRefs.slice(i, i + 400)) {
      batch.update(ref, { groupId: null, updatedAt: FieldValue.serverTimestamp() })
    }
    await batch.commit()
  }
  await groupRef.delete()

  // Read back: the group is gone, no chore still carries its id, and every
  // cleared chore still exists with a null groupId (ungrouped, not deleted).
  const afterGroup = await groupRef.get()
  if (afterGroup.exists) failRun(`Read-back failed: group ${groupId} still exists after delete.`)
  const stillGrouped = await choresRef.where('groupId', '==', groupId).get()
  if (!stillGrouped.empty) {
    failRun(`Read-back failed: ${stillGrouped.size} chore(s) still carry groupId ${groupId}.`)
  }
  for (let i = 0; i < memberRefs.length; i += 100) {
    const cleared = await db.getAll(...memberRefs.slice(i, i + 100))
    for (const snap of cleared) {
      if (!snap.exists) {
        failRun('Read-back failed: a chore that should have been ungrouped no longer exists.')
      }
      if (snap.data().groupId !== null) {
        failRun(`Read-back failed: chore ${snap.id} still has groupId ${JSON.stringify(snap.data().groupId)}.`)
      }
    }
  }
}

console.log(JSON.stringify({ groupId, name: group.name, ungroupedChores: memberRefs.length, dryRun }, null, 2))
