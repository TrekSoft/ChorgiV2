<script setup lang="ts">
import { ref, computed } from 'vue'
import { format, addDays, addWeeks, startOfWeek, startOfDay, isBefore, eachDayOfInterval, isToday } from 'date-fns'
import { Icon } from '@iconify/vue'
import { occursOn } from '../lib/recurrence'
import { CHORE_KIND, WEEK_START_SUNDAY, PARENT_ASSIGNEE_PREFIX, CHORE_GROUP_ACCENT } from '../lib/constants'
import { DATE_FORMAT } from '../lib/format'
import { isClaimableChore, isEligibleClaimant, choreFrameKind } from '../lib/chore-utils'
import { family } from '../composables/useFamily'
import { currentUser } from '../composables/useAuth'
import { children } from '../composables/useChildren'
import { chores, choresLoading } from '../composables/useChores'
import { choreGroups } from '../composables/useChoreGroups'
import { claims, claimIdFor, completions, completionIdFor } from '../composables/useCompletions'
import { resolveTimeWindow, timePeriods } from '../composables/useTimePeriods'
import { groupScheduleByTimeSlot, type ScheduleSlotGroup } from '../lib/time-groups'
import type { Chore, ChoreGroup, Child, ScheduleEntry, ChoreFormInitial } from '../types/firebase'
import ScheduleItem from './ScheduleItem.vue'
import PhotoLightbox from './PhotoLightbox.vue'
import ChoreFormDialog from './ChoreFormDialog.vue'
import ChoreGroupFormDialog from './ChoreGroupFormDialog.vue'

const anchor = ref(new Date())
const ME_FILTER = '__me__'
const meAssigneeId = computed(() => PARENT_ASSIGNEE_PREFIX + (currentUser.value?.uid || ''))
const filterChildId = ref<string | null>(null)
const searchQuery = ref('')
const lightboxSrc = ref<string | null>(null)
const lightboxVideoSrc = ref<string | null>(null)
const today = new Date()

// days are accordions on mobile (always expanded from the desktop breakpoint up);
// past days start collapsed
const dayExpandedOverrides = ref<Record<string, boolean>>({})

function isDayExpanded(day: Date) {
  if (searchQuery.value.trim()) return true
  const key = format(day, DATE_FORMAT)
  const override = dayExpandedOverrides.value[key]
  if (override !== undefined) return override
  return !isBefore(startOfDay(day), startOfDay(today))
}

function toggleDay(day: Date) {
  dayExpandedOverrides.value = {
    ...dayExpandedOverrides.value,
    [format(day, DATE_FORMAT)]: !isDayExpanded(day),
  }
}

// time-slot accordions inside a day column: collapsed by default, open
// while searching so matches are visible
const slotExpandedOverrides = ref<Record<string, boolean>>({})

function slotKey(day: Date, slot: ScheduleSlotGroup) {
  return `${format(day, DATE_FORMAT)}:${slot.key}`
}

function isSlotExpanded(day: Date, slot: ScheduleSlotGroup) {
  if (searchQuery.value.trim()) return true
  return slotExpandedOverrides.value[slotKey(day, slot)] ?? false
}

function toggleSlot(day: Date, slot: ScheduleSlotGroup) {
  const key = slotKey(day, slot)
  slotExpandedOverrides.value = {
    ...slotExpandedOverrides.value,
    [key]: !isSlotExpanded(day, slot),
  }
}

// chore-group accordions inside a time slot: collapsed by default, open
// while searching so matches are visible
const groupExpandedOverrides = ref<Record<string, boolean>>({})

function groupKey(day: Date, slot: ScheduleSlotGroup | null, group: ChoreGroup) {
  return `${format(day, DATE_FORMAT)}:${slot?.key ?? 'day-level'}:${group.id}`
}

function isGroupExpanded(day: Date, slot: ScheduleSlotGroup | null, group: ChoreGroup) {
  if (searchQuery.value.trim()) return true
  return groupExpandedOverrides.value[groupKey(day, slot, group)] ?? false
}

function toggleGroup(day: Date, slot: ScheduleSlotGroup | null, group: ChoreGroup) {
  const key = groupKey(day, slot, group)
  groupExpandedOverrides.value = {
    ...groupExpandedOverrides.value,
    [key]: !isGroupExpanded(day, slot, group),
  }
}

