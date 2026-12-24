<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { format } from 'date-fns'
import { Icon } from '@iconify/vue'
import { occursOn, deadlineFor } from '../lib/recurrence'
import { groupAssignedByTimeRange, type TimeRangeGroup, type GroupBlock } from '../lib/time-groups'
import { timePeriods } from '../composables/useTimePeriods'
import { CHORE_KIND, CARD_VARIANT, CONFETTI_MODE, CHORE_GROUP_ACCENT, NOW_TICK_INTERVAL_MS, OFFLINE_MESSAGE, PARENT_ASSIGNEE_PREFIX, TOAST_DURATION_MS, WEEK_START_SUNDAY, BIBLE_RETRY_COOLDOWN_MS, type ConfettiMode } from '../lib/constants'
import { DATE_FORMAT, formatCents } from '../lib/format'
import { isParentAssignee, parentAssigneeDisplay, claimKeyFor, isClaimableOn, isClaimableChore, choreFrameKind } from '../lib/chore-utils'
import { currentUser } from '../composables/useAuth'
import { family } from '../composables/useFamily'
import { familyMembers } from '../composables/useFamilyMembers'
import { children, upsertChild } from '../composables/useChildren'
import { chores, choresLoading } from '../composables/useChores'
import { choreGroupById } from '../composables/useChoreGroups'
import {
  completions,
  claims,
  completionIdFor,
  claimIdFor,
  claimJackpotSeed,
  choreBonusFor,
  claimBonusFor,
  completeChore,
  uncompleteChore,
  claimTask,
  completeClaim,
  uncompleteClaim,
  unclaimTask,
} from '../composables/useCompletions'
import { isAdminMode } from '../composables/useAdminMode'
import { currentAge, isBirthdayToday } from '../lib/birthday'
import { playSafely, playClaim, playUnclaim } from '../lib/sounds'
import { isJackpot, jackpotForItem, type Jackpot } from '../lib/jackpot'
import { completedReading, bibleRetryRemainingMs, dueChapter } from '../lib/bible'
import { useDialog } from '../composables/useDialog'
import { useIdleTimeout } from '../composables/useIdleTimeout'
import AppHeader from '../components/AppHeader.vue'
import BankAccounts from '../components/BankAccounts.vue'
import ChoreCard from '../components/ChoreCard.vue'
import EmptyState from '../components/EmptyState.vue'
import ConfettiBurst from '../components/ConfettiBurst.vue'
import JackpotWheel from '../components/JackpotWheel.vue'
import BibleChapterModal from '../components/BibleChapterModal.vue'
import PhotoLightbox from '../components/PhotoLightbox.vue'
import ChoreFormDialog from '../components/ChoreFormDialog.vue'
import type { Chore, Claim, Child, ClaimableItem, AssignedEntry } from '../types/firebase'

const route = useRoute()
const router = useRouter()
const child = computed(() => children.value.find((c) => c.id === route.params.id))

const { confirm } = useDialog()

const bibleModalOpen = ref(false)
useIdleTimeout(bibleModalOpen)

const weekStartsOn = computed(() => family.value?.weekStartsOn ?? WEEK_START_SUNDAY)
const meAssigneeId = computed(() => PARENT_ASSIGNEE_PREFIX + (currentUser.value?.uid || ''))

const now = ref(new Date())
const birthdayToday = computed(() => !!child.value?.birthdate && isBirthdayToday(child.value.birthdate, now.value))
let nowTimer: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  nowTimer = setInterval(() => {
    now.value = new Date()
  }, NOW_TICK_INTERVAL_MS)
})
onUnmounted(() => { if (nowTimer) clearInterval(nowTimer) })

watch(() => route.params.id, () => {
  initialOrder = []
})

const todayStr = computed(() => format(now.value, DATE_FORMAT))

const burst = ref<{ fire: (mode?: ConfettiMode) => void } | null>(null)
const toast = ref<{ message: string; error: boolean } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | null = null
function showToast(message: string, error = false) {
  toast.value = { message, error }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = null
  }, TOAST_DURATION_MS)
}

