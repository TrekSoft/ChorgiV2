// Set one chapter's quiz question in Firestore (bibleQuestions/<slug>).
// The replacement question JSON comes from the QUESTION_JSON environment
// variable: { question, answers, correctIndex, verses }.
//
// Run:  QUESTION_JSON='{"question":"…","answers":["…","…"],"correctIndex":0,"verses":[1]}' \
//         node scripts/set-bible-question.mjs genesis 10
//
// Prints the question back from Firestore after writing, and exits
// non-zero if the read-back does not match what was requested.

import { db } from './bible-db.mjs'

const [slug, chapter] = process.argv.slice(2)
if (!slug || !chapter || !process.env.QUESTION_JSON) {
  console.error('Usage: QUESTION_JSON=<json> node scripts/set-bible-question.mjs <book-slug> <chapter>')
  process.exit(2)
}

let question
try {
  question = JSON.parse(process.env.QUESTION_JSON)
} catch {
  console.error('QUESTION_JSON is not valid JSON.')
  process.exit(2)
}

if (
  typeof question.question !== 'string' ||
  !Array.isArray(question.answers) ||
  question.answers.length < 2 ||
  typeof question.correctIndex !== 'number' ||
  !question.answers[question.correctIndex] ||
  !Array.isArray(question.verses) ||
  question.verses.length === 0
) {
  console.error('Malformed question: need question, 2+ answers, a valid correctIndex, and 1+ verses.')
  process.exit(2)
}

const docRef = db.doc(`bibleQuestions/${slug}`)
await docRef.set({ chapters: { [chapter]: question } }, { merge: true })

const snap = await docRef.get()
const after = snap.exists ? (snap.data().chapters ?? {})[chapter] : undefined
// Field-by-field comparison — Firestore does not preserve key order, so a
// raw JSON string comparison would false-fail on a good write.
const matches =
  after &&
  after.question === question.question &&
  after.correctIndex === question.correctIndex &&
  JSON.stringify(after.answers) === JSON.stringify(question.answers) &&
  JSON.stringify(after.verses) === JSON.stringify(question.verses)
if (!matches) {
  console.error(`Write failed: read-back for ${slug}.${chapter} is ${JSON.stringify(after)}`)
  process.exit(1)
}
console.log(`${slug}.${chapter} = ${JSON.stringify(after)}`)
