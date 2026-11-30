// Set or delete one chapter's video in Firestore (bibleContent/videos).
// This is the write path the playlist wire-check automation uses now that
// the video config lives in the database instead of bibleVideos.json.
//
// Run:  node scripts/set-bible-video.mjs <key> <url>     e.g. exodus.12 https://www.youtube.com/embed/XXXX?autoplay=1&rel=0
//       node scripts/set-bible-video.mjs --delete <key>
//
// Prints the entry back from Firestore after writing, and exits non-zero
// if the read-back does not match what was requested.

import { FieldPath, FieldValue } from 'firebase-admin/firestore'
import { db } from './bible-db.mjs'

const args = process.argv.slice(2)
const docRef = db.doc('bibleContent/videos')

async function readEntry(key) {
  const snap = await docRef.get()
  return snap.exists ? (snap.data().entries ?? {})[key] : undefined
}

if (args[0] === '--delete') {
  const key = args[1]
  if (!key) {
    console.error('Usage: node scripts/set-bible-video.mjs --delete <key>')
    process.exit(2)
  }
  await docRef.update(new FieldPath('entries', key), FieldValue.delete())
  const after = await readEntry(key)
  if (after !== undefined) {
    console.error(`Delete failed: ${key} is still present (${after})`)
    process.exit(1)
  }
  console.log(`${key} deleted; read-back confirms it is gone.`)
} else {
  const [key, url] = args
  if (!key || !url) {
    console.error('Usage: node scripts/set-bible-video.mjs <key> <url>')
    process.exit(2)
  }
  await docRef.set({ entries: { [key]: url } }, { merge: true })
  const after = await readEntry(key)
  if (after !== url) {
    console.error(`Write failed: read-back for ${key} is ${after}, expected ${url}`)
    process.exit(1)
  }
  console.log(`${key} = ${after}`)
}
