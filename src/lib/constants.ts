import type { TimePeriod } from '../types/firebase'

export const CHORE_KIND = Object.freeze({
  RECURRING: 'recurring',
  ONEOFF: 'oneoff',
} as const)
export type ChoreKind = typeof CHORE_KIND[keyof typeof CHORE_KIND]

export const FORM_KIND = Object.freeze({
  CHORE: 'chore',
} as const)
export type FormKind = typeof FORM_KIND[keyof typeof FORM_KIND]

export const FORM_TITLES = Object.freeze({
  [FORM_KIND.CHORE]: 'chore',
} as const)

/** Category of an individual (ungrouped) chore. */
export const CHORE_CATEGORY = Object.freeze({
  REGULAR: 'regular',
  HYGIENE: 'hygiene',
} as const)
export type ChoreCategory = typeof CHORE_CATEGORY[keyof typeof CHORE_CATEGORY]

export const CHORE_CATEGORY_LABELS: Record<ChoreCategory, string> = {
  [CHORE_CATEGORY.REGULAR]: 'Chore',
  [CHORE_CATEGORY.HYGIENE]: 'Hygiene',
}

/** Type of a chore group (families/<id>/choreGroups). */
export const CHORE_GROUP_TYPE = Object.freeze({
  TIDY: 'tidy',
  CLEAN: 'clean',
} as const)
export type ChoreGroupType = typeof CHORE_GROUP_TYPE[keyof typeof CHORE_GROUP_TYPE]

export const CHORE_GROUP_TYPE_LABELS: Record<ChoreGroupType, string> = {
  [CHORE_GROUP_TYPE.TIDY]: 'Tidy',
  [CHORE_GROUP_TYPE.CLEAN]: 'Clean',
}

/**
 * Visual identity of a chore or group, per Sarah's frame-color spec:
 * regular chore = purple, hygiene = blue, tidy = yellow, clean = green.
 * A chore in a group takes its group's frame kind; an ungrouped chore
 * takes its category.
 */
export type ChoreFrameKind = ChoreCategory | ChoreGroupType

export const CHORE_FRAME_LABELS: Record<ChoreFrameKind, string> = {
  regular: 'Chore',
  hygiene: 'Hygiene',
  tidy: 'Tidy',
  clean: 'Clean',
}

/** Border/frame color for a card in its neutral (not done/overdue) state. */
export const CHORE_FRAME_BORDER_CLASS: Record<ChoreFrameKind, string> = {
  regular: 'border-purple-400 hover:border-purple-500',
  hygiene: 'border-blue-400 hover:border-blue-500',
  tidy: 'border-yellow-400 hover:border-yellow-500',
  clean: 'border-green-500 hover:border-green-600',
}

/** Small colored dot for compact rows (schedule items). */
export const CHORE_FRAME_DOT_CLASS: Record<ChoreFrameKind, string> = {
  regular: 'bg-purple-500',
  hygiene: 'bg-blue-500',
  tidy: 'bg-yellow-400',
  clean: 'bg-green-500',
}

/** Accent classes for a chore-group accordion header/container. */
export const CHORE_GROUP_ACCENT: Record<ChoreGroupType, { border: string; header: string; chip: string }> = {
  tidy: {
    border: 'border-yellow-400',
    header: 'bg-yellow-50 hover:bg-yellow-100',
    chip: 'bg-yellow-400 text-yellow-950',
  },
  clean: {
    border: 'border-green-500',
    header: 'bg-green-50 hover:bg-green-100',
    chip: 'bg-green-500 text-white',
  },
}

export const RECURRENCE_TYPE = Object.freeze({
  DAILY: 'daily',
  WEEKDAYS: 'weekdays',
  ODD_DAYS: 'oddDays',
  EVEN_DAYS: 'evenDays',
  DAY_OF_MONTH: 'dayOfMonth',
} as const)
export type RecurrenceTypeValue = typeof RECURRENCE_TYPE[keyof typeof RECURRENCE_TYPE]

export const CARD_VARIANT = Object.freeze({
  CHORE: 'chore',
  TASK: 'task',
} as const)
export type CardVariant = typeof CARD_VARIANT[keyof typeof CARD_VARIANT]

export const CONFETTI_MODE = Object.freeze({
  CONFETTI: 'confetti',
  COINS: 'coins',
  FIREWORKS: 'fireworks',
  BALLOONS: 'balloons',
} as const)
export type ConfettiMode = typeof CONFETTI_MODE[keyof typeof CONFETTI_MODE]

export const RECURRENCE_MODE = Object.freeze({
  DAILY: 'daily',
  WEEKLY: 'weekly',
  ANYTIME: 'anytime',
} as const)
export type RecurrenceMode = typeof RECURRENCE_MODE[keyof typeof RECURRENCE_MODE]

export const PARENT_ASSIGNEE_PREFIX = '__parent_'

export const WEEK_START_SUNDAY = 0
export const WEEK_START_MONDAY = 1

export const DEFAULT_TIME_PERIODS: TimePeriod[] = [
  { id: 'morning', label: 'Morning', start: '07:00', end: '12:00' },
  { id: 'afternoon', label: 'Afternoon', start: '12:00', end: '18:00' },
  { id: 'bedtime', label: 'Bedtime', start: '17:00', end: '21:00' },
]

export const DEFAULT_MARK_PENALTY_CENTS = 50
export const ADMIN_TIMEOUT_MS = 30 * 60 * 1000
export const NOW_TICK_INTERVAL_MS = 15_000
export const COUNTDOWN_TICK_INTERVAL_MS = 30_000
export const TOAST_DURATION_MS = 3000
// Firestore queues writes offline instead of rejecting, so give an ack a deadline
export const WRITE_ACK_TIMEOUT_MS = 8000
export const OFFLINE_MESSAGE = 'No internet, try again later'
export const BIBLE_RETRY_COOLDOWN_MS = 60_000
