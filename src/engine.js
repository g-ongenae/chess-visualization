import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { Chess } from 'chess.js'

const mate = 100000
const depthLimit = 20
const searchTimeout = 30_000
const fenFormat =
  /^[prnbqkPRNBQK1-8]+(?:\/[prnbqkPRNBQK1-8]+){7} [wb] (?:K?Q?k?q?|-) (?:[a-h][36]|-) \d{1,5} [1-9]\d{0,5}$/

export class AnalysisError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function position(fen, depth) {
  if (!Number.isInteger(depth) || depth < 1 || depth > depthLimit) {
    throw new AnalysisError(400, `Choose an analysis depth from 1 to ${depthLimit}.`)
  }
  try {
    if (typeof fen !== 'string' || fen.length > 100 || !fenFormat.test(fen)) throw new Error()
    const chess = new Chess(fen)
    const turn = chess.turn()
    const pieces = chess.board().flat().filter(Boolean)
    const otherKing = pieces.find(piece => piece.type === 'k' && piece.color !== turn)
    if (chess.isAttacked(otherKing.square, turn)) throw new Error()
    for (const color of ['w', 'b']) {
      const {
        p = 0,
        n = 0,
        b = 0,
        r = 0,
        q = 0
      } = pieces.reduce((counts, piece) => {
        if (piece.color === color) counts[piece.type] = (counts[piece.type] ?? 0) + 1
        return counts
      }, {})
      const promotions = Math.max(0, n - 2) + Math.max(0, b - 2) + Math.max(0, r - 2) + Math.max(0, q - 1)
      if (p + promotions > 8) throw new Error()
    }
    const [, , rights, , halfmoves, fullmoves] = fen.split(' ')
    if (Number(halfmoves) > 32767 || Number(fullmoves) > 50000 + Number(turn === 'w')) throw new Error()
    for (const [right, king, rook, color] of [
      ['K', 'e1', 'h1', 'w'],
      ['Q', 'e1', 'a1', 'w'],
      ['k', 'e8', 'h8', 'b'],
      ['q', 'e8', 'a8', 'b']
    ]) {
      if (!rights.includes(right)) continue
      if (
        chess.get(king)?.type !== 'k' ||
        chess.get(king).color !== color ||
        chess.get(rook)?.type !== 'r' ||
        chess.get(rook).color !== color
      )
        throw new Error()
    }
    return chess
  } catch {
    throw new AnalysisError(400, 'Send a valid standard chess position in FEN.')
  }
}

export function createEnginePool(executable, workers) {
  const slots = Array.from({ length: workers }, () => ({ child: null, ready: false, job: null }))
  const queue = []

  function dispatch() {
    for (const slot of slots) {
      if (!queue.length) return
      if (slot.job || (slot.child && !slot.ready)) continue
      slot.job = queue.shift()
      slot.job.signal.removeEventListener('abort', slot.job.cancel)
      if (slot.child) search(slot)
      else start(slot)
    }
  }

  function start(slot) {
    const child = spawn(executable, { stdio: ['pipe', 'pipe', 'ignore'] })
    slot.child = child
    slot.timer = setTimeout(() => child.kill('SIGKILL'), searchTimeout)
    child.stdin.on('error', () => child.kill('SIGKILL'))
    child.on('error', error => console.error(`Stockfish: ${error.message}`))
    child.once('close', (code, signal) => {
      clearTimeout(slot.timer)
      slot.job?.reject(new AnalysisError(503, 'The server engine stopped. Try importing again.'))
      if (code || signal) console.error(`Stockfish exited (${signal ?? code}).`)
      slot.child = null
      slot.job = null
      slot.ready = false
      dispatch()
    })
    const lines = createInterface({ input: child.stdout })
    lines.on('line', line => {
      if (line === 'uciok') {
        child.stdin.write('setoption name Threads value 1\nsetoption name Hash value 16\nisready\n')
      } else if (line === 'readyok' && !slot.ready) {
        slot.ready = true
        search(slot)
      } else if (slot.job && slot.ready) {
        readSearch(slot, line)
      }
    })
    child.stdin.write('uci\n')
  }

  function search(slot) {
    clearTimeout(slot.timer)
    slot.timer = setTimeout(() => slot.child.kill('SIGKILL'), searchTimeout)
    slot.child.stdin.write(`ucinewgame\nposition fen ${slot.job.fen}\ngo depth ${slot.job.depth}\n`)
  }

  function readSearch(slot, line) {
    const job = slot.job
    if (line.startsWith('info ') && !/\b(?:lowerbound|upperbound)\b/.test(line)) {
      const depth = /\bdepth (\d+)/.exec(line)
      const score = /\bscore (cp|mate) (-?\d+)/.exec(line)
      if (!depth || !score) return
      const value = Number(score[2])
      const cp = score[1] === 'cp' ? value : value > 0 ? mate - value : -mate - value
      const pv = /\bpv (.+)$/.exec(line)?.[1].trim().split(/\s+/).slice(0, 8) ?? []
      job.result = { depth: Math.max(Number(depth[1]), job.depth), cp: job.turn === 'w' ? cp : -cp, pv }
    } else if (line.startsWith('bestmove ')) {
      clearTimeout(slot.timer)
      slot.job = null
      if (job.result) {
        const best = line.split(/\s+/)[1]
        job.resolve({ ...job.result, best: best === '(none)' || best === '0000' ? null : best })
      } else {
        job.reject(new AnalysisError(503, 'The server engine returned no evaluation.'))
      }
      dispatch()
    }
  }

  return {
    analyze(fen, depth, signal) {
      signal.throwIfAborted()
      const chess = position(fen, depth)
      const turn = chess.turn()
      if (!chess.moves().length) {
        const cp = chess.inCheck() ? (turn === 'w' ? -mate : mate) : 0
        return { depth, cp, best: null, pv: [] }
      }
      if (queue.length >= workers * 4) throw new AnalysisError(429, 'The server engine is busy.')
      return new Promise((resolve, reject) => {
        const job = { fen: chess.fen(), depth, turn, signal, resolve, reject, result: null }
        job.cancel = () => {
          queue.splice(queue.indexOf(job), 1)
          reject(signal.reason)
        }
        signal.addEventListener('abort', job.cancel, { once: true })
        queue.push(job)
        dispatch()
      })
    }
  }
}