const weekStartsOn = computed(() => family.value?.weekStartsOn ?? WEEK_START_SUNDAY)

const days = computed(() => {
  const start = startOfWeek(anchor.value, { weekStartsOn: weekStartsOn.value })
  return eachDayOfInterval({ start, end: addDays(start, 6) })
})

const headerLabel = computed(() => `${format(days.value[0], 'MMM d')} – ${format(days.value[6], 'MMM d')}`)

function prev() {
  anchor.value = addWeeks(anchor.value, -1)
}
function next() {
  anchor.value = addWeeks(anchor.value, 1)
}
function goToday() {
  anchor.value = new Date()
}

function matchesFilter(chore: Chore) {
  if (!filterChildId.value) return true
  const target = filterChildId.value === ME_FILTER ? meAssigneeId.value : filterChildId.value
  // claimable chores match the people eligible to claim them
  if (isClaimableChore(chore)) return isEligibleClaimant(chore, target)
  return (chore.assigneeIds || []).includes(target)
}

function matchesSearch(chore: Chore) {
  const q = searchQuery.value.trim().toLowerCase()
  return !q || chore.name.toLowerCase().includes(q)
}

function assigneesFor(chore: Chore): Child[] {
  return (chore.assigneeIds || [])
    .map((id: string) => children.value.find((c) => c.id === id))
    .filter((c): c is Child => !!c)
}

function toEntry(chore: Chore): ScheduleEntry {
  return {
    key: `chore-${chore.id}`,
    item: chore,
    assignees: assigneesFor(chore),
    assignedToAll:
      children.value.length > 0 &&
      children.value.every((c) => (chore.assigneeIds || []).includes(c.id)),
    claimable: isClaimableChore(chore),
    // sort by start time (untimed chores last)
    sortKey: resolveTimeWindow(chore).timeWindow?.start || '99:99',
  }
}

/** A chore is visible on a day unless a no-deadline completion hides it. */
function visibleOn(chore: Chore, day: Date): boolean {
  if (chore.active === false) return false
  if (!occursOn(chore, day)) return false
  if (!matchesFilter(chore)) return false
  if (!matchesSearch(chore)) return false
  // No-deadline one-offs: hide if completed on a different day
  if (chore.noDeadline && chore.kind === CHORE_KIND.ONEOFF) {
    const claim = claims.value[claimIdFor(chore, 'anytime')]
    if (claim?.completed) {
      const completedDate = claim.completedAt?.toDate()
      if (completedDate && format(completedDate, DATE_FORMAT) !== format(day, DATE_FORMAT)) return false
    }
    for (const assigneeId of (chore.assigneeIds || [])) {
      const completion = completions.value[completionIdFor(chore, assigneeId, 'anytime')]
      if (completion) {
        const completedDate = completion.completedAt?.toDate()
        if (completedDate && format(completedDate, DATE_FORMAT) !== format(day, DATE_FORMAT)) return false
      }
    }
  }
  return true
}

/** Every chore visible on the day (grouped and ungrouped), sorted by start time. */
function visibleEntriesFor(day: Date): ScheduleEntry[] {
  const entries = chores.value.filter((chore) => visibleOn(chore, day)).map(toEntry)
  entries.sort((a, b) => a.sortKey.localeCompare(b.sortKey))
  return entries
}

type DayBlock =
  | { type: 'chore'; entry: ScheduleEntry }
  | { type: 'group'; group: ChoreGroup; entries: ScheduleEntry[] }

interface DaySlot {
  slot: ScheduleSlotGroup
  blocks: DayBlock[]
}

/**
 * The day's chores bucketed into time-slot accordions; within a slot, chores
 * sharing a group collapse into one group block. A group block whose group
 * doc is gone (or inactive) flattens back to plain chores rather than
 * vanishing.
 */
