import type { ChoreGroup } from '../types/firebase'

/**
 * Groups offered by the Add Chore form's group picker: active groups only,
 * alphabetical so a long list scans (and filters) predictably.
 */
export function pickerGroups(groups: ChoreGroup[]): ChoreGroup[] {
  return groups
    .filter((g) => g.active !== false)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Case-insensitive substring filter over group names, for the picker's
 * type-to-filter input. A blank query returns the list unchanged.
 */
export function filterGroupsByName(groups: ChoreGroup[], query: string): ChoreGroup[] {
  const q = query.trim().toLowerCase()
  if (!q) return groups
  return groups.filter((g) => g.name.toLowerCase().includes(q))
}