// ids of chores/tasks with an in-flight write; their cards show a spinner until the server acks
const pendingIds = ref<string[]>([])
function isPending(id: string) {
  return pendingIds.value.includes(id)
}

/** Run a completion write, celebrating only once it lands and showing an offline toast if it doesn't. */
async function withPending(id: string, write: () => Promise<void>, celebrate: () => void) {
  if (isPending(id)) return
  pendingIds.value = [...pendingIds.value, id]
  try {
    await write()
    celebrate()
  } catch {
    showToast(OFFLINE_MESSAGE, true)
  } finally {
    pendingIds.value = pendingIds.value.filter((p) => p !== id)
  }
}

const lightboxSrc = ref<string | null>(null)
const lightboxVideoSrc = ref<string | null>(null)

// --- mystery bonus wheel ---
const wheel = ref<{ jackpot: Jackpot; minCents: number; maxCents: number; name: string } | null>(null)

/** Celebrates a bonus: spins the wheel for a mystery bonus, otherwise the usual coin burst. */
function celebrateBonus(item: ClaimableItem, bonusCents: number, seed: string) {
  const jackpot = jackpotForItem(item, seed)
  if (jackpot) {
    wheel.value = { jackpot, minCents: item.bonusCents || 0, maxCents: item.bonusMaxCents!, name: item.name }
    return
  }
  burst.value?.fire(CONFETTI_MODE.COINS)
  showToast(`+ $${formatCents(bonusCents)} bonus!`)
}

function onWheelDone() {
  if (wheel.value) showToast(`+ $${formatCents(wheel.value.jackpot.amountCents)} bonus!`)
  wheel.value = null
}

// --- daily Bible reading ---
/** The chapter due today, or the one already finished today (shown disabled). */
const bibleDue = computed(() => dueChapter(child.value?.bibleReading, todayStr.value))
/** Kids 8 and older also have to pick a verse that contains the answer. */
const bibleVerseCheck = computed(() => (child.value ? currentAge(child.value.birthdate) >= 8 : false))

/** A 1s clock that only runs while a wrong-answer retry cooldown is ticking. */
const retryNowMs = ref(Date.now())
let retryTimer: ReturnType<typeof setInterval> | null = null

/** Milliseconds left before a wrong answer's retry cooldown ends. */
const bibleRetryMs = computed(() => bibleRetryRemainingMs(child.value?.bibleReading, retryNowMs.value))
const bibleLocked = computed(() => !!bibleDue.value && (bibleDue.value.done || bibleRetryMs.value > 0))
const bibleRetrySeconds = computed(() => Math.ceil(bibleRetryMs.value / 1000))

watch(
  () => bibleRetryMs.value > 0,
  (coolingDown) => {
    if (retryTimer) clearInterval(retryTimer)
    retryTimer = null
    if (coolingDown) {
      retryNowMs.value = Date.now()
      retryTimer = setInterval(() => { retryNowMs.value = Date.now() }, 1000)
    }
  },
  { immediate: true },
)
onUnmounted(() => { if (retryTimer) clearInterval(retryTimer) })

const bibleButtonClass = computed(() => {
  if (bibleDue.value?.done) return 'bg-stone-100 text-stone-400 border-stone-200 cursor-default'
  if (bibleRetryMs.value > 0) return 'bg-amber-100 text-amber-700 border-amber-200 cursor-default'
  return 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600 cursor-pointer shadow'
})

async function onBibleWrong() {
  bibleModalOpen.value = false
  const reading = child.value?.bibleReading
  if (!child.value || !reading) return
  try {
    await upsertChild(child.value.id, {
      bibleReading: { ...reading, retryAtMs: Date.now() + BIBLE_RETRY_COOLDOWN_MS },
    })
  } catch {
    showToast(OFFLINE_MESSAGE, true)
  }
}

