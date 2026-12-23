export const MATE = 100000

export async function serverWorkers() {
  try {
    const response = await fetch('api/analysis')
    if (!response.ok) return 0
    const { workers } = await response.json()
    return Number.isInteger(workers) && workers > 0 ? workers : 0
  } catch {
    return 0
  }
}

export async function analyzePosition(fen, depth, signal) {
  const response = await fetch('api/analysis', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fen, depth }),
    signal
  })
  if (response.status === 429) {
    await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 500))
    return null
  }
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw new Error(result?.error ?? 'Server analysis is unavailable.')
  return result
}

// The chance to win, from -1 to 1, as Lichess computes it from centipawns.
export function winChance(cp) {
  if (Math.abs(cp) > MATE - 1000) return Math.sign(cp)
  const clamped = Math.max(-1000, Math.min(1000, cp))
  return 2 / (1 + Math.exp(-0.00368208 * clamped)) - 1
}

export const qualities = {
  best: 'Best',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder'
}
export const severity = { best: 0, good: 0, inaccuracy: 1, mistake: 2, blunder: 3 }

// Judges a move by how much it lowers the mover's chance to win, with the thresholds of Lichess:
// 0.1 is an inaccuracy, 0.2 a mistake and 0.3 a blunder, on the scale from -1 to 1.
export function judge(turn, uci, before, after) {
  const sign = turn === 'w' ? 1 : -1
  const drop = Math.max(0, sign * (winChance(before.cp) - winChance(after.cp)))
  const clamp = cp => Math.max(-1000, Math.min(1000, cp))
  const pawns = Math.max(0, sign * (clamp(before.cp) - clamp(after.cp))) / 100
  const quality = uci === before.best ? 'best' : drop < 0.1 ? 'good' : drop < 0.2 ? 'inaccuracy' : drop < 0.3 ? 'mistake' : 'blunder'
  return { quality, drop, pawns }
}

export function formatScore(cp) {
  const minus = '−'
  if (Math.abs(cp) > MATE - 1000) {
    const moves = MATE - Math.abs(cp)
    return moves === 0 ? 'Checkmate' : `${cp < 0 ? minus : ''}#${moves}`
  }
  const pawns = (cp / 100).toFixed(2)
  return cp > 0 ? `+${pawns}` : cp < 0 ? pawns.replace('-', minus) : '0.00'
}
