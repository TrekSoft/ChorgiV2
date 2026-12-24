import { ref, computed, watch, onMounted, onUnmounted, type ComputedRef, type Ref } from 'vue'
import { format } from 'date-fns'
import { occursOn, deadlineFor } from '../lib/recurrence'
import { groupAssignedByTimeRange } from '../lib/time-groups'
import { timePeriods } from './useTimePeriods'
import {
  CHORE_KIND,
  CONFETTI_MODE,
  NOW_TICK_INTERVAL_MS,
  OFFLINE_MESSAGE,
  TOAST_DURATION_MS,
  WEEK_START_SUNDAY,
  type ConfettiMode,
} from '../lib/constants'
import { DATE_FORMAT, formatCents } from '../lib/format'
import { isParentAssignee, parentAssigneeDisplay, claimKeyFor, isClaimableOn, isClaimableChore, choreFrameKind } from '../lib/chore-utils'
import { family } from './useFamily'
import { familyMembers } from './useFamilyMembers'
import { children } from './useChildren'
import { chores } from './useChores'
import { choreGroupById } from './useChoreGroups'
import {
  completions,
  claims,
  completionIdFor,
  claimIdFor,
  claimJackpotSeed,
  choreBonusFor,
  claimBonusFor,
  completeChore,
  uncompleteChore,
  claimTask,
  completeClaim,
  uncompleteClaim,
  unclaimTask,
} from './useCompletions'
import { isAdminMode } from './useAdminMode'
import { playSafely, playClaim, playUnclaim } from '../lib/sounds'
import { isJackpot, jackpotForItem, type Jackpot } from '../lib/jackpot'
import { useDialog } from './useDialog'
import type { Chore, Claim, ClaimableItem, AssignedEntry } from '../types/firebase'

export interface DoerChoresOptions {
  /** The doer's assignee id: a child doc id, or a parent pseudo-id (`__parent_<uid>`). */
  assigneeId: Ref<string> | ComputedRef<string>
  /**
   * Show the claim owner's name/photo on a card the doer claimed themselves.
   * The child view does; the parent view hides its own name. Defaults to false.
   */
  showOwnClaimName?: boolean
  /**
   * Confetti mode for completing an assigned chore that carries no bonus
   * (the child view fires balloons on the child's birthday). Defaults to confetti.
   */
  plainCelebrationMode?: () => ConfettiMode
}

/**
 * Everything the child and parent "doer" pages share: the doer's assigned
 * chores for today bucketed into time-range groups, the claimable pane, and
 * every completion/claim interaction. Views supply only their identity
 * (assignee id) and page chrome; behavior lives here so the two pages
 * cannot drift apart.
 */
