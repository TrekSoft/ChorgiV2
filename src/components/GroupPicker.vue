<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { Icon } from '@iconify/vue'
import { CHORE_GROUP_ACCENT } from '../lib/constants'
import { pickerGroups, filterGroupsByName } from '../lib/chore-groups'
import type { ChoreGroup } from '../types/firebase'

const props = withDefaults(defineProps<{
  modelValue: string | null
  /** All chore groups (any active state); the picker filters/sorts them. */
  groups?: ChoreGroup[]
}>(), {
  groups: () => [],
})
const emit = defineEmits<{ 'update:modelValue': [id: string | null] }>()

const open = ref(false)
const query = ref('')
const filterInput = ref<HTMLInputElement | null>(null)

const options = computed(() => pickerGroups(props.groups))
const filtered = computed(() => filterGroupsByName(options.value, query.value))
// display lookup spans every group, so a chore in a since-deactivated group
// still shows its group's name
const selected = computed(() => props.groups.find((g) => g.id === props.modelValue) ?? null)

watch(open, (isOpen) => {
  if (isOpen) {
    query.value = ''
    nextTick(() => filterInput.value?.focus())
  }
})

function choose(id: string | null) {
  emit('update:modelValue', id)
  open.value = false
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="input-field w-full flex items-center gap-2 !py-0">
      <button
        type="button"
        class="flex items-center gap-2 flex-1 min-w-0 py-2.5 text-left cursor-pointer"
        :aria-expanded="open"
        @click="open = !open"
      >
        <Icon icon="mdi:folder-outline" class="w-5 h-5 shrink-0 text-amber-500" />
        <span
          v-if="selected"
          class="shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full"
          :class="CHORE_GROUP_ACCENT[selected.type].chip"
        >
          {{ selected.type }}
        </span>
        <span v-if="selected" class="font-bold text-amber-900 truncate">{{ selected.name }}</span>
        <span v-else class="text-amber-400">No group</span>
      </button>
      <button
        v-if="selected"
        type="button"
        class="shrink-0 w-6 h-6 rounded-full hover:bg-amber-100 text-amber-500 flex items-center justify-center cursor-pointer"
        title="Clear group"
        aria-label="Clear group"
        @click="choose(null)"
      >
        <Icon icon="mdi:close" class="w-4 h-4" />
      </button>
      <Icon
        icon="mdi:chevron-down"
        class="w-5 h-5 shrink-0 text-amber-500 transition-transform pointer-events-none"
        :class="open ? 'rotate-180' : ''"
      />
    </div>

    <div v-if="open" class="rounded-xl border-2 border-amber-200 overflow-hidden">
      <div class="relative border-b border-amber-100">
        <Icon icon="mdi:magnify" class="w-5 h-5 text-amber-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref="filterInput"
          v-model="query"
          type="text"
          placeholder="Type to filter groups…"
          class="w-full !pl-9 pr-3 py-2.5 outline-none text-amber-900 placeholder:text-amber-300 bg-white"
          @keydown.escape="open = false"
        />
      </div>
      <div class="max-h-56 overflow-y-auto bg-white">
        <button
          type="button"
          class="w-full flex items-center gap-2 px-3 py-2.5 text-left cursor-pointer hover:bg-amber-50"
          :class="!selected ? 'bg-amber-50' : ''"
          @click="choose(null)"
        >
          <Icon icon="mdi:folder-off-outline" class="w-5 h-5 shrink-0 text-amber-400" />
          <span class="text-amber-600 font-medium">No group</span>
          <Icon v-if="!selected" icon="mdi:check" class="w-5 h-5 ml-auto shrink-0 text-amber-600" />
        </button>
        <button
          v-for="group in filtered"
          :key="group.id"
          type="button"
          class="w-full flex items-center gap-2 px-3 py-2.5 text-left cursor-pointer hover:bg-amber-50"
          :class="group.id === modelValue ? 'bg-amber-50' : ''"
          @click="choose(group.id)"
        >
          <Icon icon="mdi:folder-outline" class="w-5 h-5 shrink-0 text-amber-500" />
          <span
            class="shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full"
            :class="CHORE_GROUP_ACCENT[group.type].chip"
          >
            {{ group.type }}
          </span>
          <span class="font-bold text-amber-900 truncate">{{ group.name }}</span>
          <Icon v-if="group.id === modelValue" icon="mdi:check" class="w-5 h-5 ml-auto shrink-0 text-amber-600" />
        </button>
        <p v-if="filtered.length === 0" class="px-3 py-2.5 text-sm text-amber-400">
          {{ options.length === 0 ? 'No chore groups yet.' : 'No groups match.' }}
        </p>
      </div>
    </div>
  </div>
</template>
