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
import { groupScheduleByTimeSlot, sortHygieneFirstSchedule, type ScheduleSlotGroup } from '../lib/time-groups'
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

// chore-group accordions at day level (below the time slots): collapsed by
// default, open while searching so matches are visible
const groupExpandedOverrides = ref<Record<string, boolean>>({})

function isGroupExpanded(day: Date, group: ChoreGroup) {
  if (searchQuery.value.trim()) return true
  return groupExpandedOverrides.value[`${format(day, DATE_FORMAT)}:${group.id}`] ?? false
}

function toggleGroup(day: Date, group: ChoreGroup) {
  const key = `${format(day, DATE_FORMAT)}:${group.id}`
  groupExpandedOverrides.value = {
    ...groupExpandedOverrides.value,
    [key]: !isGroupExpanded(day, group),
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

const activeGroupIds = computed(
  () => new Set(choreGroups.value.filter((g) => g.active !== false).map((g) => g.id)),
)

/**
 * An entry belongs to a group accordion only when its groupId resolves to an
 * active group; a chore pointing at a gone/inactive group renders as a plain
 * ungrouped chore in its time slot rather than vanishing.
 */
function isGrouped(entry: ScheduleEntry): boolean {
  return !!entry.item.groupId && activeGroupIds.value.has(entry.item.groupId)
}

/**
 * The day's ungrouped chores bucketed into time-slot accordions. Grouped
 * chores never nest inside slots on the parent schedule (that nesting is the
 * child view's); they render in the day-level group accordions below.
 */
function slotsFor(day: Date): ScheduleSlotGroup[] {
  return groupScheduleByTimeSlot(
    visibleEntriesFor(day).filter((entry) => !isGrouped(entry)),
    timePeriods.value,
  )
}

interface DayGroup {
  group: ChoreGroup
  entries: ScheduleEntry[]
}

/**
 * One day-level accordion per chore group with at least one chore visible on
 * the day, holding all of the group's chores for the day regardless of their
 * time slots (hygiene chores above regular ones, as in the time slots). A
 * group with no chores that day does not render.
 */
function groupsFor(day: Date): DayGroup[] {
  const entries = visibleEntriesFor(day)
  const result: DayGroup[] = []
  for (const group of choreGroups.value) {
    if (group.active === false) continue
    const groupEntries = entries.filter((entry) => entry.item.groupId === group.id)
    if (groupEntries.length === 0) continue
    result.push({ group, entries: sortHygieneFirstSchedule(groupEntries) })
  }
  return result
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
          <!-- time slots: one accordion per unique slot, holding only the
               day's ungrouped chores; collapsed by default -->
          <div
            v-for="slot in slotsFor(day)"
            :key="slot.key"
            class="rounded-xl border-2 border-amber-200 overflow-hidden"
          >
            <button
              type="button"
              class="flex items-center gap-1.5 w-full px-2 py-1.5 text-left cursor-pointer bg-amber-50 hover:bg-amber-100 transition-colors"
              :aria-expanded="isSlotExpanded(day, slot)"
              @click="toggleSlot(day, slot)"
            >
              <Icon
                icon="mdi:chevron-down"
                class="w-4 h-4 shrink-0 text-amber-600 transition-transform"
                :class="isSlotExpanded(day, slot) ? '' : '-rotate-90'"
              />
              <span class="font-bold text-sm text-amber-900 truncate">{{ slot.name ?? slot.label }}</span>
              <span v-if="slot.name" class="shrink-0 text-xs font-medium text-amber-500">{{ slot.label }}</span>
              <span class="shrink-0 text-xs font-medium text-amber-500">{{ slot.entries.length }}</span>
            </button>
            <div v-if="isSlotExpanded(day, slot)" class="flex flex-col gap-2 p-2 bg-white">
              <ScheduleItem
                v-for="entry in slot.entries"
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
                :frame="choreFrameKind(entry.item)"
                :bonus-cents="entry.item.bonusCents || null"
                :bonus-max-cents="entry.item.bonusMaxCents || null"
                :assignees="entry.assignees"
                :assigned-to-all="entry.assignedToAll"
                :claimable="entry.claimable"
                @click="openEdit(entry)"
                @photo-click="lightboxSrc = entry.item.photoURL || null"
                @video-click="lightboxVideoSrc = entry.item.videoURL || null"
              />
            </div>
          </div>

          <!-- chore groups: day-level accordions below the time slots, one per
               group with chores that day (all of the group's chores for the
               day, whatever their time slots); collapsed by default -->
          <div
            v-for="dayGroup in groupsFor(day)"
            :key="dayGroup.group.id"
            class="rounded-xl border-2 overflow-hidden"
            :class="CHORE_GROUP_ACCENT[dayGroup.group.type].border"
          >
            <div
              class="flex items-center gap-1 px-2 py-1.5 transition-colors"
              :class="CHORE_GROUP_ACCENT[dayGroup.group.type].header"
            >
              <button
                type="button"
                class="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                :aria-expanded="isGroupExpanded(day, dayGroup.group)"
                @click="toggleGroup(day, dayGroup.group)"
              >
                <Icon
                  icon="mdi:chevron-down"
                  class="w-4 h-4 shrink-0 text-amber-600 transition-transform"
                  :class="isGroupExpanded(day, dayGroup.group) ? '' : '-rotate-90'"
                />
                <span
                  class="shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full"
                  :class="CHORE_GROUP_ACCENT[dayGroup.group.type].chip"
                >
                  {{ dayGroup.group.type }}
                </span>
                <span class="font-bold text-sm text-amber-900 truncate">{{ dayGroup.group.name }}</span>
                <span class="shrink-0 text-xs font-medium text-amber-500">{{ dayGroup.entries.length }}</span>
              </button>
              <button
                type="button"
                class="shrink-0 w-6 h-6 rounded-full hover:bg-white/70 text-amber-600 flex items-center justify-center cursor-pointer"
                title="Edit group"
                @click="openEditGroup(dayGroup.group)"
              >
                <Icon icon="mdi:pencil" class="w-3.5 h-3.5" />
              </button>
            </div>
            <div v-if="isGroupExpanded(day, dayGroup.group)" class="flex flex-col gap-2 p-2 bg-white">
              <ScheduleItem
                v-for="entry in dayGroup.entries"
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
                :frame="choreFrameKind(entry.item, dayGroup.group.type)"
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
                @click="openAdd(day, dayGroup.group.id)"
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
