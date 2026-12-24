<script setup lang="ts">
import { CHORE_KIND, CARD_VARIANT, type ChoreFrameKind } from '../lib/constants'
import { isJackpot } from '../lib/jackpot'
import { isAdminMode } from '../composables/useAdminMode'
import ChoreCard from './ChoreCard.vue'
import type { Chore } from '../types/firebase'

/**
 * One claimable chore's card in the "Extra chores" pane, shared by the
 * child view and the parent My Chores view. Owns the claimable Chore →
 * ChoreCard prop mapping; claim state arrives precomputed via `cardProps`
 * (from useDoerChores' taskCardProps) and interactions bubble up as events
 * carrying the task.
 */
withDefaults(defineProps<{
  task: Chore
  cardProps: { completed: boolean; claimedByName: string | null; claimedByPhoto: string | null; disabled: boolean }
  pending?: boolean
  bonusCents?: number | null
  deadline?: Date | null
  frame?: ChoreFrameKind | null
  canUnassign?: boolean
  unassignLabel?: string
}>(), {
  pending: false,
  bonusCents: null,
  deadline: null,
  frame: null,
  canUnassign: false,
  unassignLabel: 'Remove me',
})
const emit = defineEmits<{
  toggle: [task: Chore]
  edit: [task: Chore]
  'photo-click': [task: Chore]
  'video-click': [task: Chore]
  unassign: [task: Chore]
}>()
</script>

<template>
  <ChoreCard
    :name="task.name"
    :icon-name="task.iconName"
    :photo-url="task.photoURL"
    :video-url="task.videoURL"
    :video-thumb-url="task.videoThumbURL"
    :bonus-cents="bonusCents"
    :mystery-bonus="isJackpot(task) && !cardProps.completed"
    :oneoff="task.kind === CHORE_KIND.ONEOFF"
    :deadline="deadline"
    :frame="frame"
    :variant="CARD_VARIANT.TASK"
    :completed="cardProps.completed"
    :claimed-by-name="cardProps.claimedByName"
    :claimed-by-photo="cardProps.claimedByPhoto"
    :disabled="cardProps.disabled"
    :pending="pending"
    :can-unassign="canUnassign"
    :unassign-label="unassignLabel"
    :editable="isAdminMode"
    @toggle="emit('toggle', task)"
    @edit="emit('edit', task)"
    @photo-click="emit('photo-click', task)"
    @video-click="emit('video-click', task)"
    @unassign="emit('unassign', task)"
  />
</template>
