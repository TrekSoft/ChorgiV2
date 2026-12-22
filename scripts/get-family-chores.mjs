// Print a family's children and their assigned chores from Firestore as
// JSON. Read-only counterpart of the cleaning-config read path: children
// live in families/<id>/children, assigned chores in families/<id>/chores,
// and the family's time periods / week start on the family document itself.
//
// Run:  node scripts/get-family-chores.mjs <familyId>
//
// Output shape:
//   { familyId, weekStartsOn, timePeriods,
//     children: [ { id, name, order, ... } ],
//     chores:   [ { id, ... } ],
//     tasks:    [ { id, ... } ],   // cleaning tasks (may carry assigneeId)
//     rooms:    [ { id, name, order } ] }

import { db } from './bible-db.mjs'

const familyId = process.argv[2]
if (!familyId) {
  console.error('Usage: node scripts/get-family-chores.mjs <familyId>')
  process.exit(1)
}

function plain(value) {
  if (value && typeof value.toDate === 'function') return value.toDate().toISOString()
  if (Array.isArray(value)) return value.map(plain)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]))
  }
  return value ?? null
}

const familyRef = db.doc(`families/${familyId}`)
const familySnap = await familyRef.get()
if (!familySnap.exists) {
  console.error(`No family document at families/${familyId}`)
  process.exit(1)
}
const family = familySnap.data()

const [childrenSnap, choresSnap, tasksSnap, roomsSnap] = await Promise.all([
  familyRef.collection('children').get(),
  familyRef.collection('chores').get(),
  familyRef.collection('tasks').get(),
  familyRef.collection('rooms').get(),
])

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0)

console.log(
  JSON.stringify(
    {
      familyId,
      weekStartsOn: family.weekStartsOn ?? null,
      timePeriods: plain(family.timePeriods ?? []),
      children: childrenSnap.docs.map((d) => ({ id: d.id, ...plain(d.data()) })).sort(byOrder),
      chores: choresSnap.docs.map((d) => ({ id: d.id, ...plain(d.data()) })).sort(byOrder),
      tasks: tasksSnap.docs.map((d) => ({ id: d.id, ...plain(d.data()) })).sort(byOrder),
      rooms: roomsSnap.docs.map((d) => ({ id: d.id, ...plain(d.data()) })).sort(byOrder),
    },
    null,
    2,
  ),
)
