// Keeps the bubbles on the map from touching, while each one stays as near as possible to the place it stands for.
export type Spot = { x: number; y: number; r: number }
const push = (L: Spot[], gap: number) => { let moved = false; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i]!, b = L[j]!, dx = b.x - a.x || 0.1, dy = b.y - a.y || 0.1, d = Math.hypot(dx, dy), need = a.r + b.r + gap; if (d >= need - 0.05) continue; const p = (need - d) / 2 / d; a.x -= dx * p; a.y -= dy * p; b.x += dx * p; b.y += dy * p; moved = true } return moved }
/** Pushes them apart and pulls them back home, over and over, and only pushes at the end. */
export function apart(L: Spot[], gap = 2) {
  const home = L.map((s) => [s.x, s.y] as const); if (!push(L, gap)) return
  for (let k = 0; k < 160; k++) { L.forEach((s, i) => { s.x += (home[i]![0] - s.x) * 0.1; s.y += (home[i]![1] - s.y) * 0.1 }); push(L, gap) }
  for (let k = 0; k < 200 && push(L, gap); k++);
}
/** How big a bubble is. States are smaller, because fifty of them have to fit beside each other. */
export const sizeOf = (n: number, state: boolean) => (state ? 12.5 + Math.min(6, Math.log10(n) * 1.15) : 15 + Math.min(14, Math.log10(n) * 3.4))
/** 953, 4.9K, 39K: short enough for a small bubble. */
export const tiny = (n: number) => (n < 1000 ? String(n) : n < 9950 ? (n / 1000).toFixed(1) + 'K' : n < 999_500 ? Math.round(n / 1000) + 'K' : (n / 1e6).toFixed(1) + 'M')