export function useDoerChores(options: DoerChoresOptions) {
  const { confirm } = useDialog()
  const assigneeId = options.assigneeId
  const showOwnClaimName = options.showOwnClaimName ?? false
  const plainCelebrationMode = options.plainCelebrationMode ?? (() => CONFETTI_MODE.CONFETTI)

  const weekStartsOn = computed(() => family.value?.weekStartsOn ?? WEEK_START_SUNDAY)

  const now = ref(new Date())
  let nowTimer: ReturnType<typeof setInterval> | null = null
  onMounted(() => {
    nowTimer = setInterval(() => {
      now.value = new Date()
    }, NOW_TICK_INTERVAL_MS)
  })
  onUnmounted(() => { if (nowTimer) clearInterval(nowTimer) })

  const todayStr = computed(() => format(now.value, DATE_FORMAT))

  const burst = ref<{ fire: (mode?: ConfettiMode) => void } | null>(null)
  const toast = ref<{ message: string; error: boolean } | null>(null)
  let toastTimer: ReturnType<typeof setTimeout> | null = null
  function showToast(message: string, error = false) {
    toast.value = { message, error }
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      toast.value = null
    }, TOAST_DURATION_MS)
  }

  // ids of chores/tasks with an in-flight write; their cards show a spinner until the server acks
  const pendingIds = ref<string[]>([])
  function isPending(id: string) {
    return pendingIds.value.includes(id)
  }

  /** Run a completion write, celebrating only once it lands and showing an offline toast if it doesn't. */
  async function withPending(id: string, write: () => Promise<void>, celebrate: () => void) {
    if (isPending(id)) return
    pendingIds.value = [...pendingIds.value, id]
    try {
      await write()
      celebrate()
    } catch {
      showToast(OFFLINE_MESSAGE, true)
    } finally {
      pendingIds.value = pendingIds.value.filter((p) => p !== id)
    }
  }

  // --- mystery bonus wheel ---
  const wheel = ref<{ jackpot: Jackpot; minCents: number; maxCents: number; name: string } | null>(null)

  /** Celebrates a bonus: spins the wheel for a mystery bonus, otherwise the usual coin burst. */
  function celebrateBonus(item: ClaimableItem, bonusCents: number, seed: string) {
    const jackpot = jackpotForItem(item, seed)
    if (jackpot) {
      wheel.value = { jackpot, minCents: item.bonusCents || 0, maxCents: item.bonusMaxCents!, name: item.name }
      return
    }
    burst.value?.fire(CONFETTI_MODE.COINS)
    showToast(`+ $${formatCents(bonusCents)} bonus!`)
  }

  function onWheelDone() {
    if (wheel.value) showToast(`+ $${formatCents(wheel.value.jackpot.amountCents)} bonus!`)
    wheel.value = null
  }

  /** Bonus shown on an assigned chore card: the won amount once done, otherwise the base bonus. */
  function choreCardBonus(entry: AssignedEntry): number | null {
    if (!assigneeId.value) return null
    if (entry.completed) return choreBonusFor(entry.chore, assigneeId.value, now.value, weekStartsOn.value) || null
    return entry.chore.bonusCents || null
  }

  function claimCardBonus(task: ClaimableItem): number | null {
    const claim = claimFor(task)
    if (claim?.completed) return claimBonusFor(task, claimDateStr(task), claim.childId) || null
    return task.bonusCents || null
  }

  /** Frame color for a chore card: group type wins, else the chore's category. */
  function frameFor(chore: Chore) {
    return choreFrameKind(chore, choreGroupById(chore.groupId)?.type ?? null)
  }

  // --- assigned chores ---
  // Snapshot the initial order on first load so completing a chore doesn't reshuffle
  let initialOrder: string[] = []

  function resetOrder() {
    initialOrder = []
  }

  function orderIndex(choreId: string) {
    const idx = initialOrder.indexOf(choreId)
    return idx === -1 ? Infinity : idx
  }

  const assigned = computed(() => {
    const me = assigneeId.value
    const list: AssignedEntry[] = []
    for (const chore of chores.value) {
      if (chore.active === false) continue
      if (isClaimableChore(chore)) continue // claimables live in the Extra chores pane
      if (!(chore.assigneeIds || []).includes(me)) continue
      if (!occursOn(chore, now.value)) continue
      const completion = completions.value[completionIdFor(chore, me, now.value, weekStartsOn.value)]
      // No-deadline one-offs: hide if completed on a previous day
      if (chore.noDeadline && chore.kind === CHORE_KIND.ONEOFF && completion) {
        const completedDate = completion.completedAt?.toDate()
        if (completedDate && format(completedDate, DATE_FORMAT) !== todayStr.value) continue
      }
      const deadline = chore.noDeadline ? null : deadlineFor(chore, now.value, weekStartsOn.value, timePeriods.value)
      const completed = !!completion
      list.push({
        chore,
        completed,
        late: !!completion?.late,
        overdue: !completed && !chore.noDeadline && !!deadline && now.value > deadline,
        deadline,
      })
    }
    // On first load, snapshot the natural order (overdue, then actionable, then completed by deadline)
    if (initialOrder.length === 0 && list.length > 0) {
      const rank = (e: AssignedEntry) => (e.overdue ? 0 : e.completed ? 2 : 1)
      const sorted = [...list].sort((a, b) => rank(a) - rank(b) || (a.deadline?.getTime() ?? Infinity) - (b.deadline?.getTime() ?? Infinity))
      initialOrder = sorted.map((e) => e.chore.id)
    }
    // Keep the initial order stable; new chores (not in snapshot) go to the end
    return list.sort((a, b) => orderIndex(a.chore.id) - orderIndex(b.chore.id))
  })

  // --- assigned chores grouped into one accordion per time range ---
  const assignedGroups = computed(() => groupAssignedByTimeRange(assigned.value, timePeriods.value, now.value))

  let completedThisSession = false

  async function toggleChore(entry: AssignedEntry) {
    const me = assigneeId.value
    if (!me) return
    if (entry.completed) {
      const ok = await confirm({
        title: 'Mark as not done?',
        message: `Are you sure you want to uncheck "${entry.chore.name}"?`,
        confirmLabel: 'Uncheck',
        cancelLabel: 'Keep it done',
        danger: true,
      })
      if (!ok) return
      await withPending(entry.chore.id, () => uncompleteChore(entry.chore, me, now.value, weekStartsOn.value), () => {})
    } else {
      // Set before the write, not in the celebrate callback: Firestore's local
      // snapshot flips the section to done before the write ack lands, and the
      // section/all-done watchers check this flag when that snapshot arrives.
      completedThisSession = true
      await withPending(
        entry.chore.id,
        () => completeChore(entry.chore, me, now.value, weekStartsOn.value),
        () => {
          if (entry.chore.bonusCents || isJackpot(entry.chore)) {
            celebrateBonus(
              entry.chore,
              choreBonusFor(entry.chore, me, now.value, weekStartsOn.value),
              completionIdFor(entry.chore, me, now.value, weekStartsOn.value),
            )
          } else {
            burst.value?.fire(plainCelebrationMode())
          }
        },
      )
    }
  }

  // The full fireworks celebration plays each time a time-range section
  // becomes fully complete — every section gets the same celebration,
  // including the last one (there is no separate all-done celebration).
  const sectionDone = computed<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {}
    for (const g of assignedGroups.value) map[g.key] = g.totalCount > 0 && g.doneCount === g.totalCount
    return map
  })
  watch(sectionDone, (next, prev) => {
    if (!completedThisSession || !prev) return
    for (const key of Object.keys(next)) {
      if (next[key] && prev[key] === false) {
        burst.value?.fire(CONFETTI_MODE.FIREWORKS)
      }
    }
  })

  // --- claimable chores ---
  function claimDateStr(task: ClaimableItem): string {
    return claimKeyFor(task, now.value, weekStartsOn.value)
  }

  function claimFor(task: ClaimableItem) {
    return claims.value[claimIdFor(task, claimDateStr(task))] || null
  }

  // resolves a claim's owner — a child, or a parent when childId is a parent assignee id
  function claimOwner(claim: Claim | null): { name: string; photoURL: string | null } | null {
    if (!claim) return null
    if (isParentAssignee(claim.childId)) return parentAssigneeDisplay(claim.childId, familyMembers.value)
    const c = children.value.find((c) => c.id === claim.childId)
    return c ? { name: c.name, photoURL: c.photoURL || null } : null
  }

  // claimable chores occurring today that the doer is eligible to claim
  // (restricted claimables are invisible to non-eligible doers)
  const claimableChores = computed(() => {
    if (!assigneeId.value) return []
    return chores.value.filter((c) => isClaimableOn(c, now.value, claims.value, claimIdFor, weekStartsOn.value, timePeriods.value, now.value, assigneeId.value))
  })

  function claimDeadline(chore: Chore): Date | null {
    return chore.noDeadline ? null : deadlineFor(chore, now.value, weekStartsOn.value, timePeriods.value)
  }

  // card state helpers for claimable chores
  function taskCardProps(task: ClaimableItem) {
    const claim = claimFor(task)
    const mine = !!(claim && claim.childId === assigneeId.value)
    const owner = claimOwner(claim)
    return {
      completed: !!claim?.completed,
      claimedByName: claim ? (mine && !showOwnClaimName ? null : owner?.name || 'someone else') : null,
      claimedByPhoto: claim ? (mine && !showOwnClaimName ? null : owner?.photoURL || null) : null,
      disabled: !!(claim && !mine) && !isAdminMode.value,
    }
  }

  function canUnclaim(task: ClaimableItem) {
    const claim = claimFor(task)
    if (!claim || claim.completed) return false
    const mine = claim.childId === assigneeId.value
    return !!(mine || isAdminMode.value)
  }

  function unclaimLabel(task: ClaimableItem) {
    const claim = claimFor(task)
    const mine = claim && claim.childId === assigneeId.value
    return mine ? 'Remove me' : 'Unassign'
  }

  async function onTaskTap(task: ClaimableItem) {
    const me = assigneeId.value
    if (!me) return
    const claim = claimFor(task)
    if (!claim) {
      await withPending(task.id, () => claimTask(task, me, claimDateStr(task)), () => playSafely(playClaim))
      return
    }
    const mine = claim.childId === me
    if (mine) {
      if (claim.completed) {
        await withPending(task.id, () => uncompleteClaim(task, claimDateStr(task)), () => {})
      } else {
        await withPending(
          task.id,
          () => completeClaim(task, claimDateStr(task)),
          () => {
            if (task.bonusCents || isJackpot(task)) {
              celebrateBonus(task, claimBonusFor(task, claimDateStr(task), claim.childId), claimJackpotSeed(task, claimDateStr(task), claim.childId))
            } else {
              burst.value?.fire(CONFETTI_MODE.CONFETTI)
            }
          },
        )
      }
      return
    }
    // claimed by someone else — locked for doers; admin mode can release the claim
    if (isAdminMode.value) {
      const owner = claimOwner(claim)
      const ok = await confirm({
        title: 'Release claim',
        message: `Release ${owner?.name || 'the other child'}'s claim on "${task.name}"?`,
        confirmLabel: 'Release',
        danger: true,
      })
      if (ok) {
        await unclaimTask(task, claimDateStr(task))
        playSafely(playUnclaim)
      }
    }
  }

  async function onTaskUnclaim(task: ClaimableItem) {
    const claim = claimFor(task)
    if (!claim || claim.completed) return
    const mine = claim.childId === assigneeId.value
    if (mine) {
      await unclaimTask(task, claimDateStr(task))
      playSafely(playUnclaim)
    } else if (isAdminMode.value) {
      const owner = claimOwner(claim)
      const ok = await confirm({
        title: 'Release claim',
        message: `Release ${owner?.name || 'the other child'}'s claim on "${task.name}"?`,
        confirmLabel: 'Release',
        danger: true,
      })
      if (ok) {
        await unclaimTask(task, claimDateStr(task))
        playSafely(playUnclaim)
      }
    }
  }

  return {
    now,
    todayStr,
    weekStartsOn,
    burst,
    toast,
    showToast,
    isPending,
    wheel,
    onWheelDone,
    assigned,
    assignedGroups,
    sectionDone,
    toggleChore,
    resetOrder,
    choreCardBonus,
    claimableChores,
    claimFor,
    claimCardBonus,
    claimDeadline,
    taskCardProps,
    canUnclaim,
    unclaimLabel,
    onTaskTap,
    onTaskUnclaim,
    frameFor,
  }
}
