// Seed / verify the Bible content that used to live in local JSON files
// (src/data/bibleVideos.json, src/data/bibleVerseCounts.json,
// src/data/bibleQuestions/*.json) in Firestore:
//
//   bibleContent/videos      { entries: { "<slug>.<chapter>": "<url>" } }
//   bibleContent/verseCounts { counts:  { "<slug>.<chapter>": <number> } }
//   bibleQuestions/<slug>    { chapters: { "<chapter>": { question, answers, correctIndex, verses } } }
//
// Run (seed):    node scripts/seed-bible-content.mjs
// Dry run:       node scripts/seed-bible-content.mjs --dry-run   (no key needed)
// Verify (DB):   node scripts/seed-bible-content.mjs --verify
//
// Seeding reads the local JSON files, so run it before those files are
// removed. Verify reads only Firestore and re-checks the full content,
// including that every question's verses fall inside its chapter.

import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const dataDir = join(here, '..', 'src', 'data')
const dryRun = process.argv.includes('--dry-run')
const verifyOnly = process.argv.includes('--verify')

function loadLocalContent() {
  const videos = JSON.parse(readFileSync(join(dataDir, 'bibleVideos.json'), 'utf8'))
  const verseCounts = JSON.parse(readFileSync(join(dataDir, 'bibleVerseCounts.json'), 'utf8'))
  const questions = {}
  for (const file of readdirSync(join(dataDir, 'bibleQuestions'))) {
    if (!file.endsWith('.json')) continue
    questions[file.replace(/\.json$/, '')] = JSON.parse(
      readFileSync(join(dataDir, 'bibleQuestions', file), 'utf8'),
    )
  }
  return { videos, verseCounts, questions }
}

function summarize({ videos, verseCounts, questions }) {
  const questionCount = Object.values(questions).reduce((n, book) => n + Object.keys(book).length, 0)
  return {
    videos: Object.keys(videos).length,
    verseCounts: Object.keys(verseCounts).length,
    questionBooks: Object.keys(questions).length,
    questions: questionCount,
  }
}

function checkIntegrity({ videos, verseCounts, questions }, source) {
  const errors = []
  for (const [slug, chapters] of Object.entries(questions)) {
    for (const [chapter, q] of Object.entries(chapters)) {
      const label = `${slug}.${chapter}`
      if (!q.question || !Array.isArray(q.answers) || q.answers.length < 2) {
        errors.push(`${label}: malformed question`)
        continue
      }
      if (typeof q.correctIndex !== 'number' || !q.answers[q.correctIndex]) {
        errors.push(`${label}: correctIndex does not point at an answer`)
      }
      if (!Array.isArray(q.verses) || q.verses.length === 0) {
        errors.push(`${label}: no verses listed`)
        continue
      }
      const count = verseCounts[label]
      if (typeof count !== 'number') {
        errors.push(`${label}: no verse count recorded`)
        continue
      }
      for (const verse of q.verses) {
        if (verse < 1 || verse > count) errors.push(`${label}: verse ${verse} outside 1..${count}`)
      }
    }
  }
  for (const [key, url] of Object.entries(videos)) {
    if (typeof url !== 'string' || !url.includes('youtube.com/embed/')) {
      errors.push(`video ${key}: not an embed URL`)
    }
  }
  if (errors.length > 0) {
    console.error(`Integrity check FAILED (${source}) with ${errors.length} problem(s):`)
    for (const e of errors.slice(0, 50)) console.error(`  ${e}`)
    process.exit(1)
  }
  console.log(`Integrity check passed (${source}).`)
}

if (verifyOnly) {
  const { db } = await import('./bible-db.mjs')
  const videosDoc = await db.doc('bibleContent/videos').get()
  const countsDoc = await db.doc('bibleContent/verseCounts').get()
  const booksSnap = await db.collection('bibleQuestions').get()
  if (!videosDoc.exists || !countsDoc.exists || booksSnap.empty) {
    console.error('Bible content is missing from Firestore — run the seed first.')
    process.exit(1)
  }
  const questions = {}
  for (const doc of booksSnap.docs) questions[doc.id] = doc.data().chapters ?? {}
  const content = {
    videos: videosDoc.data().entries ?? {},
    verseCounts: countsDoc.data().counts ?? {},
    questions,
  }
  console.log('Firestore content:', JSON.stringify(summarize(content)))
  console.log('exodus.9 =', content.videos['exodus.9'])
  console.log('isaiah.9 =', content.videos['isaiah.9'])
  checkIntegrity(content, 'Firestore')
} else {
  const content = loadLocalContent()
  console.log('Local content:', JSON.stringify(summarize(content)))
  checkIntegrity(
    { videos: content.videos, verseCounts: content.verseCounts, questions: content.questions },
    'local files',
  )
  if (dryRun) {
    console.log('Dry run — nothing written.')
  } else {
    const { db } = await import('./bible-db.mjs')
    await db.doc('bibleContent/videos').set({ entries: content.videos })
    await db.doc('bibleContent/verseCounts').set({ counts: content.verseCounts })
    const batch = db.batch()
    for (const [slug, chapters] of Object.entries(content.questions)) {
      batch.set(db.doc(`bibleQuestions/${slug}`), { chapters })
    }
    await batch.commit()
    console.log('Seeded Firestore: bibleContent/videos, bibleContent/verseCounts, bibleQuestions/*')
  }
}
