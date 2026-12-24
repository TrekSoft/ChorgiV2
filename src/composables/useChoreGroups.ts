import { ref, watch } from 'vue'
import {
  collection,
  onSnapshot,
  doc,
  setDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore'
import { db } from '../lib/firebase'
import { familyId } from './useFamily'
import { chores } from './useChores'
import type { ChoreGroup, ChoreGroupDoc } from '../types/firebase'
import { choreGroupConverter } from '../types/firebase'

export const choreGroups = ref<ChoreGroup[]>([])
export const choreGroupsLoading = ref(true)

let unsubscribe: (() => void) | null = null

watch(
  familyId,
  (id) => {
    unsubscribe?.()
    choreGroups.value = []
    if (!id) {
      choreGroupsLoading.value = false
      return
    }
    choreGroupsLoading.value = true
    unsubscribe = onSnapshot(
      collection(db, 'families', id, 'choreGroups').withConverter(choreGroupConverter),
      (snap) => {
        choreGroups.value = snap.docs
          .map((d) => d.data())
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        choreGroupsLoading.value = false
      },
      (err) => {
        console.error('Chore groups snapshot error', err)
        choreGroupsLoading.value = false
      },
    )
  },
  { immediate: true },
)

export function choreGroupById(groupId: string | null | undefined): ChoreGroup | null {
  if (!groupId) return null
  return choreGroups.value.find((g) => g.id === groupId) || null
}

export async function upsertChoreGroup(
  groupId: string | null,
  data: Partial<ChoreGroupDoc>,
): Promise<string> {
  const id = groupId || crypto.randomUUID()
  await setDoc(
    doc(db, 'families', familyId.value!, 'choreGroups', id),
    {
      ...data,
      order: data.order ?? choreGroups.value.length,
      active: data.active ?? true,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  )
  return id
}

/** Delete a group and every chore in it (mirrors the old room-delete cascade). */
export async function removeChoreGroup(groupId: string): Promise<void> {
  const batch = writeBatch(db)
  batch.delete(doc(db, 'families', familyId.value!, 'choreGroups', groupId))
  for (const chore of chores.value) {
    if (chore.groupId === groupId) {
      batch.delete(doc(db, 'families', familyId.value!, 'chores', chore.id))
    }
  }
  await batch.commit()
}
