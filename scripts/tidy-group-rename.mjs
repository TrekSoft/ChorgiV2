// Rename ONE tidy-type chore group — Sarah's app calls this when a room
// is renamed; the room's tidy group id comes from tidy-groups-create and
// does not change, only the group's name does.
//
//   TIDY_GROUP_ID='<id>' TIDY_GROUP_NEW_NAME='<name>' \
//     node scripts/tidy-group-rename.mjs [familyId] [--dry-run]
//
// The group must exist under the family and be type "tidy". The new name
// must not collide with another tidy group in the family (tidy groups are
// matched by name in tidy-groups-create, so names stay unique per type).
// Renaming to the group's current name is a no-op success.
// Result: { groupId, oldName, newName, renamed, dryRun }.

import { FieldValue } from 'firebase-admin/firestore'
import { db } from './bible-db.mjs'
import { parseArgs, resolveFamilyId, failUsage, failRun } from './sync-helpers.mjs'
import { normalizeGroupName, findGroupNameConflict } from './tidy-group-ops.mjs'

const groupId = process.env.TIDY_GROUP_ID
if (!groupId) {
  failUsage(
    'Usage: TIDY_GROUP_ID=<id> TIDY_GROUP_NEW_NAME=<name> node scripts/tidy-group-rename.mjs [familyId] [--dry-run]',
  )
}
let newName
try {
  newName = normalizeGroupName(process.env.TIDY_GROUP_NEW_NAME)
} catch (err) {
  failUsage(err.message)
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

const oldName = group.name
let renamed = false
if (newName !== oldName) {
  const tidySnap = await db.collection(`families/${familyId}/choreGroups`).where('type', '==', 'tidy').get()
  const conflict = findGroupNameConflict(
    tidySnap.docs.map((d) => ({ id: d.id, name: d.data().name })),
    groupId,
    newName,
  )
  if (conflict) {
    failUsage(`Another tidy group (${conflict.id}) is already named "${newName}".`)
  }
  if (!dryRun) {
    await groupRef.update({ name: newName, updatedAt: FieldValue.serverTimestamp() })
    const after = await groupRef.get()
    if (!after.exists || after.data().name !== newName) {
      failRun(`Read-back failed: group ${groupId} was not renamed to "${newName}".`)
    }
    renamed = true
  }
}

console.log(JSON.stringify({ groupId, oldName, newName, renamed, dryRun }, null, 2))
