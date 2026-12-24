<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue'
import { upsertChoreGroup, removeChoreGroup } from '../composables/useChoreGroups'
import { useDialog } from '../composables/useDialog'
import { CHORE_GROUP_TYPE, CHORE_GROUP_TYPE_LABELS, CHORE_FRAME_DOT_CLASS, type ChoreGroupType } from '../lib/constants'
import type { ChoreGroup } from '../types/firebase'

const props = withDefaults(defineProps<{
  open: boolean
  item?: ChoreGroup | null
}>(), {
  item: null,
})
const emit = defineEmits<{ close: []; saved: [groupId: string] }>()

const { confirm, alert } = useDialog()

const saving = ref(false)
const name = ref('')
const groupType = ref<ChoreGroupType>(CHORE_GROUP_TYPE.TIDY)

watch(() => props.open, (open) => {
  document.body.style.overflow = open ? 'hidden' : ''
  if (open) {
    name.value = props.item?.name || ''
    groupType.value = props.item?.type || CHORE_GROUP_TYPE.TIDY
  }
}, { immediate: true })

onUnmounted(() => {
  document.body.style.overflow = ''
})

const title = computed(() => `${props.item ? 'Edit' : 'New'} chore group`)
const valid = computed(() => name.value.trim().length > 0)

async function onSubmit() {
  if (!valid.value || saving.value) return
  saving.value = true
  try {
    const id = await upsertChoreGroup(props.item?.id || null, {
      name: name.value.trim(),
      type: groupType.value,
    })
    emit('saved', id)
    emit('close')
  } catch (e) {
    console.error('Failed to save group', e)
    alert({
      title: 'Save failed',
      message: `Failed to save: ${(e as Error).message}`,
    })
  } finally {
    saving.value = false
  }
}

async function onDelete() {
  if (!props.item) return
  const ok = await confirm({
    title: 'Delete group',
    message: `Delete the group "${props.item.name}" and every chore in it? This cannot be undone.`,
    confirmLabel: 'Delete',
    danger: true,
  })
  if (!ok) return
  await removeChoreGroup(props.item.id)
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="dialog-overlay" @click.self="emit('close')">
      <div class="dialog-container max-w-md w-full flex flex-col overflow-hidden">
        <div class="px-4 py-3 min-[1400px]:px-6 min-[1400px]:py-4 flex items-center justify-between shrink-0 border-b border-amber-200">
          <h2 class="text-lg min-[1400px]:text-xl font-bold text-amber-900">{{ title }}</h2>
          <button
            v-if="item"
            @click="onDelete"
            class="btn-danger-text"
          >
            Delete
          </button>
        </div>
        <form @submit.prevent="onSubmit" class="px-4 pt-3 pb-4 min-[1400px]:px-6 flex flex-col gap-4">
          <label class="flex flex-col gap-1">
            <span class="form-label">Name</span>
            <input v-model="name" type="text" class="input-field" placeholder="e.g. Girls Bathroom" />
          </label>

          <div class="flex flex-col gap-2">
            <span class="form-label">Type</span>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="t in [CHORE_GROUP_TYPE.TIDY, CHORE_GROUP_TYPE.CLEAN]"
                :key="t"
                type="button"
                @click="groupType = t"
                class="pill flex items-center gap-2"
                :class="groupType === t ? 'pill-selected' : 'pill-unselected'"
              >
                <span class="w-2.5 h-2.5 rounded-full shrink-0" :class="CHORE_FRAME_DOT_CLASS[t]"></span>
                {{ CHORE_GROUP_TYPE_LABELS[t] }}
              </button>
            </div>
            <span class="form-hint">Chores added to the group show under it on each kid's page. The group itself has no assignee or schedule — its chores keep their own.</span>
          </div>

          <div class="flex flex-col-reverse gap-2 pt-1 min-[1400px]:flex-row min-[1400px]:justify-end">
            <button type="button" @click="emit('close')" class="btn-cancel w-full min-[1400px]:w-auto py-3 min-[1400px]:py-2">
              Cancel
            </button>
            <button type="submit" :disabled="!valid || saving" class="btn-primary w-full min-[1400px]:w-auto py-3 min-[1400px]:py-2">
              {{ saving ? 'Saving…' : 'Save' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
