// Update ONE chore in place — any chore, any group, any type. Only the
// fields present in the payload change; everything else is untouched.
// (tidy-task-sync's upsert remains the create path for tidy tasks and
// requires a full chore spec; this is the partial-update path.)
//
//   CHORE_UPDATE_JSON='<json>' node scripts/chore-update.mjs [familyId] [--dry-run]
//
// Payload — "choreId" plus at least one of:
//   { "choreId": "<id>",
//     "name": "New name",                                  // non-empty string
//     "timePeriodId": "<id from sync-pack-get>" | null,    // null clears the period
//     "groupId": "<chore group id>" | null,                // null ungroups the chore
//     "photoUrl": "https://…" | null,                      // null clears the photo
//     "assigneeChildIds": ["<childId or __parent_<uid>>"]  // assignment — exactly
//     // …or "claimableEligibleChildIds": ["<childId>"],   // one of the three
//     // …or "unassigned": true                            // shapes, as always
//   }
//
// Validation mirrors tidy-task-sync: assignment ids must belong to the
// family (sync-assignment.mjs), an unknown timePeriodId is a hard fail,
// and a target group must exist. The write is verified by read-back.
// Result: { choreId, updated: ["name", "timePeriodId", ...], dryRun }.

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

const payload = parseEnvJson('CHORE_UPDATE_JSON')
const { dryRun, familyIdArg } = parseArgs(process.argv)

if (!payload || typeof payload.choreId !== 'string' || payload.choreId === '') {
  failUsage('Payload needs a "choreId".')
}
const hasAssignment =
  payload.assigneeChildIds !== undefined || payload.claimableEligibleChildIds !== undefined || payload.unassigned !== undefined
const updatable = ['name', 'timePeriodId', 'groupId', 'photoUrl'].filter((k) => payload[k] !== undefined)
if (!hasAssignment && updatable.length === 0) {
  failUsage('Payload changes nothing: provide at least one of "name", "timePeriodId", "groupId", "photoUrl", or an assignment shape.')
}
if (payload.name !== undefined && (typeof payload.name !== 'string' || payload.name.trim() === '')) {
  failUsage('"name" must be a non-empty string when present.')
}
if (payload.timePeriodId !== undefined && payload.timePeriodId !== null && typeof payload.timePeriodId !== 'string') {
  failUsage('"timePeriodId" must be a string or null when present.')
}
if (payload.groupId !== undefined && payload.groupId !== null && (typeof payload.groupId !== 'string' || payload.groupId === '')) {
  failUsage('"groupId" must be a non-empty string or null when present.')
}
if (payload.photoUrl !== undefined && payload.photoUrl !== null && typeof payload.photoUrl !== 'string') {
  failUsage('"photoUrl" must be a string or null when present.')
}

const familyId = await resolveFamilyId(familyIdArg)
const choreRef = db.doc(`families/${familyId}/chores/${payload.choreId}`)
const snap = await choreRef.get()
if (!snap.exists) failRun(`No chore ${payload.choreId} to update.`)

const patch = {}
const updated = []

if (payload.name !== undefined) {
  patch.name = payload.name
  updated.push('name')
}
if (payload.photoUrl !== undefined) {
  patch.photoURL = payload.photoUrl
  updated.push('photoUrl')
}
if (payload.timePeriodId !== undefined) {
  if (payload.timePeriodId !== null) {
    const family = await loadFamily(familyId)
    const known = effectiveTimePeriods(family).map((p) => p.id)
    if (!known.includes(payload.timePeriodId)) {
      failUsage(`Unknown timePeriodId "${payload.timePeriodId}" (ids come from sync-pack-get).`)
    }
  }
  patch.timePeriodId = payload.timePeriodId
  patch.timeWindow = null
  updated.push('timePeriodId')
}
if (payload.groupId !== undefined) {
  if (payload.groupId !== null) {
    const groupSnap = await db.doc(`families/${familyId}/choreGroups/${payload.groupId}`).get()
    if (!groupSnap.exists) failUsage(`No chore group ${payload.groupId} in this family.`)
  }
  patch.groupId = payload.groupId
  updated.push('groupId')
}
if (hasAssignment) {
  const childIds = await loadChildIds(familyId)
  const parentIds = await loadParentIds(familyId)
  const assignment = assignmentFields(payload, { childIds, parentIds }, `Chore ${payload.choreId}`)
  patch.assigneeIds = assignment.assigneeIds
  patch.claimable = assignment.claimable
  updated.push('assignment')
}

patch.updatedAt = FieldValue.serverTimestamp()

if (!dryRun) {
  await choreRef.set(patch, { merge: true })
  const after = await choreRef.get()
  if (!after.exists) failRun(`Read-back failed for chore ${payload.choreId}.`)
  const data = after.data()
  if (payload.name !== undefined && data.name !== payload.name) failRun(`Read-back failed: name not updated for ${payload.choreId}.`)
  if (payload.timePeriodId !== undefined && (data.timePeriodId ?? null) !== payload.timePeriodId) {
    failRun(`Read-back failed: timePeriodId not updated for ${payload.choreId}.`)
  }
  if (payload.groupId !== undefined && (data.groupId ?? null) !== payload.groupId) {
    failRun(`Read-back failed: groupId not updated for ${payload.choreId}.`)
  }
}

console.log(JSON.stringify({ choreId: payload.choreId, updated, dryRun }))