async function onBibleDone() {
  bibleModalOpen.value = false
  const reading = child.value?.bibleReading
  if (!child.value || !reading) return
  try {
    // advances to the next chapter; null clears the plan at the end of the Bible
    await upsertChild(child.value.id, { bibleReading: completedReading(reading, todayStr.value) })
  } catch {
    showToast(OFFLINE_MESSAGE, true)
  }
}

/** Bonus shown on an assigned chore card: the won amount once done, otherwise the base bonus. */
function choreCardBonus(entry: AssignedEntry): number | null {
  if (!child.value) return null
  if (entry.completed) return choreBonusFor(entry.chore, child.value.id, now.value, weekStartsOn.value) || null
  return entry.chore.bonusCents || null
}

function claimCardBonus(task: ClaimableItem): number | null {
  const claim = claimFor(task)
  if (claim?.completed) return claimBonusFor(task, claimDateStr(task), claim.childId) || null
  return task.bonusCents || null
}

// --- admin mode: edit a chore straight from its card ---
const editDialogOpen = ref(false)
const editingItem = ref<Chore | null>(null)

function openChoreEdit(chore: Chore) {
  editingItem.value = chore
  editDialogOpen.value = true
}

// --- left pane: assigned chores ---
// Snapshot the initial order on mount so completing a chore doesn't reshuffle
let initialOrder: string[] = []

function snapshotOrder(list: AssignedEntry[]) {
  initialOrder = list.map((e) => e.chore.id)
}

function orderIndex(choreId: string) {
  const idx = initialOrder.indexOf(choreId)
  return idx === -1 ? Infinity : idx
}

const assigned = computed(() => {
  if (!child.value) return []
  const list: AssignedEntry[] = []
  for (const chore of chores.value) {
    if (chore.active === false) continue
    if (isClaimableChore(chore)) continue // claimables live in the Extra chores pane
    if (!(chore.assigneeIds || []).includes(child.value.id)) continue
    if (!occursOn(chore, now.value)) continue
    const completion = completions.value[completionIdFor(chore, child.value.id, now.value, weekStartsOn.value)]
    // No-deadline one-offs: hide if completed on a previous day
    if (chore.noDeadline && chore.kind === CHORE_KIND.ONEOFF && completion) {
      const completedDate = completion.completedAt?.toDate()
      if (completedDate && format(completedDate, DATE_FORMAT) !== todayStr.value) continue
    }
    const deadline = chore.noDeadline ? null : deadlineFor(chore, now.value, weekStartsOn.value, timePeriods.value)
    const completed = !!completion
    list.push({
      chore,
      completed,
      late: !!completion?.late,
      overdue: !completed && !chore.noDeadline && !!deadline && now.value > deadline,
      deadline,
    })
  }
  // On first load, snapshot the natural order (overdue, then actionable, then completed by deadline)
  if (initialOrder.length === 0 && list.length > 0) {
    const rank = (e: AssignedEntry) => (e.overdue ? 0 : e.completed ? 2 : 1)
    const sorted = [...list].sort((a, b) => rank(a) - rank(b) || (a.deadline?.getTime() ?? Infinity) - (b.deadline?.getTime() ?? Infinity))
    snapshotOrder(sorted)
  }
  // Keep the initial order stable; new chores (not in snapshot) go to the end
  return list.sort((a, b) => orderIndex(a.chore.id) - orderIndex(b.chore.id))
})

// --- assigned chores grouped into one accordion per time range ---
const assignedGroups = computed(() => groupAssignedByTimeRange(assigned.value, timePeriods.value, now.value))

// --- chore groups nested inside a time-range section ---
// A group block renders as its own accordion inside the slot; it starts open
// until every chore in it (in this slot) is done.
const nestedGroupOpenOverrides = ref<Record<string, boolean>>({})
function isNestedGroupOpen(rangeKey: string, block: GroupBlock) {
  return nestedGroupOpenOverrides.value[`${rangeKey}:${block.groupId}`] ?? block.doneCount < block.totalCount
}
function toggleNestedGroup(rangeKey: string, block: GroupBlock) {
  const key = `${rangeKey}:${block.groupId}`
  nestedGroupOpenOverrides.value = { ...nestedGroupOpenOverrides.value, [key]: !isNestedGroupOpen(rangeKey, block) }
}

