import type {
  FirestoreDataConverter,
  QueryDocumentSnapshot,
  SnapshotOptions,
  Timestamp,
} from 'firebase/firestore'
import type { ChoreKind } from '../lib/constants'
import type { FormKind } from '../lib/constants'
import type { CleaningCategory } from '../lib/constants'

// ── Primitive type aliases ──────────────────────────────────────────────────

/** Firestore Timestamp or null (serverTimestamp() resolves to Timestamp on read) */
type MaybeTimestamp = Timestamp | null

/** 'HH:mm' time string format */
type TimeString = string

/** 'yyyy-MM-dd' date string format */
type DateString = string

/** 'yyyy-Www' week key format */
type WeekKeyString = string

// ── Firestore document interfaces (what lives in the database) ──────────────

export interface FamilyDoc {
  pinHash: string
  authorizedUids: string[]
  weekStartsOn: 0 | 1
  markPenaltyCents?: number
  timePeriods?: TimePeriod[]
  specialDay?: SpecialDay | null
  createdAt: MaybeTimestamp
}

export interface MemberDoc {
  name: string
  birthdate: DateString
  photoURL?: string | null
  createdAt: MaybeTimestamp
}

/** A child's daily Bible reading assignment. `book`/`chapter` is the next chapter due;
 *  `completed*` records what was finished today so the button can show it disabled. */
export interface BibleReading {
  book: string
  chapter: number
  completedDate: DateString | null
  completedBook: string | null
  completedChapter: number | null
  /** Epoch ms before which today's chapter can't be retried (after a wrong answer) */
  retryAtMs?: number | null
}

export interface ChildDoc {
  name: string
  birthdate: DateString
  bibleReading?: BibleReading | null
  photoURL?: string | null
  weeklyAllowanceCents: number
  allowanceBalanceCents: number
  allowanceLastAccruedDate: DateString | null
  /** Bank balances funded by allowance payouts — missing on pre-feature docs, treated as 0 */
  bankSpendingCents?: number
  bankSavingsCents?: number
  bankTitheCents?: number
  marksCount: number
  order: number
  updatedAt?: MaybeTimestamp
}

export interface MarkDoc {
  childId: string
  delta: 1 | -1
  note?: string
  createdAt: MaybeTimestamp
}

export type RecurrenceType = 'daily' | 'weekdays' | 'oddDays' | 'evenDays' | 'dayOfMonth'

export interface RecurrencePattern {
  type: RecurrenceType
  days?: number[]
  day?: number
}

export interface TimeWindow {
  start?: TimeString | null
  end?: TimeString | null
}

export interface ChoreDoc {
  kind: ChoreKind
  name: string
  iconName?: string | null
  photoURL?: string | null
  videoURL?: string | null
  videoThumbURL?: string | null
  assigneeIds: string[]
  weekly?: boolean
  noDeadline?: boolean
  recurrence?: RecurrencePattern | null
  timeWindow?: TimeWindow | null
  timePeriodId?: string | null
  date?: DateString | null
  bonusCents?: number
  /** When set above bonusCents, the bonus is a mystery amount decided by a jackpot wheel */
  bonusMaxCents?: number | null
  roomId?: string
  order?: number
  active: boolean
  createdAt?: MaybeTimestamp
  updatedAt?: MaybeTimestamp
}

export interface TaskDoc {
  kind: 'cleaning'
  name: string
  iconName?: string | null
  photoURL?: string | null
  videoURL?: string | null
  videoThumbURL?: string | null
  roomId: string
  /** tidy | clean | deep — missing on pre-feature docs, treated as 'tidy' until migrated */
  category?: CleaningCategory
  order: number
  assigneeId?: string | null
  bonusCents?: number
  updatedAt?: MaybeTimestamp
}

export interface RoomDoc {
  name: string
  order: number
  updatedAt?: MaybeTimestamp
}

export interface CleaningDayDoc {
  roomIds: string[]
  /**
   * Per-room cleaning categories for this day. Current values are an array of
   * individually selected categories; legacy docs hold a single category
   * string, which reads as the old cumulative set (see normalizeRoomCategories
   * in lib/chore-utils). Missing entries default to ['tidy'].
   */
  roomCategories?: Record<string, CleaningCategory | CleaningCategory[]>
}

export interface CompletionDoc {
  completedAt: MaybeTimestamp
  late: boolean
  /** Bonus credited to the child's balance for this completion; reversed verbatim on uncheck */
  bonusCents?: number
}

export interface ClaimDoc {
  childId: string
  claimedAt: MaybeTimestamp
  completed: boolean
  completedAt?: MaybeTimestamp | null
  /** Bonus credited to the child's balance for this completion; reversed verbatim on uncheck */
  bonusCents?: number | null
}

export interface InviteDoc {
  email: string
  familyId: string
  createdAt: MaybeTimestamp
}

export interface PendingInviteDoc {
  email: string
  createdAt: MaybeTimestamp
}

