// Idempotently create tidy-type chore groups by name — Sarah's app maps
// each of its rooms to one tidy group in Chorgi, keyed by the returned id.
//
//   TIDY_GROUPS_JSON='<json>' node scripts/tidy-groups-create.mjs [familyId] [--dry-run]
//
// Payload:  { "names": ["Girls Bathroom", "Boys Bedroom", ...] }
// Result:   [ { "name": "Girls Bathroom", "groupId": "<id>", "created": false }, ... ]
//
// A name that already has a tidy group reuses it (no duplicate is created);
// the same name on a clean-type group does not count — tidy groups are
// matched on (type = tidy, name).

import { randomUUID } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { db } from './bible-db.mjs'
import { parseEnvJson, parseArgs, resolveFamilyId, failUsage, failRun } from './sync-helpers.mjs'

const payload = parseEnvJson('TIDY_GROUPS_JSON')
const { dryRun, familyIdArg } = parseArgs(process.argv)

if (!payload || !Array.isArray(payload.names) || payload.names.length === 0) {
  failUsage('Payload needs a non-empty "names" array.')
}
const names = []
for (const name of payload.names) {
  if (typeof name !== 'string' || name.trim() === '') {
    failUsage('Every entry in "names" must be a non-empty string.')
  }
  if (!names.includes(name)) names.push(name)
}

const familyId = await resolveFamilyId(familyIdArg)
const groupsRef = db.collection(`families/${familyId}/choreGroups`)
const existingSnap = await groupsRef.where('type', '==', 'tidy').get()
const byName = new Map(existingSnap.docs.map((d) => [d.data().name, d.id]))

const result = []
const batch = db.batch()
let order = existingSnap.size
for (const name of names) {
  const existing = byName.get(name)
  if (existing) {
    result.push({ name, groupId: existing, created: false })
    continue
  }
  const groupId = randomUUID()
  result.push({ name, groupId, created: !dryRun })
  if (!dryRun) {
    batch.set(groupsRef.doc(groupId), {
      name,
      type: 'tidy',
      active: true,
      order: order++,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    })
  }
}
if (!dryRun) {
  await batch.commit()
  // Read back: every requested name must now resolve to its group id.
  const afterSnap = await groupsRef.where('type', '==', 'tidy').get()
  const afterByName = new Map(afterSnap.docs.map((d) => [d.data().name, d.id]))
  for (const entry of result) {
    if (afterByName.get(entry.name) !== entry.groupId) {
      failRun(`Read-back failed: tidy group "${entry.name}" did not resolve to ${entry.groupId}.`)
    }
  }
}

console.log(JSON.stringify(result, null, 2))
