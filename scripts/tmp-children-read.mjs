// THROWAWAY (tmp branch only): print child id/name/birthdate for one family.
import { db } from './bible-db.mjs'
const familyId = process.argv[2]
if (!familyId) { console.error('usage: node tmp-children-read.mjs <familyId>'); process.exit(2) }
const snap = await db.collection(`families/${familyId}/children`).get()
const rows = snap.docs.map((d) => ({ id: d.id, name: d.data().name ?? null, birthdate: d.data().birthdate ?? null }))
console.log(JSON.stringify(rows, null, 2))
