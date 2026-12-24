<script setup lang="ts">
import { CHORE_KIND, CARD_VARIANT, type ChoreFrameKind } from '../lib/constants'
import { isJackpot } from '../lib/jackpot'
import { isAdminMode } from '../composables/useAdminMode'
import ChoreCard from './ChoreCard.vue'
import type { AssignedEntry } from '../types/firebase'

/**
 * One assigned chore's card, as rendered by both doer pages (child view and
 * parent My Chores) — standalone in a time slot or inside a group accordion.
 * Owns the AssignedEntry → ChoreCard prop mapping so the two views can't
 * drift; interactions bubble up as events carrying the entry.
 */
withDefaults(defineProps<{
  entry: AssignedEntry
  pending?: boolean
  /** Read-only until the containing time slot has started. */
  disabled?: boolean
  bonusCents?: number | null
  frame?: ChoreFrameKind | null
}>(), {
  pending: false,
  disabled: false,
  bonusCents: null,
  frame: null,
})
const emit = defineEmits<{
  toggle: [entry: AssignedEntry]
  edit: [entry: AssignedEntry]
  'photo-click': [entry: AssignedEntry]
  'video-click': [entry: AssignedEntry]
}>()
</script>

<template>
  <ChoreCard
    :name="entry.chore.name"
    :icon-name="entry.chore.iconName"
    :photo-url="entry.chore.photoURL"
    :video-url="entry.chore.videoURL"
    :video-thumb-url="entry.chore.videoThumbURL"
    :deadline="entry.deadline"
    :completed="entry.completed"
    :pending="pending"
    :late="entry.late"
    :overdue="entry.overdue"
    :disabled="disabled"
    :oneoff="entry.chore.kind === CHORE_KIND.ONEOFF"
    :frame="frame"
    :bonus-cents="bonusCents"
    :mystery-bonus="isJackpot(entry.chore) && !entry.completed"
    :variant="CARD_VARIANT.CHORE"
    :editable="isAdminMode"
    @toggle="emit('toggle', entry)"
    @edit="emit('edit', entry)"
    @photo-click="emit('photo-click', entry)"
    @video-click="emit('video-click', entry)"
  />
</template>
