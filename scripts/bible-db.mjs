// Shared Firestore Admin setup for the Bible-content scripts.
//
// Uses the same service account key as the other migration scripts
// (scripts/serviceAccountKey.json, or GOOGLE_APPLICATION_CREDENTIALS).
// The Admin SDK bypasses Firestore security rules, which is what lets
// these scripts write the bibleContent / bibleQuestions documents that
// the app itself can only read.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { initializeApp, cert } from 'firebase-admin'
import { getFirestore } from 'firebase-admin/firestore'

const here = dirname(fileURLToPath(import.meta.url))
const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || join(here, 'serviceAccountKey.json')

let credential
try {
  credential = cert(JSON.parse(readFileSync(keyPath, 'utf8')))
} catch {
  console.error(`Could not load a service account key at: ${keyPath}`)
  process.exit(1)
}

initializeApp({ credential })

export const db = getFirestore()
