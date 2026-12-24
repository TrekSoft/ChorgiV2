// Replace a family's clean-type chore groups with a fresh set for one day —
// the write path behind Sarah's app's "sync cleaning to Chorgi" action.
//
//   SYNC_CLEANING_DAY_JSON='<json>' node scripts/sync-cleaning-day.mjs [familyId] [--dry-run]
//
// Payload:
//   { "date": "yyyy-MM-dd",
//     "groups": [ { "name": "Girls Bathroom",
//                   "chores": [ { "name": "Scrub tub",
//                                 "assigneeChildIds": ["<childId>"] },
//                               { "name": "Wipe mirrors",
//                                 "claimableEligibleChildIds": ["<childId>", ...],
//                                 "photoUrl": "https://…" },
//                               { "name": "Restock towels",
//                                 "unassigned": true } ] } ] }
//
// Each chore carries exactly one assignment shape (see sync-assignment.mjs):
// assigneeChildIds (directly assigned; child ids and/or parent ids
// "__parent_<uid>"), claimableEligibleChildIds (claimable by exactly those
// children), or "unassigned": true (assigned to nobody).
//
// Behavior is destructive-replace: ALL existing clean-type chore groups and
// every chore in them are deleted first (clean groups are ephemeral per-day
// objects; nothing from a prior sync is kept), then the payload's groups and
// one-off chores are created fresh for `date`, with no time slot (Anytime).
//
// Result JSON on stdout:
//   { familyId, date, deletedGroups, deletedChores,
//     groups: { "<group name>": "<groupId>", ... },
//     chores: [ { group, name, choreId }, ... ] }
// The write is verified by reading the created docs back; exits 1 when the
// read-back doesn't match, 2 on malformed input.

import { randomUUID } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { db } from './bible-db.mjs'
import {
  parseEnvJson,
  parseArgs,
  resolveFamilyId,
  loadChildIds,
  loadParentIds,
  assignmentFields,
  deleteRefs,
  failUsage,
  failRun,
} from './sync-helpers.mjs'

const payload = parseEnvJson('SYNC_CLEANING_DAY_JSON')
const { dryRun, familyIdArg } = parseArgs(process.argv)

// ── Validate the payload before touching the database ────────────────────
if (!payload || typeof payload.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(payload.date)) {
  failUsage('Payload needs a "date" in yyyy-MM-dd form.')
}
if (!Array.isArray(payload.groups)) {
  failUsage('Payload needs a "groups" array.')
}
const groupNames = new Set()
for (const group of payload.groups) {
  if (!group || typeof group.name !== 'string' || group.name.trim() === '') {
    failUsage('Every group needs a non-empty "name".')
  }
  if (groupNames.has(group.name)) {
    failUsage(`Duplicate group name "${group.name}" — group names must be unique in one sync.`)
  }
  groupNames.add(group.name)
  if (!Array.isArray(group.chores)) {
    failUsage(`Group "${group.name}" needs a "chores" array.`)
  }
  for (const chore of group.chores) {
    if (!chore || typeof chore.name !== 'string' || chore.name.trim() === '') {
      failUsage(`Group "${group.name}" has a chore with no name.`)
    }
    if (chore.photoUrl !== undefined && typeof chore.photoUrl !== 'string') {
      failUsage(`Chore "${chore.name}": "photoUrl" must be a string when present.`)
    }
  }
}

const familyId = await resolveFamilyId(familyIdArg)
const childIds = await loadChildIds(familyId)
const parentIds = await loadParentIds(familyId)
const validIds = { childIds, parentIds }

// Resolve every chore's assignment up front (validates assignee ids).
const plan = payload.groups.map((group) => ({
  name: group.name,
  chores: group.chores.map((chore) => ({
    name: chore.name,
    photoUrl: chore.photoUrl ?? null,
    ...assignmentFields(chore, validIds, `Chore "${chore.name}"`),
  })),
}))

// ── Find the existing clean groups and their chores ──────────────────────
const groupsRef = db.collection(`families/${familyId}/choreGroups`)
const choresRef = db.collection(`families/${familyId}/chores`)
const oldGroupsSnap = await groupsRef.where('type', '==', 'clean').get()
const oldGroupIds = oldGroupsSnap.docs.map((d) => d.id)
const oldChoreRefs = []
for (let i = 0; i < oldGroupIds.length; i += 30) {
  const chunk = oldGroupIds.slice(i, i + 30)
  if (chunk.length === 0) break
  const snap = await choresRef.where('groupId', 'in', chunk).get()
  for (const doc of snap.docs) oldChoreRefs.push(doc.ref)
}

if (dryRun) {
  console.log(JSON.stringify({
    familyId,
    date: payload.date,
    dryRun: true,
    wouldDeleteGroups: oldGroupIds.length,
    wouldDeleteChores: oldChoreRefs.length,
    wouldCreate: plan.map((g) => ({ name: g.name, chores: g.chores.map((c) => c.name) })),
  }, null, 2))
  process.exit(0)
}

// ── Delete, then create fresh ────────────────────────────────────────────
await deleteRefs([...oldChoreRefs, ...oldGroupsSnap.docs.map((d) => d.ref)])

const createdGroups = {}
const createdChores = []
const batch = db.batch()
for (const group of plan) {
  const groupId = randomUUID()
  createdGroups[group.name] = groupId
  batch.set(groupsRef.doc(groupId), {
    name: group.name,
    type: 'clean',
    active: true,
    order: Object.keys(createdGroups).length - 1,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  })
  for (const chore of group.chores) {
    const choreId = randomUUID()
    createdChores.push({ group: group.name, name: chore.name, choreId })
    batch.set(choresRef.doc(choreId), {
      kind: 'oneoff',
      name: chore.name,
      iconName: null,
      photoURL: chore.photoUrl,
      videoURL: null,
      videoThumbURL: null,
      assigneeIds: chore.assigneeIds,
      claimable: chore.claimable,
      category: 'regular',
      groupId,
      weekly: false,
      noDeadline: false,
      recurrence: null,
      timeWindow: null,
      timePeriodId: null,
      date: payload.date,
      bonusCents: 0,
      bonusMaxCents: null,
      active: true,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    })
  }
}
await batch.commit()

// ── Read back and verify ─────────────────────────────────────────────────
for (const [groupName, groupId] of Object.entries(createdGroups)) {
  const snap = await groupsRef.doc(groupId).get()
  if (!snap.exists || snap.data().name !== groupName || snap.data().type !== 'clean') {
    failRun(`Read-back failed for created group "${groupName}" (${groupId}).`)
  }
  const memberSnap = await choresRef.where('groupId', '==', groupId).get()
  const expected = plan.find((g) => g.name === groupName).chores.length
  if (memberSnap.size !== expected) {
    failRun(`Read-back failed for group "${groupName}": expected ${expected} chores, found ${memberSnap.size}.`)
  }
  for (const doc of memberSnap.docs) {
    if (doc.data().date !== payload.date || doc.data().kind !== 'oneoff') {
      failRun(`Read-back failed: chore ${doc.id} in group "${groupName}" has the wrong date/kind.`)
    }
  }
}

console.log(JSON.stringify({
  familyId,
  date: payload.date,
  deletedGroups: oldGroupIds.length,
  deletedChores: oldChoreRefs.length,
  groups: createdGroups,
  chores: createdChores,
}, null, 2))
