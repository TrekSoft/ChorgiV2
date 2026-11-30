import { ref } from 'vue'
import { collection, doc, onSnapshot } from 'firebase/firestore'
import { db } from './firebase'

// ── Bible content store ─────────────────────────────────────────────────────
// Quiz questions, chapter videos, and verse counts live in Firestore, not
// in bundled JSON files, so they can be updated without an app deploy:
//
//   bibleContent/videos      { entries: { "<slug>.<chapter>": "<url>" } }
//   bibleContent/verseCounts { counts:  { "<slug>.<chapter>": <number> } }
//   bibleQuestions/<slug>    { chapters: { "<chapter>": <BibleQuestion> } }
//
// startBibleContentSync() subscribes with onSnapshot, so an open app picks
// up changes the moment they land. Writes happen only through the Admin
// SDK scripts (scripts/seed-bible-content.mjs, scripts/set-bible-video.mjs);
// the security rules make these collections read-only for clients.

export interface BibleQuestion {
  question: string
  answers: string[]
  correctIndex: number
  /** Verses of the chapter that contain (at least part of) the correct answer. */
  verses: number[]
}

export type BibleQuestionsByBook = Record<string, Record<string, BibleQuestion>>

export const bibleVideos = ref<Record<string, string>>({})
export const bibleVerseCounts = ref<Record<string, number>>({})
export const bibleQuestions = ref<BibleQuestionsByBook>({})

let started = false

/** Subscribe to the Firestore Bible content. Idempotent. */
export function startBibleContentSync() {
  if (started) return
  started = true
  onSnapshot(
    doc(db, 'bibleContent', 'videos'),
    (snap) => {
      bibleVideos.value = (snap.data()?.entries ?? {}) as Record<string, string>
    },
    (err) => console.error('Bible videos sync failed', err),
  )
  onSnapshot(
    doc(db, 'bibleContent', 'verseCounts'),
    (snap) => {
      bibleVerseCounts.value = (snap.data()?.counts ?? {}) as Record<string, number>
    },
    (err) => console.error('Bible verse counts sync failed', err),
  )
  onSnapshot(
    collection(db, 'bibleQuestions'),
    (snap) => {
      const byBook: BibleQuestionsByBook = {}
      for (const bookDoc of snap.docs) {
        byBook[bookDoc.id] = (bookDoc.data().chapters ?? {}) as Record<string, BibleQuestion>
      }
      bibleQuestions.value = byBook
    },
    (err) => console.error('Bible questions sync failed', err),
  )
}

/** Replace the store's contents directly. Used by tests with fixtures. */
export function setBibleContent(content: {
  videos?: Record<string, string>
  verseCounts?: Record<string, number>
  questions?: BibleQuestionsByBook
}) {
  if (content.videos) bibleVideos.value = content.videos
  if (content.verseCounts) bibleVerseCounts.value = content.verseCounts
  if (content.questions) bibleQuestions.value = content.questions
}
