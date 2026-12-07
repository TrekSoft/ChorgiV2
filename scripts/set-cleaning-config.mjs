// Add rooms and cleaning tasks to a family's cleaning configuration in
// Firestore (families/<familyId>/rooms and families/<familyId>/tasks).
// This is the write path for the cleaning config, mirroring
// set-bible-question.mjs: the config comes from the CLEANING_CONFIG_JSON
// environment variable and the write is verified by reading it back.
//
//   CLEANING_CONFIG_JSON='<json>' node scripts/set-cleaning-config.mjs [familyId] [--dry-run]
//
// Config shape (categories are the app's tidy | clean | deep):
//   { "rooms": [ { "name": "Boys Bedroom",
//                  "categories": { "tidy":  ["Make bed - Samuel", ...],
//                                  "clean": [...],
//                                  "deep":  [...] } } ] }
// A category entry is a chore name string, or an object { "name": "..." }
// with any extra task fields (assigneeId, bonusCents, ...) to set.
//
// The write is additive and upsert-only, like the app's own editors:
// a room is matched by exact name and created only if missing; a task is
// matched by (room, name) and created only if missing. Existing documents
// are never modified or deleted, so live family data is preserved exactly.
// New tasks get the same defaults the app's upsertTask applies (null media
// URLs, order continuing the family's current sequence, in the order the
// categories and names are listed: tidy, then clean, then deep).
//
// With no familyId the script uses the only family in the database and
// fails if there is not exactly one. Exits non-zero if the read-back does
// not show every requested room and task in place.

import { randomUUID } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { db } from './bible-db.mjs'

const CATEGORIES = ['tidy', 'clean', 'deep']
const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const familyIdArg = args.find((a) => !a.startsWith('--'))

if (!process.env.CLEANING_CONFIG_JSON) {
  console.error('Usage: CLEANING_CONFIG_JSON=<json> node scripts/set-cleaning-config.mjs [familyId] [--dry-run]')
  process.exit(2)
}

let config
try {
  config = JSON.parse(process.env.CLEANING_CONFIG_JSON)
} catch {
  console.error('CLEANING_CONFIG_JSON is not valid JSON.')
  process.exit(2)
}

// ── Validate the config before touching the database ─────────────────────
function fail(message) {
  console.error(`Malformed cleaning config: ${message}`)
  process.exit(2)
}
if (!config || !Array.isArray(config.rooms) || config.rooms.length === 0) {
  fail('need a non-empty "rooms" array.')
}
for (const room of config.rooms) {
  if (!room || typeof room.name !== 'string' || room.name.trim() === '') {
    fail('every room needs a non-empty "name".')
  }
  if (!room.categories || typeof room.categories !== 'object') {
    fail(`room "${room.name}" needs a "categories" object.`)
  }
  for (const [category, entries] of Object.entries(room.categories)) {
    if (!CATEGORIES.includes(category)) {
      fail(`room "${room.name}" uses unknown category "${category}" (expected tidy, clean, or deep).`)
    }
    if (!Array.isArray(entries)) {
      fail(`room "${room.name}" category "${category}" must be an array.`)
    }
    for (const entry of entries) {
      const name = typeof entry === 'string' ? entry : entry?.name
      if (typeof name !== 'string' || name.trim() === '') {
        fail(`room "${room.name}" category "${category}" has an entry with no name.`)
      }
    }
  }
}

// ── Resolve the family ────────────────────────────────────────────────────
let familyRef
if (familyIdArg) {
  familyRef = db.doc(`families/${familyIdArg}`)
  if (!(await familyRef.get()).exists) {
    console.error(`No family document at families/${familyIdArg}.`)
    process.exit(1)
  }
} else {
  const familyRefs = await db.collection('families').listDocuments()
  if (familyRefs.length !== 1) {
    console.error(`Expected exactly one family, found ${familyRefs.length}. Pass a familyId explicitly.`)
    process.exit(1)
  }
  familyRef = familyRefs[0]
}
const familyId = familyRef.id
console.log(`Family: ${familyId}${dryRun ? ' [dry run]' : ''}`)

