// Shared helpers for the Sarah-app sync scripts (sync-cleaning-day,
// tidy-groups-create, tidy-task-sync, sync-pack-get, completion-status-get).
//
// Conventions mirror the other scripts: Admin db from bible-db.mjs, payload
// via environment-variable JSON, exit 2 on malformed input, exit 1 on
// write/verify failure, result JSON on stdout (diagnostics on stderr).

import { db } from './bible-db.mjs'

export function failUsage(message) {
  console.error(message)
  process.exit(2)
}

export function failRun(message) {
  console.error(message)
  process.exit(1)
}

/** Parse a required JSON environment variable; exit 2 when missing/malformed. */
export function parseEnvJson(envName) {
  const raw = process.env[envName]
  if (!raw) failUsage(`Usage: ${envName}=<json> node <script> [familyId] [--dry-run]`)
  try {
    return JSON.parse(raw)
  } catch {
    failUsage(`${envName} is not valid JSON.`)
  }
}

/** Split CLI args into { familyIdArg, dryRun }. */
export function parseArgs(argv) {
  const args = argv.slice(2)
  return {
    dryRun: args.includes('--dry-run'),
    familyIdArg: args.find((a) => !a.startsWith('--')) || null,
  }
}

/**
 * Resolve the family: the explicit arg, else the only family in the
 * database (fail when there isn't exactly one).
 */
export async function resolveFamilyId(familyIdArg) {
  if (familyIdArg) return familyIdArg
  const snap = await db.collection('families').get()
  if (snap.size !== 1) {
    failRun(`Expected exactly one family in the database, found ${snap.size}; pass a familyId.`)
  }
  return snap.docs[0].id
}

/** Convert Firestore values (Timestamps) to plain JSON values. */
export function plain(value) {
  if (value && typeof value.toDate === 'function') return value.toDate().toISOString()
  if (Array.isArray(value)) return value.map(plain)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]))
  }
  return value ?? null
}

/** The family's child ids as a Set (for payload validation). */
export async function loadChildIds(familyId) {
  const snap = await db.collection(`families/${familyId}/children`).get()
  return new Set(snap.docs.map((d) => d.id))
}

/**
 * The family's effective time periods: the family doc's array, or the app's
 * DEFAULT_TIME_PERIODS from src/lib/constants.ts when unset/empty.
 */
export const DEFAULT_TIME_PERIODS = [
  { id: 'morning', label: 'Morning', start: '07:00', end: '12:00' },
  { id: 'afternoon', label: 'Afternoon', start: '12:00', end: '18:00' },
  { id: 'bedtime', label: 'Bedtime', start: '17:00', end: '21:00' },
]

export async function loadFamily(familyId) {
  const snap = await db.doc(`families/${familyId}`).get()
  if (!snap.exists) failRun(`No family document at families/${familyId}`)
  return snap.data()
}

export function effectiveTimePeriods(family) {
  return family.timePeriods?.length ? family.timePeriods : DEFAULT_TIME_PERIODS
}

/**
 * Translate a payload chore's assignment into ChoreDoc fields, enforcing the
 * contract: exactly one of `assigneeChildIds` (direct assignment) or
 * `claimableEligibleChildIds` (claimable, eligibility set) per chore, and
 * every id must be a real child of the family.
 */
export function assignmentFields(spec, childIds, label) {
  const hasAssigned = Array.isArray(spec.assigneeChildIds)
  const hasClaimable = Array.isArray(spec.claimableEligibleChildIds)
  if (hasAssigned === hasClaimable) {
    failUsage(`${label}: provide exactly one of "assigneeChildIds" or "claimableEligibleChildIds".`)
  }
  const ids = hasAssigned ? spec.assigneeChildIds : spec.claimableEligibleChildIds
  if (ids.length === 0) {
    failUsage(`${label}: the id array must not be empty.`)
  }
  for (const id of ids) {
    if (typeof id !== 'string' || !childIds.has(id)) {
      failUsage(`${label}: unknown child id "${id}" (ids come from sync-pack-get).`)
    }
  }
  return { assigneeIds: [...ids], claimable: hasClaimable }
}

/** Delete a list of document refs in batches (Firestore caps a batch at 500). */
export async function deleteRefs(refs) {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = db.batch()
    for (const ref of refs.slice(i, i + 400)) batch.delete(ref)
    await batch.commit()
  }
}
