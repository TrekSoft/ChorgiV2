<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import confetti from 'canvas-confetti'
import { CONFETTI_MODE, type ConfettiMode } from '../lib/constants'
import { playSafely, playCompletion, playCoin, playCelebration, playBalloons, playBirthdaySong } from '../lib/sounds'

/** When set, the all-chores-done celebration plays Happy Birthday instead. */
const props = defineProps<{ birthday?: boolean }>()

// Usage: const burstRef = ref(); burstRef.value.fire('confetti' | 'coins' | 'fireworks')

// The celebration renders on a canvas this component owns, animated on the
// main thread (useWorker: false). canvas-confetti's default instance instead
// runs in a Blob-URL worker driving an OffscreenCanvas, and a particle's life
// is counted in animation frames — so if that worker stalls or is killed
// (seen on low-memory tablets, or when the app is backgrounded mid-burst),
// the last frame freezes on screen indefinitely: the library's only cleanup
// runs when an animation completes, which never happens. Owning the canvas
// plus a watchdog reset guarantees the screen always clears.
const canvasRef = ref<HTMLCanvasElement | null>(null)
let cannon: ReturnType<typeof confetti.create> | null = null
let watchdog: ReturnType<typeof setTimeout> | null = null

// Longest celebration: balloons finish spawning at ~1.8s and live 300 frames
// (~5s at 60fps), so ~7s end to end. 9s leaves margin; the watchdog only
// bites when frames have stalled and the burst would otherwise never end.
const MAX_CELEBRATION_MS = 9000

onMounted(() => {
  if (canvasRef.value) {
    cannon = confetti.create(canvasRef.value, { resize: true, useWorker: false })
  }
})

onBeforeUnmount(() => {
  if (watchdog) clearTimeout(watchdog)
  watchdog = null
  cannon?.reset()
  cannon = null
})

function armWatchdog() {
  if (watchdog) clearTimeout(watchdog)
  watchdog = setTimeout(() => {
    watchdog = null
    cannon?.reset()
  }, MAX_CELEBRATION_MS)
}

function shoot(options: confetti.Options) {
  if (!cannon) return
  void cannon(options)
}

function fireConfetti() {
  playSafely(playCompletion)
  shoot({
    particleCount: 120,
    spread: 80,
    origin: { y: 0.6 },
  })
}

function fireCoins() {
  playSafely(playCoin)
  shoot({
    particleCount: 60,
    spread: 60,
    origin: { y: 0.6 },
    colors: ['#f59e0b', '#fbbf24', '#fde68a'],
    shapes: ['circle'],
    scalar: 1.2,
  })
}

function fireFireworks() {
  playSafely(props.birthday ? playBirthdaySong : playCelebration)
  const duration = 2000
  const end = Date.now() + duration
  const colors = ['#f59e0b', '#ec4899', '#8b5cf6', '#22c55e']

  ;(function frame() {
    shoot({
      particleCount: 4,
      angle: 60,
      spread: 65,
      origin: { x: 0 },
      colors,
    })
    shoot({
      particleCount: 4,
      angle: 120,
      spread: 65,
      origin: { x: 1 },
      colors,
    })
    if (Date.now() < end) requestAnimationFrame(frame)
  })()
}

function fireBalloons() {
  playSafely(playBalloons)
  const colors = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899']
  const count = 30
  for (let i = 0; i < count; i++) {
    const delay = i * 60
    setTimeout(() => {
      shoot({
        particleCount: 1,
        startVelocity: 30 + Math.random() * 20,
        spread: 20,
        angle: 90,
        origin: { x: Math.random(), y: 1 },
        colors: [colors[i % colors.length]],
        scalar: 2.5 + Math.random(),
        gravity: 0.4,
        ticks: 300,
        shapes: ['circle'],
      })
    }, delay)
  }
}

function fire(mode: ConfettiMode = CONFETTI_MODE.CONFETTI) {
  armWatchdog()
  if (mode === CONFETTI_MODE.COINS) fireCoins()
  else if (mode === CONFETTI_MODE.FIREWORKS) fireFireworks()
  else if (mode === CONFETTI_MODE.BALLOONS) fireBalloons()
  else fireConfetti()
}

defineExpose({ fire })
</script>

<template>
  <!-- Teleported to <body> so the fixed canvas always covers the viewport,
       even when an ancestor (e.g. an animated modal) has a transform. -->
  <Teleport to="body">
    <canvas ref="canvasRef" class="confetti-canvas" aria-hidden="true" />
  </Teleport>
</template>

<style scoped>
.confetti-canvas {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 100;
}
</style>
