import { describe, expect, it } from 'vitest'
import {
  CELEBRATION_SOUNDS,
  HAPPY_BIRTHDAY_SONG,
  CELEBRATION_SONGS,
  COMPLETION_SOUNDS,
  celebrationSoundForWeekday,
  celebrationAudioUrl,
  birthdayAudioUrl,
  completionSoundForWeekday,
  songDuration,
  stepsDuration,
} from './sounds'

describe('sound variants', () => {
  it('has seven distinct completion and celebration sounds', () => {
    expect(COMPLETION_SOUNDS).toHaveLength(7)
    expect(CELEBRATION_SOUNDS).toHaveLength(7)
    expect(new Set(COMPLETION_SOUNDS).size).toBe(7)
    expect(new Set(CELEBRATION_SOUNDS).size).toBe(7)
  })

  it('plays a roughly five-second celebration song for each weekday', () => {
    for (const song of CELEBRATION_SONGS) {
      const seconds = songDuration(song)
      expect(seconds).toBeGreaterThanOrEqual(4)
      expect(seconds).toBeLessThanOrEqual(6)
      if (song.bass) {
        expect(stepsDuration(song.bass, song.bpm)).toBeCloseTo(stepsDuration(song.melody, song.bpm), 1)
      }
    }
  })

  it('maps every weekday to a distinct completion and celebration sound', () => {
    const completionByDay = Array.from({ length: 7 }, (_, day) => completionSoundForWeekday(day))
    const celebrationByDay = Array.from({ length: 7 }, (_, day) => celebrationSoundForWeekday(day))

    expect(new Set(completionByDay).size).toBe(7)
    expect(new Set(celebrationByDay).size).toBe(7)
  })

  it('maps every weekday to a distinct recorded celebration fanfare', () => {
    const june = new Date(2026, 5, 15)
    const urls = Array.from({ length: 7 }, (_, day) => celebrationAudioUrl(day, june))
    expect(new Set(urls).size).toBe(7)
    for (const url of urls) expect(url).toMatch(/sounds\/celebration-[a-z]+\.mp3$/)
    expect(urls[0]).toContain('sunday')
    expect(urls[6]).toContain('saturday')
  })

  it('plays the regular fanfare set in December too (Christmas set swapped out 2026-12-29)', () => {
    const december = new Date(2026, 11, 15)
    const urls = Array.from({ length: 7 }, (_, day) => celebrationAudioUrl(day, december))
    expect(new Set(urls).size).toBe(7)
    for (const url of urls) expect(url).toMatch(/sounds\/celebration-[a-z]+\.mp3$/)
  })

  it('points the birthday song at the recorded birthday asset', () => {
    expect(birthdayAudioUrl()).toMatch(/sounds\/birthday\.mp3$/)
  })

  it('keeps the Happy Birthday accompaniment in step with the melody', () => {
    const { melody, bass, bpm } = HAPPY_BIRTHDAY_SONG
    expect(stepsDuration(bass!, bpm)).toBeCloseTo(stepsDuration(melody, bpm), 5)
  })
})
