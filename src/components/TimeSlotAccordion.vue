<script setup lang="ts">
import { ref, computed } from 'vue'
import { Icon } from '@iconify/vue'
import { slotAccordionDefaultOpen, type TimeBlock, type TimeRangeGroup } from '../lib/time-groups'

/**
 * One time range's accordion on a doer page (child view and parent
 * My Chores share it): period name + range label header, done count, and
 * the slot's render blocks through the default scoped slot. The slot we're
 * currently in starts open and is highlighted; a fully-done slot collapses
 * instead of staying open; a manual tap overrides the default.
 */
const props = defineProps<{
  group: TimeRangeGroup
}>()

const openOverride = ref<boolean | null>(null)
const open = computed(() => openOverride.value ?? slotAccordionDefaultOpen(props.group))
function toggle() {
  openOverride.value = !open.value
}

// The slot we're currently in is highlighted in the app's selected amber
// (deeper fill + border, like a selected pill; green already means
// completed here). Anytime is always "current", so it keeps normal styling.
const highlighted = computed(() => props.group.active && props.group.key !== 'anytime')

// Sun/moon-style icon for the header, by the time of day the range covers —
// a quick visual cue so the sections don't all look the same.
const icon = computed(() => {
  if (props.group.key === 'anytime') return 'mdi:clock-outline'
  const hour = Number((props.group.start ?? props.group.end ?? '12:00').split(':')[0])
  if (hour >= 5 && hour < 12) return 'mdi:weather-sunny'
  if (hour >= 12 && hour < 17) return 'mdi:weather-partly-cloudy'
  return 'mdi:weather-night'
})

defineSlots<{
  default(props: { block: TimeBlock; group: TimeRangeGroup }): unknown
}>()
</script>

<template>
  <div
    class="rounded-2xl border-2 bg-white overflow-hidden"
    :class="highlighted ? 'border-amber-500' : 'border-amber-200'"
  >
    <button
      type="button"
      @click="toggle"
      class="w-full flex items-center gap-2 px-4 py-3 transition-colors cursor-pointer"
      :class="highlighted ? 'bg-amber-100 hover:bg-amber-200' : 'bg-amber-50 hover:bg-amber-100'"
      :aria-expanded="open"
    >
      <Icon :icon="icon" class="w-7 h-7 shrink-0" :class="highlighted ? 'text-amber-700' : 'group-icon'" />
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
      <Icon :icon="open ? 'mdi:chevron-up' : 'mdi:chevron-down'" class="w-5 h-5 text-amber-700 shrink-0" />
    </button>
    <div v-if="open" class="flex flex-col gap-3 p-3">
      <template v-for="block in group.blocks" :key="block.type === 'group' ? block.groupId : block.entry.chore.id">
        <slot :block="block" :group="group" />
      </template>
    </div>
  </div>
</template>