function slotsFor(day: Date): DaySlot[] {
  return groupScheduleByTimeSlot(visibleEntriesFor(day), timePeriods.value).map((slot) => ({
    slot,
    blocks: slot.blocks.flatMap((block): DayBlock[] => {
      if (block.type === 'chore') return [{ type: 'chore', entry: block.entry }]
      const group = choreGroups.value.find((g) => g.id === block.groupId && g.active !== false)
      if (!group) return block.entries.map((entry) => ({ type: 'chore' as const, entry }))
      return [{ type: 'group', group, entries: block.entries }]
    }),
  }))
}

/**
 * Active chore groups with no visible chores on the day. Unlike the child
 * view, the parent schedule always renders every group — the group accordion
 * (and its Add Chore button) is the only way to add a chore to a group, so an
 * empty group must never disappear. Empty groups have no time slot, so they
 * render as day-level accordions below the day's slots. Hidden while
 * searching, when only groups with matching chores show.
 */
function emptyGroupsFor(day: Date): ChoreGroup[] {
  if (searchQuery.value.trim()) return []
  const withEntries = new Set(
    visibleEntriesFor(day)
      .map((entry) => entry.item.groupId)
      .filter((id): id is string => !!id),
  )
  return choreGroups.value.filter((group) => group.active !== false && !withEntries.has(group.id))
}

function dayCount(day: Date): number {
  return visibleEntriesFor(day).length
}

// --- dialog state ---
const dialogOpen = ref(false)
const editingItem = ref<Chore | null>(null)
const prefill = ref<ChoreFormInitial | null>(null)

function openAdd(day: Date | null = null, groupId: string | null = null) {
  editingItem.value = null
  prefill.value = {
    ...(day ? { date: format(day, DATE_FORMAT) } : {}),
    ...(groupId ? { groupId } : {}),
  }
  dialogOpen.value = true
}

function openEdit(entry: ScheduleEntry) {
  editingItem.value = entry.item
  prefill.value = null
  dialogOpen.value = true
}

// --- chore group dialog state ---
const groupDialogOpen = ref(false)
const editingGroup = ref<ChoreGroup | null>(null)

function openAddGroup() {
  editingGroup.value = null
  groupDialogOpen.value = true
}

function openEditGroup(group: ChoreGroup) {
  editingGroup.value = group
  groupDialogOpen.value = true
}
</script>

