<script setup lang="ts">
import { ref, computed } from 'vue'
import { Icon } from '@iconify/vue'
import { CHORE_GROUP_ACCENT } from '../lib/constants'
import { groupAccordionDefaultOpen, type GroupBlock } from '../lib/time-groups'
import { choreGroupById } from '../composables/useChoreGroups'
import type { AssignedEntry } from '../types/firebase'

/**
 * A chore group's accordion nested inside a time slot, shared by the child
 * view and the parent My Chores view. Starts open until every chore in the
 * block is done; a manual tap overrides the default. The block only exists
 * when the doer has chores in the group (in this slot), so an empty group
 * never renders. Entries render through the default scoped slot.
 */
const props = defineProps<{
  block: GroupBlock
}>()

const group = computed(() => choreGroupById(props.block.groupId))
const accent = computed(() => CHORE_GROUP_ACCENT[group.value?.type ?? 'tidy'])

const openOverride = ref<boolean | null>(null)
const open = computed(() => openOverride.value ?? groupAccordionDefaultOpen(props.block))
function toggle() {
  openOverride.value = !open.value
}

defineSlots<{
  default(props: { entry: AssignedEntry }): unknown
}>()
</script>

<template>
  <div class="rounded-2xl border-2 overflow-hidden" :class="accent.border">
    <button
      type="button"
      @click="toggle"
      class="w-full flex items-center gap-2 px-3 py-2.5 transition-colors cursor-pointer"
      :class="accent.header"
      :aria-expanded="open"
    >
      <span
        class="shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full"
        :class="accent.chip"
      >
        {{ group?.type }}
      </span>
      <span class="font-extrabold text-amber-900">{{ group?.name || 'Group' }}</span>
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
      <Icon :icon="open ? 'mdi:chevron-up' : 'mdi:chevron-down'" class="w-5 h-5 text-amber-700 shrink-0" />
    </button>
    <div v-if="open" class="flex flex-col gap-3 p-3">
      <template v-for="entry in block.entries" :key="entry.chore.id">
        <slot :entry="entry" />
      </template>
    </div>
  </div>
</template>