export interface UserIndexDoc {
  familyId: string
}

/** A family milestone counted down in the header, e.g. "Disney trip". */
export interface SpecialDay {
  title: string
  date: DateString
}

export interface TimePeriod {
  id: string
  label: string
  start: TimeString
  end: TimeString
}

// ── App-level interfaces (Firestore doc + document id) ──────────────────────

export interface Family extends FamilyDoc {
  id: string
}

export interface Member extends MemberDoc {
  id: string
}

export interface Child extends ChildDoc {
  id: string
}

export interface Chore extends ChoreDoc {
  id: string
}

export interface Task extends TaskDoc {
  id: string
}

export interface Room extends RoomDoc {
  id: string
}

export interface CleaningDay extends CleaningDayDoc {
  id: string
}

export interface Completion extends CompletionDoc {
  id: string
}

export interface Claim extends ClaimDoc {
  id: string
}

export interface FamilyMember extends MemberDoc {
  id: string
}

export interface PendingInvite extends PendingInviteDoc {
  id: string
}

// ── UI-level types (form payloads, display entries) ─────────────────────────

/** Fields the ChoreForm reads from an existing Chore or Task for editing/prefill. */
export interface ChoreFormInitial {
  id?: string
  name?: string
  iconName?: string | null
  photoURL?: string | null
  videoURL?: string | null
  videoThumbURL?: string | null
  assigneeIds?: string[]
  assigneeId?: string | null
  date?: string | null
  bonusCents?: number
  bonusMaxCents?: number | null
  roomId?: string
  category?: CleaningCategory
  weekly?: boolean
  noDeadline?: boolean
  recurrence?: RecurrencePattern | null
  timeWindow?: TimeWindow | null
  timePeriodId?: string | null
}

/** Payload emitted by ChoreForm on submit — covers all three form kinds. */
export interface ChoreFormPayload {
  name: string
  iconName: string | null
  photoFile: Blob | null
  photoRemoved: boolean
  videoFile: Blob | null
  videoRemoved: boolean
  kind: ChoreKind
  assigneeIds?: string[]
  assigneeId?: string | null
  weekly?: boolean
  noDeadline?: boolean
  recurrence?: RecurrencePattern | null
  timeWindow?: TimeWindow | null
  timePeriodId?: string | null
  date?: string | null
  bonusCents?: number
  bonusMaxCents?: number | null
  roomId?: string
  category?: CleaningCategory
}

/** Structural type for items that can be claimed (both Chore and Task satisfy this). */
export interface ClaimableItem {
  id: string
  name: string
  kind: ChoreKind
  iconName?: string | null
  photoURL?: string | null
  videoURL?: string | null
  videoThumbURL?: string | null
  bonusCents?: number
  bonusMaxCents?: number | null
  assigneeId?: string | null
  noDeadline?: boolean
  weekly?: boolean
}

/** A calendar day entry in CalendarTab. */
export interface ScheduleEntry {
  key: string
  kind: FormKind
  item: Chore
  assignees: Child[]
  assignedToAll: boolean
  claimable: boolean
  sortKey: string
}

/** An assigned chore entry in ChildView. */
export interface AssignedEntry {
  chore: Chore
  completed: boolean
  late: boolean
  overdue: boolean
  deadline: Date | null
}

// ── FirestoreDataConverter factory ──────────────────────────────────────────
//
// A generic converter that strips the `id` field before writing to Firestore
// and merges it back from the snapshot id on read. This is the standard pattern
// for collections where the doc id is not stored as a field.

function createConverter<T extends { id: string }>(): FirestoreDataConverter<T> {
  return {
    toFirestore(model: T): Record<string, unknown> {
      const { id: _id, ...data } = model
      return data
    },
    fromFirestore(snapshot: QueryDocumentSnapshot, _options: SnapshotOptions): T {
      return { id: snapshot.id, ...snapshot.data() } as T
    },
  }
}

// ── Converters for each collection ──────────────────────────────────────────

export const familyConverter = createConverter<Family>()
export const memberConverter = createConverter<Member>()
export const childConverter = createConverter<Child>()
export const choreConverter = createConverter<Chore>()
export const taskConverter = createConverter<Task>()
export const roomConverter = createConverter<Room>()
export const cleaningDayConverter = createConverter<CleaningDay>()
export const completionConverter = createConverter<Completion>()
export const claimConverter = createConverter<Claim>()
export const inviteConverter = createConverter<InviteDoc & { id: string }>()
export const pendingInviteConverter = createConverter<PendingInvite>()
export const userIndexConverter = createConverter<UserIndexDoc & { id: string }>()
export const markConverter = createConverter<MarkDoc & { id: string }>()

// ── Helper: typed collection/doc references ─────────────────────────────────
//
// These are NOT used directly — the converters are imported in composables
// and passed to collection()/doc() calls via withConverter().
// Kept here as the single source of truth for all collection converters.