/** Frame color for a chore card: group type wins, else the chore's category. */
function frameFor(chore: Chore) {
  return choreFrameKind(chore, choreGroupById(chore.groupId)?.type ?? null)
}

// Accordion open state: ranges we're currently in open by default, the rest
// stay closed; a manual tap overrides the default for that range. A range
// that is fully done collapses instead of staying open on the default — it
// stays open only when someone taps it open (Sarah, 2026-12-11).
const groupOpenOverrides = ref<Record<string, boolean>>({})
function isGroupOpen(group: TimeRangeGroup) {
  return groupOpenOverrides.value[group.key] ?? (group.active && !sectionDone.value[group.key])
}
function toggleGroup(group: TimeRangeGroup) {
  groupOpenOverrides.value = { ...groupOpenOverrides.value, [group.key]: !isGroupOpen(group) }
}

// Sun/moon-style icon for a section header, by the time of day its range
// covers — a quick visual cue so the sections don't all look the same.
function groupIcon(group: TimeRangeGroup): string {
  if (group.key === 'anytime') return 'mdi:clock-outline'
  const hour = Number((group.start ?? group.end ?? '12:00').split(':')[0])
  if (hour >= 5 && hour < 12) return 'mdi:weather-sunny'
  if (hour >= 12 && hour < 17) return 'mdi:weather-partly-cloudy'
  return 'mdi:weather-night'
}

// The section we're currently in is highlighted in the app's selected
// amber (deeper fill + border, like a selected pill; green already means
// completed here). Anytime is always "current", so it keeps normal styling.
function groupIsHighlighted(group: TimeRangeGroup): boolean {
  return group.active && group.key !== 'anytime'
}

let completedThisSession = false

async function toggleChore(entry: AssignedEntry) {
  if (!child.value) return
  if (entry.completed) {
    const ok = await confirm({
      title: 'Mark as not done?',
      message: `Are you sure you want to uncheck "${entry.chore.name}"?`,
      confirmLabel: 'Uncheck',
      cancelLabel: 'Keep it done',
      danger: true,
    })
    if (!ok) return
    const childId = child.value.id
    await withPending(entry.chore.id, () => uncompleteChore(entry.chore, childId, now.value, weekStartsOn.value), () => {})
  } else {
    const childId = child.value.id
    // Set before the write, not in the celebrate callback: Firestore's local
    // snapshot flips the section to done before the write ack lands, and the
    // section/all-done watchers check this flag when that snapshot arrives.
    completedThisSession = true
    await withPending(
      entry.chore.id,
      () => completeChore(entry.chore, childId, now.value, weekStartsOn.value),
      () => {
        if (entry.chore.bonusCents || isJackpot(entry.chore)) {
          celebrateBonus(
            entry.chore,
            choreBonusFor(entry.chore, childId, now.value, weekStartsOn.value),
            completionIdFor(entry.chore, childId, now.value, weekStartsOn.value),
          )
        } else {
          burst.value?.fire(birthdayToday.value ? CONFETTI_MODE.BALLOONS : CONFETTI_MODE.CONFETTI)
        }
      },
    )
  }
}

// The full fireworks celebration plays each time a time-range section
// becomes fully complete — every section gets the same celebration,
// including the last one (there is no separate all-done celebration).
const sectionDone = computed<Record<string, boolean>>(() => {
  const map: Record<string, boolean> = {}
  for (const g of assignedGroups.value) map[g.key] = g.totalCount > 0 && g.doneCount === g.totalCount
  return map
})
watch(sectionDone, (next, prev) => {
  if (!completedThisSession || !prev) return
  for (const key of Object.keys(next)) {
    if (next[key] && prev[key] === false) {
      burst.value?.fire(CONFETTI_MODE.FIREWORKS)
    }
  }
})

