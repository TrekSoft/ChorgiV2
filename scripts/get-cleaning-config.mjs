// Print the cleaning configuration (rooms and their cleaning tasks) from
// Firestore as JSON. This is the read path for the cleaning config, the
// counterpart of set-cleaning-config.mjs — together they give the Cleaning
// tab the same scripted read/update access the Bible content has, now that
// both live in the database. The app itself reads the same collections live
// via onSnapshot (src/composables/useCleaning.ts, useTasks.ts).
//
// Run:  node scripts/get-cleaning-config.mjs [familyId]
//
// With no familyId, prints every family's config. Output shape:
//   { families: [ { familyId, children: [names],
//                   rooms: [ { id, name, order,
//                              categories: { tidy: [task], clean: [task], deep: [task] } } ] } ] }
// Each task entry is the full task document (id included), so a before/after
// diff shows exactly what a write changed.

import { db } from './bible-db.mjs'

const CATEGORIES = ['tidy', 'clean', 'deep']
const familyIdArg = process.argv[2]

async function familyConfig(familyRef) {
  const [childrenSnap, roomsSnap, tasksSnap] = await Promise.all([
    familyRef.collection('children').get(),
    familyRef.collection('rooms').get(),
    familyRef.collection('tasks').get(),
  ])
  const tasks = tasksSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((t) => t.kind === 'cleaning')
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const rooms = roomsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((room) => {
      const categories = {}
      for (const category of CATEGORIES) {
        categories[category] = tasks.filter(
          (t) => t.roomId === room.id && (t.category ?? 'tidy') === category,
        )
      }
      return { id: room.id, name: room.name, order: room.order ?? 0, categories }
    })
  return {
    familyId: familyRef.id,
    children: childrenSnap.docs.map((d) => d.data().name).filter(Boolean),
    rooms,
  }
}

const familyRefs = familyIdArg
  ? [db.doc(`families/${familyIdArg}`)]
  : await db.collection('families').listDocuments()

const families = []
for (const familyRef of familyRefs) {
  families.push(await familyConfig(familyRef))
}
console.log(JSON.stringify({ families }, null, 2))
