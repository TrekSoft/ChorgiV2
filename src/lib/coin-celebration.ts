// Coin celebration: coin clinking sounds plus CSS-animated coin confetti, scaled by how big the win was.

import { playSafely, playCoinClinks } from './sounds'

// Inline SVG paths (MDI coin / sack) instead of emoji: the 🪙 and 💰 glyphs are
// missing from older devices' emoji fonts and render as boxes there.
const COIN_PATHS = [
  'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2m3 8h-4v1h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1v1h-2v-1H9v-2h4v-1h-3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h1V7h2v1h2z',
  'M16 9c4 2 5 9 5 9s1 4-5 4H8c-6 0-5-4-5-4s1-7 5-9m6-5l-2-2l-2 2l-4-2l2 5h8l2-5z',
  'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2m3 8h-4v1h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1v1h-2v-1H9v-2h4v-1h-3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h1V7h2v1h2z',
  'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2m3 8h-4v1h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1v1h-2v-1H9v-2h4v-1h-3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h1V7h2v1h2z',
  'M16 9c4 2 5 9 5 9s1 4-5 4H8c-6 0-5-4-5-4s1-7 5-9m6-5l-2-2l-2 2l-4-2l2 5h8l2-5z',
  'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2m3 8h-4v1h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1v1h-2v-1H9v-2h4v-1h-3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h1V7h2v1h2z',
]

function coinSvg(path: string, size: number) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"><path d="${path}" fill="#f59e0b"/></svg>`
}

function spawnCoinConfetti(intensity: number) {
  const container = document.createElement('div')
  container.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden'
  document.body.appendChild(container)

  const count = Math.round(12 + intensity * 88)
  for (let i = 0; i < count; i++) {
    const coin = document.createElement('div')
    const path = COIN_PATHS[i % COIN_PATHS.length]
    const startX = 10 + Math.random() * 80 // percentage across screen
    const drift = (Math.random() - 0.5) * 200
    const rotation = Math.random() * 720 - 360
    const duration = 1.5 + Math.random() * 1.0
    const size = 20 + Math.random() * 20
    const delay = Math.random() * (0.3 + intensity * 0.9)
    coin.innerHTML = coinSvg(path, size)

    coin.style.cssText = `position:absolute;left:${startX}%;top:-40px;opacity:0;transform:translateX(-50%);animation:coinFall ${duration}s ease-in ${delay}s forwards;--drift:${drift}px;--rotation:${rotation}deg`
    container.appendChild(coin)
  }

  // Remove container after all animations complete
  setTimeout(() => container.remove(), 5000)
}

/** `intensity` 0–1: how close the win was to the maximum possible. */
export function celebrateCoins(intensity = 1) {
  const clamped = Math.min(1, Math.max(0, intensity))
  playSafely(() => playCoinClinks(clamped))
  spawnCoinConfetti(clamped)
}
