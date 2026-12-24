// List one person's Chorgi tasks for one day — the read path behind
// Sarah's app asking "what does this child have on Thursday?" without
// opening the app. Works for a child id or a parent assignee id
// ("__parent_<uid>", e.g. Sarah querying her own tasks) — both are just
// assignee ids from sync-pack-get.
//
//   CHILD_TASKS_CHILD_ID='<childId|__parent_uid>' CHILD_TASKS_DATE='yyyy-MM-dd' \
//     node scripts/child-tasks-get.mjs [familyId]
//
// The date is a calendar date in the family's timezone (America/New_York;
// the workflow pins TZ so weekday/day-of-month patterns resolve against
// that calendar). The result is everything the person sees for the date:
// directly assigned chores occurring that day, plus claimable chores they
// are eligible for occurring that day — each flagged with its assignment
// shape and its completion/claim state. Occurrence and visibility mirror
// the app exactly (see child-tasks.mjs).
//
// Result:
//   { familyId, childId, childName, date,
//     tasks: [ { choreId, name, assignment: "assigned"|"claimable",
//                category: "regular"|"hygiene",
//                group: { id, name, type: "tidy"|"clean" } | null,
//                timePeriodId, timePeriod, timeWindow,
//                completed, completedByChildId?, claimedByChildId? } ] }

import { db } from './bible-db.mjs'
import {
  parseArgs,
  resolveFamilyId,
  loadFamily,
  effectiveTimePeriods,
  failUsage,
  failRun,
  plain,
} from './sync-helpers.mjs'
import { isParentAssigneeId } from './sync-assignment.mjs'
import { buildChildTasks, statusDocIds } from './child-tasks.mjs'

const childId = process.env.CHILD_TASKS_CHILD_ID
const dateStr = process.env.CHILD_TASKS_DATE
if (!childId || !dateStr) {
  failUsage(
    'Usage: CHILD_TASKS_CHILD_ID=<id> CHILD_TASKS_DATE=<yyyy-MM-dd> node scripts/child-tasks-get.mjs [familyId]',
  )
}
if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
  failUsage(`Date "${dateStr}" is not in yyyy-MM-dd form.`)
}
const [year, month, day] = dateStr.split('-').map(Number)
const date = new Date(year, month - 1, day) // local midnight, process timezone
if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
  failUsage(`Date "${dateStr}" is not a real calendar date.`)
}

const { familyIdArg } = parseArgs(process.argv)
const familyId = await resolveFamilyId(familyIdArg)
const family = await loadFamily(familyId)
const weekStartsOn = family.weekStartsOn === 1 ? 1 : 0
const periods = effectiveTimePeriods(family)

// Resolve the person: a child doc id, or a parent's member uid behind the
// "__parent_" prefix. Anything else is a bad id (exit 2, like a malformed
// payload — the caller fixes it from sync-pack-get).
let childName
if (isParentAssigneeId(childId)) {
  const uid = childId.slice('__parent_'.length)
  const memberSnap = await db.doc(`families/${familyId}/members/${uid}`).get()
  if (!memberSnap.exists) {
    failUsage(`Unknown parent id "${childId}" for this family (ids come from sync-pack-get).`)
  }
  childName = memberSnap.data().name
} else {
  const childSnap = await db.doc(`families/${familyId}/children/${childId}`).get()
  if (!childSnap.exists) {
    failUsage(`Unknown child id "${childId}" for this family (ids come from sync-pack-get).`)
  }
  childName = childSnap.data().name
}

const [choresSnap, groupsSnap] = await Promise.all([
  db.collection(`families/${familyId}/chores`).get(),
  db.collection(`families/${familyId}/choreGroups`).get(),
])
const chores = choresSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
const groupsById = new Map(groupsSnap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]))

// Probe exactly the completion/claim docs these chores could have written
// for this occurrence — the same doc ids completion-status-get.mjs probes.
const { completionIds, claimIds } = statusDocIds(chores, childId, date, weekStartsOn)

async function fetchDocs(collectionName, ids) {
  const found = new Map()
  for (let i = 0; i < ids.length; i += 200) {
    const refs = ids.slice(i, i + 200).map((id) => db.doc(`families/${familyId}/${collectionName}/${id}`))
    if (refs.length === 0) continue
    const snaps = await db.getAll(...refs)
    for (const snap of snaps) {
      if (!snap.exists) continue
      const data = snap.data()
      found.set(snap.id, {
        ...data,
        completedAt: data.completedAt?.toDate ? data.completedAt.toDate() : (data.completedAt ?? null),
      })
    }
  }
  return found
}

const [completions, claims] = await Promise.all([
  fetchDocs('completions', completionIds),
  fetchDocs('claims', claimIds),
])

const tasks = buildChildTasks({
  chores,
  groupsById,
  periods,
  personId: childId,
  date,
  dateStr,
  weekStartsOn,
  completions,
  claims,
})

console.log(JSON.stringify(plain({ familyId, childId, childName, date: dateStr, tasks }), null, 2))
