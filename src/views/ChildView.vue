<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Icon } from '@iconify/vue'
import { CONFETTI_MODE, BIBLE_RETRY_COOLDOWN_MS, OFFLINE_MESSAGE } from '../lib/constants'
import { currentAge, isBirthdayToday, isYoungChild } from '../lib/birthday'
import { filterAvailableNow, sortYoungChildFlatList } from '../lib/time-groups'
import { timePeriods } from '../composables/useTimePeriods'
import { choreGroupById } from '../composables/useChoreGroups'
import { completedReading, bibleRetryRemainingMs, dueChapter } from '../lib/bible'
import { children, upsertChild } from '../composables/useChildren'
import { choresLoading } from '../composables/useChores'
import { useDoerChores } from '../composables/useDoerChores'
import { useIdleTimeout } from '../composables/useIdleTimeout'
import AppHeader from '../components/AppHeader.vue'
import BankAccounts from '../components/BankAccounts.vue'
import TimeSlotAccordion from '../components/TimeSlotAccordion.vue'
import ChoreGroupAccordion from '../components/ChoreGroupAccordion.vue'
import AssignedChoreCard from '../components/AssignedChoreCard.vue'
import ClaimableChoreCard from '../components/ClaimableChoreCard.vue'
import EmptyState from '../components/EmptyState.vue'
import ConfettiBurst from '../components/ConfettiBurst.vue'
import JackpotWheel from '../components/JackpotWheel.vue'
import BibleChapterModal from '../components/BibleChapterModal.vue'
import PhotoLightbox from '../components/PhotoLightbox.vue'
import ChoreFormDialog from '../components/ChoreFormDialog.vue'
import type { Chore, AssignedEntry, ClaimableItem } from '../types/firebase'

const route = useRoute()
const router = useRouter()
const child = computed(() => children.value.find((c) => c.id === route.params.id))

const bibleModalOpen = ref(false)
useIdleTimeout(bibleModalOpen)

// All chore behavior (assigned groups, claimables, completion/claim
// interactions, celebrations) is shared with the parent My Chores view via
// useDoerChores — this view supplies the child's identity and page chrome.
const {
  now,
  todayStr,
  burst,
  toast,
  showToast,
  isPending,
  wheel,
  onWheelDone,
  assigned,
  assignedGroups,
  toggleChore,
  resetOrder,
  choreCardBonus,
  claimableChores,
  claimCardBonus,
  claimDeadline,
  taskCardProps,
  canUnclaim,
  unclaimLabel,
  onTaskTap,
  onTaskUnclaim,
  frameFor,
} = useDoerChores({
  assigneeId: computed(() => child.value?.id ?? ''),
  showOwnClaimName: true,
  plainCelebrationMode: () => (birthdayToday.value ? CONFETTI_MODE.BALLOONS : CONFETTI_MODE.CONFETTI),
})

const birthdayToday = computed(() => !!child.value?.birthdate && isBirthdayToday(child.value.birthdate, now.value))

// David's rule (2026-12-26): children 4 and under get the simple page —
// one flat list of the chores available right now, no time-slot accordions
// and no not-yet-available chores. Older children keep the accordions.
// The flat list is ordered hygiene, tidy, regular, cleaning (see
// sortYoungChildFlatList) — that order applies to this list only.
const youngChild = computed(() => !!child.value?.birthdate && isYoungChild(child.value.birthdate, now.value))
const availableAssigned = computed(() =>
  sortYoungChildFlatList(filterAvailableNow(assigned.value, timePeriods.value, now.value), (chore) =>
    choreGroupById(chore.groupId)?.type ?? null,
  ),
)

watch(() => route.params.id, () => {
  resetOrder()
})

const lightboxSrc = ref<string | null>(null)
const lightboxVideoSrc = ref<string | null>(null)

// --- admin mode: edit a chore straight from its card ---
const editDialogOpen = ref(false)
const editingItem = ref<Chore | null>(null)

function openChoreEdit(chore: Chore) {
  editingItem.value = chore
  editDialogOpen.value = true
}

function onAssignedPhoto(entry: AssignedEntry) {
  lightboxSrc.value = entry.chore.photoURL || null
}
function onAssignedVideo(entry: AssignedEntry) {
  lightboxVideoSrc.value = entry.chore.videoURL || null
}
function onClaimablePhoto(task: ClaimableItem) {
  lightboxSrc.value = task.photoURL || null
}
function onClaimableVideo(task: ClaimableItem) {
  lightboxVideoSrc.value = task.videoURL || null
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
            v-if="!choresLoading && (youngChild ? availableAssigned.length === 0 : assigned.length === 0)"
            compact
            title="No chores right now"
            subtitle="Enable Parent mode and go to Schedule to add chores."
          />
          <!-- young children (4 and under): one flat list of what's available now -->
          <template v-if="youngChild">
            <AssignedChoreCard
              v-for="entry in availableAssigned"
              :key="entry.chore.id"
              :entry="entry"
              :pending="isPending(entry.chore.id)"
              :bonus-cents="choreCardBonus(entry)"
              :frame="frameFor(entry.chore)"
              @toggle="toggleChore"
              @edit="(e) => openChoreEdit(e.chore)"
              @photo-click="onAssignedPhoto"
              @video-click="onAssignedVideo"
            />
          </template>
          <TimeSlotAccordion v-if="!youngChild" v-for="group in assignedGroups" :key="group.key" :group="group">
            <template #default="{ block }">
              <AssignedChoreCard
                v-if="block.type === 'chore'"
                :entry="block.entry"
                :pending="isPending(block.entry.chore.id)"
                :disabled="!group.started"
                :bonus-cents="choreCardBonus(block.entry)"
                :frame="frameFor(block.entry.chore)"
                @toggle="toggleChore"
                @edit="(entry) => openChoreEdit(entry.chore)"
                @photo-click="onAssignedPhoto"
                @video-click="onAssignedVideo"
              />
              <!-- nested chore-group accordion inside this time slot -->
              <ChoreGroupAccordion v-else :block="block">
                <template #default="{ entry }">
                  <AssignedChoreCard
                    :entry="entry"
                    :pending="isPending(entry.chore.id)"
                    :disabled="!group.started"
                    :bonus-cents="choreCardBonus(entry)"
                    :frame="frameFor(entry.chore)"
                    @toggle="toggleChore"
                    @edit="(e) => openChoreEdit(e.chore)"
                    @photo-click="onAssignedPhoto"
                    @video-click="onAssignedVideo"
                  />
                </template>
              </ChoreGroupAccordion>
            </template>
          </TimeSlotAccordion>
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
            <ClaimableChoreCard
              v-for="task in claimableChores"
              :key="task.id"
              :task="task"
              :card-props="taskCardProps(task)"
              :pending="isPending(task.id)"
              :bonus-cents="claimCardBonus(task)"
              :deadline="claimDeadline(task)"
              :frame="frameFor(task)"
              :can-unassign="canUnclaim(task)"
              :unassign-label="unclaimLabel(task)"
              @toggle="onTaskTap"
              @edit="openChoreEdit"
              @photo-click="onClaimablePhoto"
              @video-click="onClaimableVideo"
              @unassign="onTaskUnclaim"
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
