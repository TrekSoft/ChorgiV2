// Set verse counts in Firestore (bibleContent/verseCounts).
// The counts JSON comes from the COUNTS_JSON environment variable:
// a flat map of "<slug>.<chapter>" to the chapter's verse count, e.g.
//   { "1-kings.1": 53, "jeremiah.52": 34 }
//
// Run:  COUNTS_JSON='{"1-kings.1":53}' node scripts/set-bible-verse-counts.mjs
//
// Merges the given counts into the counts map (other entries untouched),
// then prints the affected entries back from Firestore and exits non-zero
// if any read-back does not match what was requested.

import { db } from './bible-db.mjs'

if (!process.env.COUNTS_JSON) {
  console.error('Usage: COUNTS_JSON=<json> node scripts/set-bible-verse-counts.mjs')
  process.exit(2)
}

let counts
try {
  counts = JSON.parse(process.env.COUNTS_JSON)
} catch {
  console.error('COUNTS_JSON is not valid JSON.')
  process.exit(2)
}

const entries = Object.entries(counts)
if (
  entries.length === 0 ||
  entries.some(([key, value]) => typeof key !== 'string' || !key.includes('.') || !Number.isInteger(value) || value < 1)
) {
  console.error('Malformed counts: need a non-empty map of "<slug>.<chapter>" to a positive integer.')
  process.exit(2)
}

const docRef = db.doc('bibleContent/verseCounts')
await docRef.set({ counts }, { merge: true })

const snap = await docRef.get()
const after = snap.exists ? (snap.data().counts ?? {}) : {}
const mismatches = entries.filter(([key, value]) => after[key] !== value)
if (mismatches.length > 0) {
  console.error(`Write failed: read-back mismatches: ${JSON.stringify(Object.fromEntries(mismatches))}`)
  process.exit(1)
}
console.log(`verseCounts updated: ${entries.length} entries verified`)
