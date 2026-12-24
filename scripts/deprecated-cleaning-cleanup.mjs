// Export — and optionally delete — the deprecated cleaning system's data
// for one family: families/<familyId>/rooms, families/<familyId>/tasks and
// families/<familyId>/cleaningDays. The app no longer reads these
// collections (cleaning moved to chore groups synced from Sarah's app).
//
//   node scripts/deprecated-cleaning-cleanup.mjs <familyId>            # export JSON to stdout
//   node scripts/deprecated-cleaning-cleanup.mjs <familyId> --delete   # delete all docs, print counts
//
// Export first and save the JSON; only run --delete once the export is
// safely stored. --delete verifies by reading the collections back empty.

import { writeSync } from 'node:fs'
import { db } from './bible-db.mjs'
import { plain, deleteRefs, failRun } from './sync-helpers.mjs'

const args = process.argv.slice(2)
const doDelete = args.includes('--delete')
const familyId = args.find((a) => !a.startsWith('--'))
if (!familyId) {
  console.error('Usage: node scripts/deprecated-cleaning-cleanup.mjs <familyId> [--delete]')
  process.exit(2)
}

const COLLECTIONS = ['rooms', 'tasks', 'cleaningDays']

async function readAll(name) {
  const snap = await db.collection(`families/${familyId}/${name}`).get()
  return snap.docs.map((d) => ({ id: d.id, ...plain(d.data()) }))
}

if (!doDelete) {
  const out = { familyId, exportedAt: new Date().toISOString() }
  for (const name of COLLECTIONS) out[name] = await readAll(name)
  // Synchronous write in a loop: console.log + process.exit truncates piped
  // stdout, and a single writeSync to a pipe can return short at the 64 KB
  // pipe capacity — this export is larger than that, so write until done.
  const buf = Buffer.from(JSON.stringify(out, null, 2) + '\n')
  let off = 0
  while (off < buf.length) off += writeSync(1, buf, off, buf.length - off)
  process.exit(0)
}

const counts = {}
const refs = []
for (const name of COLLECTIONS) {
  const snap = await db.collection(`families/${familyId}/${name}`).get()
  counts[name] = snap.size
  for (const doc of snap.docs) refs.push(doc.ref)
}
await deleteRefs(refs)
for (const name of COLLECTIONS) {
  const snap = await db.collection(`families/${familyId}/${name}`).get()
  if (snap.size !== 0) failRun(`Read-back failed: families/${familyId}/${name} still has ${snap.size} docs after delete.`)
}
console.log(JSON.stringify({ familyId, deleted: counts }, null, 2))
