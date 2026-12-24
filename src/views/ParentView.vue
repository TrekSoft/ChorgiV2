<script setup lang="ts">
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { Icon } from '@iconify/vue'
import { PARENT_ASSIGNEE_PREFIX } from '../lib/constants'
import { isBirthdayToday } from '../lib/birthday'
import { member } from '../composables/useFamily'
import { currentUser } from '../composables/useAuth'
import { choresLoading } from '../composables/useChores'
import { useDoerChores } from '../composables/useDoerChores'
import { useIdleTimeout } from '../composables/useIdleTimeout'
import AppHeader from '../components/AppHeader.vue'
import TimeSlotAccordion from '../components/TimeSlotAccordion.vue'
import ChoreGroupAccordion from '../components/ChoreGroupAccordion.vue'
import AssignedChoreCard from '../components/AssignedChoreCard.vue'
import ClaimableChoreCard from '../components/ClaimableChoreCard.vue'
import EmptyState from '../components/EmptyState.vue'
import ConfettiBurst from '../components/ConfettiBurst.vue'
import JackpotWheel from '../components/JackpotWheel.vue'
import PhotoLightbox from '../components/PhotoLightbox.vue'
import ChoreFormDialog from '../components/ChoreFormDialog.vue'
import type { Chore, AssignedEntry, ClaimableItem } from '../types/firebase'

const router = useRouter()

useIdleTimeout()

const meAssigneeId = computed(() => PARENT_ASSIGNEE_PREFIX + (currentUser.value?.uid || ''))
const parentName = computed(() => member.value?.name || 'Me')
const parentPhoto = computed(() => member.value?.photoURL || null)

// All chore behavior (assigned groups, claimables, completion/claim
// interactions, celebrations) is shared with the child view via
// useDoerChores — this view supplies the parent's identity and page chrome,
// so My Chores here works exactly like a child's My Chores.
const {
  now,
  burst,
  toast,
  isPending,
  wheel,
  onWheelDone,
  assigned,
  assignedGroups,
  toggleChore,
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
  assigneeId: meAssigneeId,
})

const birthdayToday = computed(() => !!member.value?.birthdate && isBirthdayToday(member.value.birthdate, now.value))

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
</script>

<template>
  <div class="page-bg">
    <AppHeader />
    <main class="max-w-6xl mx-auto p-4 sm:p-6 flex flex-col gap-4">
      <div class="flex items-center gap-3">
        <button
          @click="router.push('/')"
          class="w-14 h-14 rounded-full bg-white border-2 border-sky-200 hover:border-sky-400 text-sky-700 cursor-pointer flex items-center justify-center shrink-0"
          aria-label="Back"
        >
          <Icon icon="mdi:chevron-left" class="w-7 h-7" />
        </button>
        <img
          v-if="parentPhoto"
          :src="parentPhoto"
          alt=""
          class="w-12 h-12 rounded-full object-cover border-2 border-sky-200"
        />
        <h1 class="heading-page">{{ parentName }}</h1>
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
          <TimeSlotAccordion v-for="group in assignedGroups" :key="group.key" :group="group">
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
    <PhotoLightbox
      :open="!!lightboxSrc || !!lightboxVideoSrc"
      :src="lightboxSrc || undefined"
      :video-src="lightboxVideoSrc || undefined"
      @close="lightboxSrc = null; lightboxVideoSrc = null"
    />
  </div>
</template>
