// Read completion status for a list of chores on one date — the read path
// behind Sarah's Muse's nightly job, which marks the day's synced cleaning
// tasks done on her side for whichever chores the kids completed in Chorgi.
//
//   COMPLETION_STATUS_JSON='<json>' node scripts/completion-status-get.mjs [familyId]
//
// Payload:  { "date": "yyyy-MM-dd", "choreIds": ["<choreId>", ...] }
// Result:   [ { "choreId": "<id>", "completed": true,
//               "completedByChildId": "<childId>",
//               "claimedByChildId": "<childId>" }, ... ]
// (completedByChildId / claimedByChildId are present only when known.)
//
// How status is found (mirrors the app): assigned chores record a doc in
// families/<id>/completions whose id is `<periodKey>_<choreId>_<childId>`,
// where periodKey is the date itself, the family's week key for weekly
// chores, or 'anytime' for no-deadline one-offs (see periodKeyFor in
// src/lib/recurrence.ts). Claimable chores instead record a doc in
// families/<id>/claims keyed `<claimKey>_<choreId>` whose body carries
// childId and completed. Both collections are probed.

import { format, startOfWeek, parseISO } from 'date-fns'
import { db } from './bible-db.mjs'
import {
  parseEnvJson,
  parseArgs,
  resolveFamilyId,
  loadFamily,
  failUsage,
} from './sync-helpers.mjs'

const DATE_FORMAT = 'yyyy-MM-dd'
const WEEK_KEY_FORMAT = "yyyy-'W'ww"

const payload = parseEnvJson('COMPLETION_STATUS_JSON')
const { familyIdArg } = parseArgs(process.argv)

if (!payload || typeof payload.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(payload.date)) {
  failUsage('Payload needs a "date" in yyyy-MM-dd form.')
}
if (!Array.isArray(payload.choreIds) || payload.choreIds.length === 0) {
  failUsage('Payload needs a non-empty "choreIds" array.')
}
for (const id of payload.choreIds) {
  if (typeof id !== 'string' || id === '') failUsage('Every choreId must be a non-empty string.')
}

const familyId = await resolveFamilyId(familyIdArg)
const family = await loadFamily(familyId)
const weekStartsOn = family.weekStartsOn === 1 ? 1 : 0
const date = parseISO(payload.date)

const childrenSnap = await db.collection(`families/${familyId}/children`).get()
const childIds = childrenSnap.docs.map((d) => d.id)
const membersSnap = await db.collection(`families/${familyId}/members`).get()
const parentIds = membersSnap.docs.map((d) => `__parent_${d.id}`)
const completerIds = [...childIds, ...parentIds]

function periodKeyFor(chore) {
  if (chore.kind === 'recurring' && chore.weekly) {
    return format(startOfWeek(date, { weekStartsOn }), WEEK_KEY_FORMAT, { weekStartsOn })
  }
  if (chore.kind === 'oneoff' && chore.noDeadline) return 'anytime'
  return format(date, DATE_FORMAT)
}

function claimKeyFor(chore) {
  if (chore.kind === 'oneoff' && chore.noDeadline) return 'anytime'
  if (chore.kind === 'recurring' && chore.weekly) {
    return format(startOfWeek(date, { weekStartsOn }), WEEK_KEY_FORMAT, { weekStartsOn })
  }
  return format(date, DATE_FORMAT)
}

const choresRef = db.collection(`families/${familyId}/chores`)
const completionsRef = db.collection(`families/${familyId}/completions`)
const claimsRef = db.collection(`families/${familyId}/claims`)

const results = []
for (const choreId of payload.choreIds) {
  const choreSnap = await choresRef.doc(choreId).get()
  if (!choreSnap.exists) {
    results.push({ choreId, completed: false, error: 'chore not found' })
    continue
  }
  const chore = choreSnap.data()
  const result = { choreId, completed: false }

  // Claims path (claimable chores): one doc per occurrence, body has the ids.
  const claimSnap = await claimsRef.doc(`${claimKeyFor(chore)}_${choreId}`).get()
  if (claimSnap.exists) {
    const claim = claimSnap.data()
    result.claimedByChildId = claim.childId
    if (claim.completed) {
      result.completed = true
      result.completedByChildId = claim.childId
    }
  }

  // Completions path (directly assigned chores): probe one doc per completer.
  if (!result.completed) {
    const periodKey = periodKeyFor(chore)
    for (const completerId of completerIds) {
      const snap = await completionsRef.doc(`${periodKey}_${choreId}_${completerId}`).get()
      if (snap.exists) {
        result.completed = true
        result.completedByChildId = completerId
        break
      }
    }
  }

  results.push(result)
}

console.log(JSON.stringify(results, null, 2))
