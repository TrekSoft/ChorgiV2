import { describe, it, expect } from 'vitest'
import { currentAge, isYoungChild, YOUNG_CHILD_MAX_AGE } from './birthday'

// 2026-12-26 — the day the young-child display rule was set
const TODAY = new Date(2026, 11, 26)

describe('currentAge', () => {
  it('counts whole years, turning on the birthday itself', () => {
    expect(currentAge('2023-02-19', TODAY)).toBe(3)
    expect(currentAge('2021-12-26', TODAY)).toBe(5) // turns 5 today
    expect(currentAge('2021-12-27', TODAY)).toBe(4) // turns 5 tomorrow
    expect(currentAge('2026-07-20', TODAY)).toBe(0)
  })
})

describe('isYoungChild', () => {
  it('includes children aged 4 and under, excludes 5 and up', () => {
    expect(YOUNG_CHILD_MAX_AGE).toBe(4)
    expect(isYoungChild('2026-07-20', TODAY)).toBe(true) // 0
    expect(isYoungChild('2024-05-11', TODAY)).toBe(true) // 2
    expect(isYoungChild('2023-02-19', TODAY)).toBe(true) // 3
    expect(isYoungChild('2021-12-27', TODAY)).toBe(true) // 4
    expect(isYoungChild('2021-12-26', TODAY)).toBe(false) // turned 5 today
    expect(isYoungChild('2021-06-08', TODAY)).toBe(false) // 5
    expect(isYoungChild('2017-04-19', TODAY)).toBe(false) // 9
  })
})