// --- right pane: claimable tasks ---
function claimDateStr(task: ClaimableItem): string {
  return claimKeyFor(task, now.value, weekStartsOn.value)
}

function claimFor(task: ClaimableItem) {
  return claims.value[claimIdFor(task, claimDateStr(task))] || null
}

// resolves a claim's owner — a child, or a parent when childId is a parent assignee id
function claimOwner(claim: Claim | null): { name: string; photoURL: string | null } | null {
  if (!claim) return null
  if (isParentAssignee(claim.childId)) return parentAssigneeDisplay(claim.childId, familyMembers.value)
  const c = children.value.find((c) => c.id === claim.childId)
  return c ? { name: c.name, photoURL: c.photoURL || null } : null
}

// claimable chores occurring today that THIS child is eligible to claim
// (restricted claimables are invisible to non-eligible children)
const claimableChores = computed(() => {
  if (!child.value) return []
  const childId = child.value.id
  return chores.value.filter((c) => isClaimableOn(c, now.value, claims.value, claimIdFor, weekStartsOn.value, timePeriods.value, now.value, childId))
})

function claimDeadline(chore: Chore): Date | null {
  return chore.noDeadline ? null : deadlineFor(chore, now.value, weekStartsOn.value, timePeriods.value)
}

// card state helpers for claimable chores
function taskCardProps(task: ClaimableItem) {
  const claim = claimFor(task)
  const mine = !!(claim && child.value && claim.childId === child.value.id)
  const owner = claimOwner(claim)
  return {
    completed: !!claim?.completed,
    claimedByName: claim ? owner?.name || 'someone else' : null,
    claimedByPhoto: claim ? owner?.photoURL || null : null,
    disabled: !!(claim && !mine) && !isAdminMode.value,
  }
}

function canUnclaim(task: ClaimableItem) {
  const claim = claimFor(task)
  if (!claim || claim.completed) return false
  const mine = child.value && claim.childId === child.value.id
  return !!(mine || isAdminMode.value)
}

function unclaimLabel(task: ClaimableItem) {
  const claim = claimFor(task)
  const mine = claim && child.value && claim.childId === child.value.id
  return mine ? 'Remove me' : 'Unassign'
}

async function onTaskTap(task: ClaimableItem) {
  if (!child.value) return
  const claim = claimFor(task)
  if (!claim) {
    const childId = child.value.id
    await withPending(task.id, () => claimTask(task, childId, claimDateStr(task)), () => playSafely(playClaim))
    return
  }
  const mine = claim.childId === child.value.id
  if (mine) {
    if (claim.completed) {
      await withPending(task.id, () => uncompleteClaim(task, claimDateStr(task)), () => {})
    } else {
      await withPending(
        task.id,
        () => completeClaim(task, claimDateStr(task)),
        () => {
          if (task.bonusCents || isJackpot(task)) {
            celebrateBonus(task, claimBonusFor(task, claimDateStr(task), claim.childId), claimJackpotSeed(task, claimDateStr(task), claim.childId))
          } else {
            burst.value?.fire(CONFETTI_MODE.CONFETTI)
          }
        },
      )
    }
    return
  }
  // claimed by another child — locked for kids; admin mode can release the claim
  if (isAdminMode.value) {
    const owner = claimOwner(claim)
    const ok = await confirm({
      title: 'Release claim',
      message: `Release ${owner?.name || 'the other child'}'s claim on "${task.name}"?`,
      confirmLabel: 'Release',
      danger: true,
    })
    if (ok) {
      await unclaimTask(task, claimDateStr(task))
      playSafely(playUnclaim)
    }
  }
}

async function onTaskUnclaim(task: ClaimableItem) {
  const claim = claimFor(task)
  if (!claim || claim.completed) return
  const mine = child.value && claim.childId === child.value.id
  if (mine) {
    await unclaimTask(task, claimDateStr(task))
    playSafely(playUnclaim)
  } else if (isAdminMode.value) {
    const owner = claimOwner(claim)
    const ok = await confirm({
      title: 'Release claim',
      message: `Release ${owner?.name || 'the other child'}'s claim on "${task.name}"?`,
      confirmLabel: 'Release',
      danger: true,
    })
    if (ok) {
      await unclaimTask(task, claimDateStr(task))
      playSafely(playUnclaim)
    }
  }
}
</script>