// ── Load the current rooms and cleaning tasks ─────────────────────────────
const roomsRef = familyRef.collection('rooms')
const tasksRef = familyRef.collection('tasks')
const [roomsSnap, tasksSnap] = await Promise.all([roomsRef.get(), tasksRef.get()])
const rooms = roomsSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
const tasks = tasksSnap.docs
  .map((d) => ({ id: d.id, ...d.data() }))
  .filter((t) => t.kind === 'cleaning')
let nextRoomOrder = rooms.reduce((max, r) => Math.max(max, r.order ?? 0), -1) + 1
let nextTaskOrder = tasks.reduce((max, t) => Math.max(max, t.order ?? 0), -1) + 1

// ── Upsert the requested rooms and tasks ──────────────────────────────────
const created = []
const present = []
for (const roomSpec of config.rooms) {
  let room = rooms.find((r) => r.name === roomSpec.name)
  if (!room) {
    room = { id: randomUUID(), name: roomSpec.name, order: nextRoomOrder++ }
    if (!dryRun) {
      await roomsRef.doc(room.id).set({
        name: room.name,
        order: room.order,
        updatedAt: FieldValue.serverTimestamp(),
      })
    }
    rooms.push(room)
    created.push(`room "${room.name}"`)
  }
  for (const category of CATEGORIES) {
    for (const entry of roomSpec.categories[category] ?? []) {
      const { name, ...extra } = typeof entry === 'string' ? { name: entry } : entry
      const existing = tasks.find((t) => t.roomId === room.id && t.name === name)
      if (existing) {
        present.push(`task "${name}" (${roomSpec.name} / ${category})`)
        continue
      }
      const task = {
        kind: 'cleaning',
        name,
        roomId: room.id,
        category,
        order: nextTaskOrder++,
        photoURL: null,
        videoURL: null,
        videoThumbURL: null,
        ...extra,
      }
      if (!dryRun) {
        await tasksRef.doc(randomUUID()).set({
          ...task,
          updatedAt: FieldValue.serverTimestamp(),
        })
      }
      tasks.push(task)
      created.push(`task "${name}" (${roomSpec.name} / ${category})`)
    }
  }
}

for (const line of created) console.log(`${dryRun ? 'Would create' : 'Created'} ${line}`)
for (const line of present) console.log(`Already present, untouched: ${line}`)

if (dryRun) {
  console.log(`Dry run complete: ${created.length} to create, ${present.length} already present.`)
  process.exit(0)
}

// ── Read back and verify every requested room and task is in place ───────
const [roomsAfter, tasksAfter] = await Promise.all([roomsRef.get(), tasksRef.get()])
const roomsByName = new Map(roomsAfter.docs.map((d) => [d.data().name, d.id]))
const taskKeys = new Set(
  tasksAfter.docs
    .map((d) => d.data())
    .filter((t) => t.kind === 'cleaning')
    .map((t) => `${t.roomId}|${t.category ?? 'tidy'}|${t.name}`),
)
const missing = []
for (const roomSpec of config.rooms) {
  const roomId = roomsByName.get(roomSpec.name)
  if (!roomId) {
    missing.push(`room "${roomSpec.name}"`)
    continue
  }
  for (const category of CATEGORIES) {
    for (const entry of roomSpec.categories[category] ?? []) {
      const name = typeof entry === 'string' ? entry : entry.name
      if (!taskKeys.has(`${roomId}|${category}|${name}`)) {
        missing.push(`task "${name}" (${roomSpec.name} / ${category})`)
      }
    }
  }
}
if (missing.length > 0) {
  console.error(`Write failed: read-back is missing ${missing.join('; ')}`)
  process.exit(1)
}
console.log(
  `Verified in families/${familyId}: ${config.rooms.length} room(s), ` +
    `${created.length} created, ${present.length} already present — read-back matches the config.`,
)
