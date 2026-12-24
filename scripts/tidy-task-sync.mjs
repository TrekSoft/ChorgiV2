// Add/update or delete ONE daily-recurring chore inside a tidy chore group —
// Sarah's app calls this whenever a tidy task is added, edited, or removed
// in a room; the room's tidy group id comes from tidy-groups-create.
//
//   TIDY_TASK_JSON='<json>' node scripts/tidy-task-sync.mjs [familyId] [--dry-run]
//
// Payload (upsert):
//   { "groupId": "<id>", "action": "upsert", "choreId": "<id, optional>",
//     "chore": { "name": "Wipe sink",
//                "assigneeChildIds": ["<childId or __parent_<uid>>"],  // assigned, or
//                "claimableEligibleChildIds": ["<childId>"],           // claimable, or
//                "unassigned": true,                                    // assigned to nobody
//                "timePeriodId": "<id from sync-pack-get, optional>",
//                "photoUrl": "https://… (optional)" } }
// Exactly one assignment shape per chore (see sync-assignment.mjs).
// Payload (delete):
//   { "groupId": "<id>", "action": "delete", "choreId": "<id>" }
//
// Upserted chores are daily-recurring (recurrence { type: 'daily' }) members
// of the group. A provided choreId is used as the document id (created when
// missing), which makes retries idempotent. Result: { choreId, action }.

import { randomUUID } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { db } from './bible-db.mjs'
import {
  parseEnvJson,
  parseArgs,
  resolveFamilyId,
  loadChildIds,
  loadParentIds,
  loadFamily,
  effectiveTimePeriods,
  assignmentFields,
  failUsage,
  failRun,
} from './sync-helpers.mjs'

const payload = parseEnvJson('TIDY_TASK_JSON')
const { dryRun, familyIdArg } = parseArgs(process.argv)

if (!payload || typeof payload.groupId !== 'string' || payload.groupId === '') {
  failUsage('Payload needs a "groupId".')
}
if (payload.action !== 'upsert' && payload.action !== 'delete') {
  failUsage('Payload "action" must be "upsert" or "delete".')
}
if (payload.action === 'delete' && (typeof payload.choreId !== 'string' || payload.choreId === '')) {
  failUsage('Delete needs a "choreId".')
}
if (payload.action === 'upsert') {
  const chore = payload.chore
  if (!chore || typeof chore.name !== 'string' || chore.name.trim() === '') {
    failUsage('Upsert needs a "chore" with a non-empty "name".')
  }
  if (chore.photoUrl !== undefined && typeof chore.photoUrl !== 'string') {
    failUsage('Chore "photoUrl" must be a string when present.')
  }
  if (chore.timePeriodId !== undefined && chore.timePeriodId !== null && typeof chore.timePeriodId !== 'string') {
    failUsage('Chore "timePeriodId" must be a string or null when present.')
  }
}

const familyId = await resolveFamilyId(familyIdArg)
const groupRef = db.doc(`families/${familyId}/choreGroups/${payload.groupId}`)
const groupSnap = await groupRef.get()
if (!groupSnap.exists) failRun(`No chore group at families/${familyId}/choreGroups/${payload.groupId}`)
if (groupSnap.data().type !== 'tidy') {
  failUsage(`Group ${payload.groupId} is type "${groupSnap.data().type}", not "tidy".`)
}

const choresRef = db.collection(`families/${familyId}/chores`)

if (payload.action === 'delete') {
  const choreRef = choresRef.doc(payload.choreId)
  const choreSnap = await choreRef.get()
  if (!choreSnap.exists) failRun(`No chore ${payload.choreId} to delete.`)
  if (choreSnap.data().groupId !== payload.groupId) {
    failUsage(`Chore ${payload.choreId} does not belong to group ${payload.groupId}.`)
  }
  if (!dryRun) {
    await choreRef.delete()
    const after = await choreRef.get()
    if (after.exists) failRun(`Read-back failed: chore ${payload.choreId} still exists after delete.`)
  }
  console.log(JSON.stringify({ choreId: payload.choreId, action: 'delete', dryRun }))
  process.exit(0)
}

// ── Upsert ───────────────────────────────────────────────────────────────
const childIds = await loadChildIds(familyId)
const parentIds = await loadParentIds(familyId)
const family = await loadFamily(familyId)
const spec = payload.chore
const assignment = assignmentFields(spec, { childIds, parentIds }, `Chore "${spec.name}"`)

let timePeriodId = spec.timePeriodId ?? null
if (timePeriodId !== null) {
  const known = effectiveTimePeriods(family).map((p) => p.id)
  if (!known.includes(timePeriodId)) {
    failUsage(`Chore "${spec.name}": unknown timePeriodId "${timePeriodId}" (ids come from sync-pack-get).`)
  }
}

const choreId = typeof payload.choreId === 'string' && payload.choreId !== '' ? payload.choreId : randomUUID()
const choreRef = choresRef.doc(choreId)
const existingSnap = await choreRef.get()
const existing = existingSnap.exists ? existingSnap.data() : null
if (existing && existing.groupId !== payload.groupId) {
  failUsage(`Chore ${choreId} already belongs to a different group (${existing.groupId}).`)
}

const doc = {
  kind: 'recurring',
  name: spec.name,
  iconName: existing?.iconName ?? null,
  photoURL: spec.photoUrl ?? existing?.photoURL ?? null,
  videoURL: existing?.videoURL ?? null,
  videoThumbURL: existing?.videoThumbURL ?? null,
  assigneeIds: assignment.assigneeIds,
  claimable: assignment.claimable,
  category: existing?.category ?? 'regular',
  groupId: payload.groupId,
  weekly: false,
  noDeadline: false,
  recurrence: { type: 'daily' },
  timeWindow: null,
  timePeriodId,
  date: null,
  bonusCents: existing?.bonusCents ?? 0,
  bonusMaxCents: existing?.bonusMaxCents ?? null,
  active: true,
  updatedAt: FieldValue.serverTimestamp(),
  ...(existing ? {} : { createdAt: FieldValue.serverTimestamp() }),
}

if (!dryRun) {
  await choreRef.set(doc, { merge: true })
  const after = await choreRef.get()
  if (!after.exists || after.data().groupId !== payload.groupId || after.data().name !== spec.name) {
    failRun(`Read-back failed for chore ${choreId}.`)
  }
}

console.log(JSON.stringify({ choreId, action: 'upsert', dryRun }))
