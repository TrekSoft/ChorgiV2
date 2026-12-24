<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue'
import ChoreForm from './ChoreForm.vue'
import { children } from '../composables/useChildren'
import { upsertChore, removeChore } from '../composables/useChores'
import { choreGroupById } from '../composables/useChoreGroups'
import { useDialog } from '../composables/useDialog'
import type { Chore, ChoreFormPayload, ChoreFormInitial } from '../types/firebase'

const props = withDefaults(defineProps<{
  open: boolean
  item?: Chore | null
  prefill?: ChoreFormInitial | null
}>(), {
  item: null,
  prefill: null,
})
const emit = defineEmits<{ close: [] }>()

const { confirm, alert } = useDialog()

const saving = ref(false)

watch(() => props.open, (open) => {
  document.body.style.overflow = open ? 'hidden' : ''
}, { immediate: true })

onUnmounted(() => {
  document.body.style.overflow = ''
})

const title = computed(() => `${props.item ? 'Edit' : 'Add'} chore`)
const initial = computed(() => props.item || props.prefill || null)
const groupName = computed(() => choreGroupById(initial.value?.groupId)?.name ?? null)

async function onSubmit(data: ChoreFormPayload) {
  saving.value = true
  try {
    const payload = {
      ...data,
      photoURL: data.photoRemoved ? null : (props.item?.photoURL || null),
      videoURL: data.videoRemoved ? null : (props.item?.videoURL || null),
      videoThumbURL: data.videoRemoved ? null : (props.item?.videoThumbURL || null),
    }
    await upsertChore(props.item?.id || null, payload)
    emit('close')
  } catch (e) {
    console.error('Failed to save', e)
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
    title: 'Delete',
    message: `Delete "${props.item.name}"? This cannot be undone.`,
    confirmLabel: 'Delete',
    danger: true,
  })
  if (!ok) return
  await removeChore(props.item.id)
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="dialog-overlay !p-0 min-[1400px]:!p-4" @click.self="emit('close')">
      <div class="dialog-container w-full h-full min-[1400px]:h-auto max-w-lg flex flex-col max-h-none min-[1400px]:max-h-[90vh] overflow-hidden rounded-none min-[1400px]:rounded-2xl">
        <!-- dialog grows to fill available height; inner form handles scrolling -->
        <div class="px-4 py-3 min-[1400px]:px-6 min-[1400px]:py-4 flex items-center justify-between shrink-0 border-b border-amber-200">
          <h2 class="text-lg min-[1400px]:text-xl font-bold text-amber-900">{{ title }}</h2>
          <div class="flex items-center gap-2">
            <button
              v-if="item"
              @click="onDelete"
              class="btn-danger-text"
            >
              Delete
            </button>
          </div>
        </div>
        <div class="px-4 pt-3 pb-4 min-[1400px]:px-6 min-[1400px]:pt-4 min-[1400px]:pb-6 flex-1 min-h-0 flex flex-col overflow-hidden">
          <ChoreForm
            :initial="initial"
            :children="children"
            :group-name="groupName"
            :saving="saving"
            @submit="onSubmit"
            @cancel="emit('close')"
          />
        </div>
      </div>
    </div>
  </Teleport>
</template>