<template>
  <div class="page-bg">
    <AppHeader />
    <main class="max-w-6xl mx-auto p-4 sm:p-6 flex flex-col gap-4">
      <div class="flex items-center gap-3 flex-wrap">
        <button
          @click="router.push('/')"
          class="w-14 h-14 rounded-full bg-white border-2 border-amber-200 hover:border-amber-400 text-amber-700 cursor-pointer flex items-center justify-center shrink-0"
          aria-label="Back"
        >
          <Icon icon="mdi:chevron-left" class="w-7 h-7" />
        </button>
        <img
          v-if="child?.photoURL"
          :src="child.photoURL"
          alt=""
          class="w-12 h-12 rounded-full object-cover border-2 border-amber-200"
        />
        <h1 class="heading-page">{{ child?.name || 'Loading…' }}</h1>
        <button
          v-if="bibleDue"
          type="button"
          :disabled="bibleLocked"
          @click="bibleModalOpen = true"
          class="flex items-center gap-2 px-4 py-2 rounded-full font-bold text-sm border-2 transition-colors"
          :class="bibleButtonClass"
        >
          <Icon :icon="bibleDue.done ? 'mdi:check-circle' : 'mdi:book-open-variant'" class="w-5 h-5" />
          {{ bibleDue.book }} {{ bibleDue.chapter }}
          <span v-if="!bibleDue.done && bibleRetryMs > 0" class="flex items-center gap-1 text-xs font-semibold">
            <Icon icon="mdi:timer-outline" class="w-4 h-4" />
            {{ bibleRetrySeconds }}s
          </span>
        </button>
        <BankAccounts v-if="child" :child="child" class="w-full sm:w-auto sm:ml-auto" />
      </div>

      <div class="grid gap-6 lg:grid-cols-2">
        <!-- left: assigned chores -->
        <section class="flex flex-col gap-3 min-w-0">
          <h2 class="heading-section">My chores</h2>
          <EmptyState
            v-if="!choresLoading && assigned.length === 0"
            compact
            title="No chores right now"
            subtitle="Enable Parent mode and go to Schedule to add chores."
          />
          <div
            v-for="group in assignedGroups"
            :key="group.key"
            class="rounded-2xl border-2 bg-white overflow-hidden"
            :class="groupIsHighlighted(group) ? 'border-amber-500' : 'border-amber-200'"
          >
            <button
              type="button"
              @click="toggleGroup(group)"
              class="w-full flex items-center gap-2 px-4 py-3 transition-colors cursor-pointer"
              :class="groupIsHighlighted(group) ? 'bg-amber-100 hover:bg-amber-200' : 'bg-amber-50 hover:bg-amber-100'"
              :aria-expanded="isGroupOpen(group)"
            >
              <Icon :icon="groupIcon(group)" class="w-7 h-7 shrink-0" :class="groupIsHighlighted(group) ? 'text-amber-700' : 'group-icon'" />
              <span class="flex flex-col items-start min-w-0">
                <span class="text-lg font-extrabold accordion-title leading-tight">{{ group.name ?? group.label }}</span>
                <span v-if="group.name" class="text-xs accordion-tag">{{ group.label }}</span>
              </span>
              <span
                v-if="group.totalCount > 0 && group.doneCount === group.totalCount"
                class="ml-auto shrink-0 bg-green-500 text-white p-1.5 rounded-full flex items-center justify-center"
                aria-label="All done"
              >
                <Icon icon="mdi:check" class="w-4 h-4" />
              </span>
              <span v-else class="ml-auto shrink-0 bg-white border border-amber-200 accordion-tag text-xs font-bold px-2.5 py-1 rounded-full">
                {{ group.doneCount }} / {{ group.totalCount }} done
              </span>
              <Icon :icon="isGroupOpen(group) ? 'mdi:chevron-up' : 'mdi:chevron-down'" class="w-5 h-5 text-amber-700 shrink-0" />
            </button>
            <div v-if="isGroupOpen(group)" class="flex flex-col gap-3 p-3">
              <template v-for="block in group.blocks" :key="block.type === 'group' ? block.groupId : block.entry.chore.id">
                <ChoreCard
                  v-if="block.type === 'chore'"
                  :name="block.entry.chore.name"
                  :icon-name="block.entry.chore.iconName"
                  :photo-url="block.entry.chore.photoURL"
                  :video-url="block.entry.chore.videoURL"
                  :video-thumb-url="block.entry.chore.videoThumbURL"
                  :deadline="block.entry.deadline"
                  :completed="block.entry.completed"
                  :pending="isPending(block.entry.chore.id)"
                  :late="block.entry.late"
                  :overdue="block.entry.overdue"
                  :disabled="!group.started"
                  :oneoff="block.entry.chore.kind === CHORE_KIND.ONEOFF"
                  :frame="frameFor(block.entry.chore)"
                  :bonus-cents="choreCardBonus(block.entry)"
                  :mystery-bonus="isJackpot(block.entry.chore) && !block.entry.completed"
                  :variant="CARD_VARIANT.CHORE"
                  :editable="isAdminMode"
                  @toggle="toggleChore(block.entry)"
                  @edit="openChoreEdit(block.entry.chore)"
                  @photo-click="lightboxSrc = block.entry.chore.photoURL || null"
                  @video-click="lightboxVideoSrc = block.entry.chore.videoURL || null"
                />
                <!-- nested chore-group accordion inside this time slot -->
                <div
                  v-else
                  class="rounded-2xl border-2 overflow-hidden"
                  :class="CHORE_GROUP_ACCENT[choreGroupById(block.groupId)?.type ?? 'tidy'].border"
                >
                  <button
                    type="button"
                    @click="toggleNestedGroup(group.key, block)"
                    class="w-full flex items-center gap-2 px-3 py-2.5 transition-colors cursor-pointer"
                    :class="CHORE_GROUP_ACCENT[choreGroupById(block.groupId)?.type ?? 'tidy'].header"
                    :aria-expanded="isNestedGroupOpen(group.key, block)"
                  >
                    <span class="font-extrabold text-amber-900">{{ choreGroupById(block.groupId)?.name || 'Group' }}</span>
                    <span
                      class="shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full"
                      :class="CHORE_GROUP_ACCENT[choreGroupById(block.groupId)?.type ?? 'tidy'].chip"
                    >
                      {{ choreGroupById(block.groupId)?.type }}
                    </span>
                    <span
                      v-if="block.totalCount > 0 && block.doneCount === block.totalCount"
                      class="ml-auto shrink-0 bg-green-500 text-white p-1 rounded-full flex items-center justify-center"
                      aria-label="All done"
                    >
                      <Icon icon="mdi:check" class="w-3.5 h-3.5" />
                    </span>
                    <span v-else class="ml-auto shrink-0 bg-white border border-amber-200 text-amber-600 text-xs font-bold px-2 py-0.5 rounded-full">
                      {{ block.doneCount }} / {{ block.totalCount }} done
                    </span>
                    <Icon :icon="isNestedGroupOpen(group.key, block) ? 'mdi:chevron-up' : 'mdi:chevron-down'" class="w-5 h-5 text-amber-700 shrink-0" />
                  </button>
                  <div v-if="isNestedGroupOpen(group.key, block)" class="flex flex-col gap-3 p-3">
                    <ChoreCard
                      v-for="entry in block.entries"
                      :key="entry.chore.id"
                      :name="entry.chore.name"
                      :icon-name="entry.chore.iconName"
                      :photo-url="entry.chore.photoURL"
                      :video-url="entry.chore.videoURL"
                      :video-thumb-url="entry.chore.videoThumbURL"
                      :deadline="entry.deadline"
                      :completed="entry.completed"
                      :pending="isPending(entry.chore.id)"
                      :late="entry.late"
                      :overdue="entry.overdue"
                      :disabled="!group.started"
                      :oneoff="entry.chore.kind === CHORE_KIND.ONEOFF"
                      :frame="frameFor(entry.chore)"
                      :bonus-cents="choreCardBonus(entry)"
                      :mystery-bonus="isJackpot(entry.chore) && !entry.completed"
                      :variant="CARD_VARIANT.CHORE"
                      :editable="isAdminMode"
                      @toggle="toggleChore(entry)"
                      @edit="openChoreEdit(entry.chore)"
                      @photo-click="lightboxSrc = entry.chore.photoURL || null"
                      @video-click="lightboxVideoSrc = entry.chore.videoURL || null"
                    />
                  </div>
                </div>
              </template>
            </div>
          </div>
        </section>

        <!-- right: claimable chores -->
        <section class="flex flex-col gap-6 min-w-0">
          <div v-if="!choresLoading" class="flex flex-col gap-3">
            <h2 class="heading-section">Extra chores</h2>
            <EmptyState
              v-if="claimableChores.length === 0"
              compact
              title="Nothing to claim right now"
              subtitle="Enable Parent mode and go to Schedule to add extra chores."
            />
            <ChoreCard
              v-for="task in claimableChores"
              :key="task.id"
              :name="task.name"
              :icon-name="task.iconName"
              :photo-url="task.photoURL"
              :video-url="task.videoURL"
              :video-thumb-url="task.videoThumbURL"
              :bonus-cents="claimCardBonus(task)"
              :mystery-bonus="isJackpot(task) && !claimFor(task)?.completed"
              :oneoff="task.kind === CHORE_KIND.ONEOFF"
              :deadline="claimDeadline(task)"
              :frame="frameFor(task)"
              :variant="CARD_VARIANT.TASK"
              v-bind="taskCardProps(task)"
              :pending="isPending(task.id)"
              :can-unassign="canUnclaim(task)"
              :unassign-label="unclaimLabel(task)"
              :editable="isAdminMode"
              @toggle="onTaskTap(task)"
              @edit="openChoreEdit(task)"
              @photo-click="lightboxSrc = task.photoURL || null"
              @video-click="lightboxVideoSrc = task.videoURL || null"
              @unassign="onTaskUnclaim(task)"
            />
          </div>
        </section>
      </div>
    </main>

    <!-- bonus toast -->
    <Teleport to="body">
      <div
        v-if="toast"
        class="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] text-white font-bold text-lg px-6 py-3 rounded-full shadow-lg"
        :class="toast.error ? 'bg-red-500' : 'bg-amber-500'"
      >
        {{ toast.message }}
      </div>
    </Teleport>

    <ChoreFormDialog
      :open="editDialogOpen"
      :item="editingItem"
      @close="editDialogOpen = false"
    />

    <ConfettiBurst ref="burst" :birthday="birthdayToday" />
    <JackpotWheel
      :jackpot="wheel?.jackpot ?? null"
      :min-cents="wheel?.minCents ?? 0"
      :max-cents="wheel?.maxCents ?? 0"
      :chore-name="wheel?.name"
      @done="onWheelDone"
    />
    <BibleChapterModal
      :open="bibleModalOpen"
      :book="bibleDue?.book || ''"
      :chapter="bibleDue?.chapter || 1"
      :child-name="child?.name"
      :verse-check="bibleVerseCheck"
      @done="onBibleDone"
      @wrong="onBibleWrong"
      @close="bibleModalOpen = false"
    />
    <PhotoLightbox
      :open="!!lightboxSrc || !!lightboxVideoSrc"
      :src="lightboxSrc || undefined"
      :video-src="lightboxVideoSrc || undefined"
      @close="lightboxSrc = null; lightboxVideoSrc = null"
    />
  </div>
</template>