<template>
  <div class="relative flex flex-col gap-4 pb-20 min-[1400px]:pb-0">
    <div
      v-if="!choresLoading && chores.length === 0"
      class="absolute top-10 right-[7rem] z-20 hidden min-[1400px]:flex items-end gap-1 pointer-events-none select-none"
    >
      <span class="font-handwritten text-3xl leading-none text-amber-600 -rotate-2 mb-3 text-right">
        Add chores and<br />chore groups here
      </span>
      <svg class="w-20 h-14 shrink-0 text-amber-500" viewBox="0 0 80 56" fill="none">
        <path d="M8 50 C 28 48, 54 40, 68 13" stroke="currentColor" stroke-width="2.5" stroke-dasharray="7 6" stroke-linecap="round" />
        <path d="M57 12 L 69 12 L 67 25" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </div>
    <!-- week nav -->
    <div class="flex items-center gap-2 flex-wrap">
      <button
        @click="prev"
        class="w-9 h-9 min-[1400px]:w-12 min-[1400px]:h-12 rounded-full hover:bg-amber-100 text-amber-700 cursor-pointer flex items-center justify-center shrink-0"
        aria-label="Previous week"
      >
        <Icon icon="mdi:chevron-left" class="w-5 h-5 min-[1400px]:w-6 min-[1400px]:h-6" />
      </button>
      <span class="font-bold text-amber-900 text-base min-[1400px]:text-lg">{{ headerLabel }}</span>
      <button
        @click="next"
        class="w-9 h-9 min-[1400px]:w-12 min-[1400px]:h-12 rounded-full hover:bg-amber-100 text-amber-700 cursor-pointer flex items-center justify-center shrink-0"
        aria-label="Next week"
      >
        <Icon icon="mdi:chevron-right" class="w-5 h-5 min-[1400px]:w-6 min-[1400px]:h-6" />
      </button>
      <button @click="goToday" class="text-sm text-amber-600 font-medium hover:underline cursor-pointer ml-1 whitespace-nowrap">This week</button>
      <div class="flex-1"></div>
      <div class="relative">
        <Icon icon="mdi:magnify" class="w-5 h-5 text-amber-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          v-model="searchQuery"
          type="search"
          placeholder="Search chores…"
          class="input-field !pl-9 w-44 min-[1400px]:w-56"
        />
      </div>
      <button
        @click="openAddGroup()"
        class="btn-secondary hidden min-[1400px]:block"
      >
        + New Chore Group
      </button>
      <button
        @click="openAdd()"
        class="btn-primary hidden min-[1400px]:block"
      >
        + Add Chore
      </button>
    </div>

    <!-- child filter -->
    <div class="flex gap-2 flex-nowrap overflow-x-auto -mx-4 px-4 min-[1400px]:mx-0 min-[1400px]:px-0 min-[1400px]:flex-wrap hide-scrollbar">
      <button
        @click="filterChildId = ME_FILTER"
        class="pill shrink-0"
        :class="filterChildId === ME_FILTER ? 'pill-selected-parent' : 'pill-unselected-parent'"
      >
        Me
      </button>
      <button
        @click="filterChildId = null"
        class="pill shrink-0"
        :class="filterChildId === null ? 'pill-selected' : 'pill-unselected'"
      >
        All kids
      </button>
      <button
        v-for="child in children"
        :key="child.id"
        @click="filterChildId = child.id"
        class="pill shrink-0"
        :class="filterChildId === child.id ? 'pill-selected' : 'pill-unselected'"
      >
        {{ child.name }}
      </button>
    </div>

    <!-- day columns -->
    <div class="grid gap-3 grid-cols-1 min-[1400px]:grid-cols-7">
      <div
        v-for="day in days"
        :key="day.toISOString()"
        class="flex flex-col gap-2 rounded-2xl border-2 p-2 min-[1400px]:p-3 min-[1400px]:min-h-32"
        :class="isToday(day) ? 'border-amber-400 bg-white' : 'border-amber-200 bg-white/60'"
      >
        <div class="flex items-center justify-between gap-2">
          <button
            type="button"
            class="flex items-center gap-2 min-w-0 text-left cursor-pointer min-[1400px]:cursor-default"
            :aria-expanded="isDayExpanded(day)"
            @click="toggleDay(day)"
          >
            <Icon
              icon="mdi:chevron-down"
              class="w-5 h-5 shrink-0 text-amber-500 transition-transform min-[1400px]:hidden"
              :class="isDayExpanded(day) ? '' : '-rotate-90'"
            />
            <span class="font-bold text-amber-900">
              {{ format(day, 'EEE') }}
              <span class="font-medium text-amber-600">{{ format(day, 'MMM d') }}</span>
            </span>
            <span class="text-sm font-medium text-amber-500 min-[1400px]:hidden">{{ dayCount(day) }}</span>
          </button>
        </div>

        <div :class="isDayExpanded(day) ? 'flex flex-col gap-2 flex-1' : 'hidden min-[1400px]:flex min-[1400px]:flex-col min-[1400px]:gap-2 min-[1400px]:flex-1'">
          <!-- time slots: one accordion per unique slot with chores that day,
               collapsed by default; inside, one accordion per chore group -->
          <div
            v-for="daySlot in slotsFor(day)"
            :key="daySlot.slot.key"
            class="rounded-xl border-2 border-amber-200 overflow-hidden"
          >
            <button
              type="button"
              class="flex items-center gap-1.5 w-full px-2 py-1.5 text-left cursor-pointer bg-amber-50 hover:bg-amber-100 transition-colors"
              :aria-expanded="isSlotExpanded(day, daySlot.slot)"
              @click="toggleSlot(day, daySlot.slot)"
            >
              <Icon
                icon="mdi:chevron-down"
                class="w-4 h-4 shrink-0 text-amber-600 transition-transform"
                :class="isSlotExpanded(day, daySlot.slot) ? '' : '-rotate-90'"
              />
              <span class="font-bold text-sm text-amber-900 truncate">{{ daySlot.slot.name ?? daySlot.slot.label }}</span>
              <span v-if="daySlot.slot.name" class="shrink-0 text-xs font-medium text-amber-500">{{ daySlot.slot.label }}</span>
              <span class="shrink-0 text-xs font-medium text-amber-500">{{ daySlot.slot.entries.length }}</span>
            </button>
            <div v-if="isSlotExpanded(day, daySlot.slot)" class="flex flex-col gap-2 p-2 bg-white">
              <template
                v-for="block in daySlot.blocks"
                :key="block.type === 'group' ? `group-${block.group.id}` : block.entry.key"
              >
                <ScheduleItem
                  v-if="block.type === 'chore'"
                  :name="block.entry.item.name"
                  :icon-name="block.entry.item.iconName"
                  :photo-url="block.entry.item.photoURL"
                  :video-url="block.entry.item.videoURL"
                  :video-thumb-url="block.entry.item.videoThumbURL"
                  :time-window="resolveTimeWindow(block.entry.item).timeWindow"
                  :time-period-label="resolveTimeWindow(block.entry.item).label"
                  :weekly="!!block.entry.item.weekly"
                  :no-deadline="!!block.entry.item.noDeadline"
                  :oneoff="block.entry.item.kind === CHORE_KIND.ONEOFF"
                  :frame="choreFrameKind(block.entry.item)"
                  :bonus-cents="block.entry.item.bonusCents || null"
                  :bonus-max-cents="block.entry.item.bonusMaxCents || null"
                  :assignees="block.entry.assignees"
                  :assigned-to-all="block.entry.assignedToAll"
                  :claimable="block.entry.claimable"
                  @click="openEdit(block.entry)"
                  @photo-click="lightboxSrc = block.entry.item.photoURL || null"
                  @video-click="lightboxVideoSrc = block.entry.item.videoURL || null"
                />
                <div
                  v-else
                  class="rounded-xl border-2 overflow-hidden"
                  :class="CHORE_GROUP_ACCENT[block.group.type].border"
                >
                  <div
                    class="flex items-center gap-1 px-2 py-1.5 transition-colors"
                    :class="CHORE_GROUP_ACCENT[block.group.type].header"
                  >
                    <button
                      type="button"
                      class="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                      :aria-expanded="isGroupExpanded(day, daySlot.slot, block.group)"
                      @click="toggleGroup(day, daySlot.slot, block.group)"
                    >
                      <Icon
                        icon="mdi:chevron-down"
                        class="w-4 h-4 shrink-0 text-amber-600 transition-transform"
                        :class="isGroupExpanded(day, daySlot.slot, block.group) ? '' : '-rotate-90'"
                      />
                      <span class="font-bold text-sm text-amber-900 truncate">{{ block.group.name }}</span>
                      <span
                        class="shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full"
                        :class="CHORE_GROUP_ACCENT[block.group.type].chip"
                      >
                        {{ block.group.type }}
                      </span>
                      <span class="shrink-0 text-xs font-medium text-amber-500">{{ block.entries.length }}</span>
                    </button>
                    <button
                      type="button"
                      class="shrink-0 w-6 h-6 rounded-full hover:bg-white/70 text-amber-600 flex items-center justify-center cursor-pointer"
                      title="Edit group"
                      @click="openEditGroup(block.group)"
                    >
                      <Icon icon="mdi:pencil" class="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div v-if="isGroupExpanded(day, daySlot.slot, block.group)" class="flex flex-col gap-2 p-2 bg-white">
                    <ScheduleItem
                      v-for="entry in block.entries"
                      :key="entry.key"
                      :name="entry.item.name"
                      :icon-name="entry.item.iconName"
                      :photo-url="entry.item.photoURL"
                      :video-url="entry.item.videoURL"
                      :video-thumb-url="entry.item.videoThumbURL"
                      :time-window="resolveTimeWindow(entry.item).timeWindow"
                      :time-period-label="resolveTimeWindow(entry.item).label"
                      :weekly="!!entry.item.weekly"
                      :no-deadline="!!entry.item.noDeadline"
                      :oneoff="entry.item.kind === CHORE_KIND.ONEOFF"
                      :frame="choreFrameKind(entry.item, block.group.type)"
                      :bonus-cents="entry.item.bonusCents || null"
                      :bonus-max-cents="entry.item.bonusMaxCents || null"
                      :assignees="entry.assignees"
                      :assigned-to-all="entry.assignedToAll"
                      :claimable="entry.claimable"
                      @click="openEdit(entry)"
                      @photo-click="lightboxSrc = entry.item.photoURL || null"
                      @video-click="lightboxVideoSrc = entry.item.videoURL || null"
                    />
                    <button
                      @click="openAdd(day, block.group.id)"
                      class="text-xs font-bold border-2 border-dashed border-amber-200 rounded-xl py-1.5 hover:bg-amber-50 text-amber-600 cursor-pointer"
                    >
                      + Add chore
                    </button>
                  </div>
                </div>
              </template>
            </div>
          </div>

          <!-- empty chore groups: no chores this day, but always rendered at
               day level (collapsed) so chores can be added to them -->
          <div
            v-for="group in emptyGroupsFor(day)"
            :key="`empty-${group.id}`"
            class="rounded-xl border-2 overflow-hidden"
            :class="CHORE_GROUP_ACCENT[group.type].border"
          >
            <div
              class="flex items-center gap-1 px-2 py-1.5 transition-colors"
              :class="CHORE_GROUP_ACCENT[group.type].header"
            >
              <button
                type="button"
                class="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                :aria-expanded="isGroupExpanded(day, null, group)"
                @click="toggleGroup(day, null, group)"
              >
                <Icon
                  icon="mdi:chevron-down"
                  class="w-4 h-4 shrink-0 text-amber-600 transition-transform"
                  :class="isGroupExpanded(day, null, group) ? '' : '-rotate-90'"
                />
                <span class="font-bold text-sm text-amber-900 truncate">{{ group.name }}</span>
                <span
                  class="shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full"
                  :class="CHORE_GROUP_ACCENT[group.type].chip"
                >
                  {{ group.type }}
                </span>
                <span class="shrink-0 text-xs font-medium text-amber-500">0</span>
              </button>
              <button
                type="button"
                class="shrink-0 w-6 h-6 rounded-full hover:bg-white/70 text-amber-600 flex items-center justify-center cursor-pointer"
                title="Edit group"
                @click="openEditGroup(group)"
              >
                <Icon icon="mdi:pencil" class="w-3.5 h-3.5" />
              </button>
            </div>
            <div v-if="isGroupExpanded(day, null, group)" class="flex flex-col gap-2 p-2 bg-white">
              <button
                @click="openAdd(day, group.id)"
                class="text-xs font-bold border-2 border-dashed border-amber-200 rounded-xl py-1.5 hover:bg-amber-50 text-amber-600 cursor-pointer"
              >
                + Add chore
              </button>
            </div>
          </div>

          <div class="flex gap-2 mt-auto pt-1">
            <button
              @click="openAdd(day)"
              class="flex-1 text-xs font-bold border-2 border-dashed rounded-xl py-1.5 min-[1400px]:py-2 hover:bg-amber-50 cursor-pointer"
              :class="isToday(day)
                ? 'border-amber-400 text-amber-700 bg-amber-50'
                : 'border-amber-200 text-amber-600'"
            >
              + Chore
            </button>
          </div>
        </div>
      </div>
    </div>

    <ChoreFormDialog
      :open="dialogOpen"
      :item="editingItem"
      :prefill="prefill"
      @close="dialogOpen = false"
    />

    <ChoreGroupFormDialog
      :open="groupDialogOpen"
      :item="editingGroup"
      @close="groupDialogOpen = false"
    />

    <PhotoLightbox
      :open="!!lightboxSrc || !!lightboxVideoSrc"
      :src="lightboxSrc || undefined"
      :video-src="lightboxVideoSrc || undefined"
      @close="lightboxSrc = null; lightboxVideoSrc = null"
    />

    <!-- sticky bottom action bar (mobile only) -->
    <div
      class="fixed bottom-0 inset-x-0 z-30 min-[1400px]:hidden bg-white/95 backdrop-blur border-t-2 border-amber-200 p-3 flex gap-2"
      style="padding-bottom: calc(0.75rem + env(safe-area-inset-bottom))"
    >
      <button class="btn-primary flex-1" @click="openAdd(today)">+ Chore today</button>
      <button class="btn-secondary flex-1" @click="openAddGroup()">+ Group</button>
    </div>
  </div>
</template>
