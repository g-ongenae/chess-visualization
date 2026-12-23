const PAWN = 1
const KNIGHT = 2
const BISHOP = 3
const ROOK = 4
const QUEEN = 5
const KING = 6
const BLACK = 8

const letters = '.PNBRQK..pnbrqk'
const pieces = { N: KNIGHT, B: BISHOP, R: ROOK, Q: QUEEN, K: KING }
const knightSteps = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2]
]
const rookSteps = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1]
]
const bishopSteps = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1]
]
const kingSteps = [...rookSteps, ...bishopSteps]
const steps = { [KNIGHT]: knightSteps, [BISHOP]: bishopSteps, [ROOK]: rookSteps, [QUEEN]: kingSteps, [KING]: kingSteps }
const sanPattern = /^([NBRQK])?([a-h])?([1-8])?x?([a-h])([1-8])(?:=?([NBRQ]))?$/
const corners = { 0: 2, 7: 1, 56: 8, 63: 4 }
const backRank = [ROOK, KNIGHT, BISHOP, QUEEN, KING, BISHOP, KNIGHT, ROOK]

export class Positions {
  constructor(count) {
    this.board = new Uint8Array(count * 64)
    this.turn = new Uint8Array(count)
    this.castling = new Uint8Array(count).fill(15)
    this.ep = new Int8Array(count).fill(-1)
    this.clock = new Uint8Array(count)
    for (let g = 0; g < count; g++) {
      const o = g * 64
      for (let f = 0; f < 8; f++) {
        this.board[o + f] = backRank[f]
        this.board[o + 8 + f] = PAWN
        this.board[o + 48 + f] = PAWN | BLACK
        this.board[o + 56 + f] = backRank[f] | BLACK
      }
    }
  }

  key(g) {
    const b = this.board
    const o = g * 64
    let fen = ''
    for (let r = 7; r >= 0; r--) {
      let empty = 0
      for (let f = 0; f < 8; f++) {
        const piece = b[o + f + 8 * r]
        if (!piece) {
          empty++
          continue
        }
        if (empty) fen += empty
        empty = 0
        fen += letters[piece]
      }
      if (empty) fen += empty
      if (r) fen += '/'
    }
    const c = this.castling[g]
    const rights = (c & 1 ? 'K' : '') + (c & 2 ? 'Q' : '') + (c & 4 ? 'k' : '') + (c & 8 ? 'q' : '')
    const ep = this.ep[g]
    return `${fen} ${this.turn[g] ? 'b' : 'w'} ${rights || '-'} ${ep < 0 ? '-' : String.fromCharCode(97 + (ep % 8)) + (1 + (ep >> 3))}`
  }

  hash(g) {
    const b = this.board
    const o = g * 64
    let h1 = 0xdeadbeef ^ this.turn[g]
    let h2 = 0x41c6ce57 ^ (this.castling[g] << 8) ^ ((this.ep[g] + 1) << 16)
    for (let i = 0; i < 64; i++) {
      h1 = Math.imul(h1 ^ b[o + i], 2654435761)
      h2 = Math.imul(h2 ^ b[o + i], 1597334677)
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
    return 4294967296 * (2097151 & h2) + (h1 >>> 0)
  }

  play(g, san) {
    const b = this.board
    const o = g * 64
    const color = this.turn[g] ? BLACK : 0
    const dir = color ? -1 : 1

    if (san === 'O-O' || san === 'O-O-O') {
      const r = color ? 56 : 0
      const long = san === 'O-O-O'
      if (!(this.castling[g] & ((long ? 2 : 1) << (color ? 2 : 0)))) return false
      if (b[o + r + 4] !== (KING | color) || b[o + r + (long ? 0 : 7)] !== (ROOK | color)) return false
      b[o + r + 4] = 0
      b[o + r + (long ? 0 : 7)] = 0
      b[o + r + (long ? 2 : 6)] = KING | color
      b[o + r + (long ? 3 : 5)] = ROOK | color
      this.castling[g] &= color ? 3 : 12
      this.ep[g] = -1
      this.clock[g]++
      this.turn[g] ^= 1
      return true
    }

    const match = sanPattern.exec(san)
    if (!match) return false
    const type = match[1] ? pieces[match[1]] : PAWN
    const fromFile = match[2] ? match[2].charCodeAt(0) - 97 : -1
    const fromRank = match[3] ? match[3] - 1 : -1
    const toFile = match[4].charCodeAt(0) - 97
    const toRank = match[5] - 1
    const to = toFile + 8 * toRank
    const piece = type | color
    const candidates = []

    if (type === PAWN) {
      if (fromFile >= 0 && fromFile !== toFile) {
        const from = fromFile + 8 * (toRank - dir)
        if (b[o + from] === piece) candidates.push(from)
      } else if (b[o + to - 8 * dir] === piece) {
        candidates.push(to - 8 * dir)
      } else if (!b[o + to - 8 * dir] && toRank === (color ? 4 : 3) && b[o + to - 16 * dir] === piece) {
        candidates.push(to - 16 * dir)
      }
    } else {
      const slide = type === BISHOP || type === ROOK || type === QUEEN
      for (const [df, dr] of steps[type]) {
        let f = toFile + df
        let r = toRank + dr
        while (f >= 0 && f < 8 && r >= 0 && r < 8) {
          const square = f + 8 * r
          const found = b[o + square]
          if (found === piece && (fromFile < 0 || f === fromFile) && (fromRank < 0 || r === fromRank))
            candidates.push(square)
          if (found || !slide) break
          f += df
          r += dr
        }
      }
    }

    const legal = candidates.length > 1 ? candidates.filter(from => this.#safe(g, from, to, color)) : candidates
    if (legal.length !== 1) return false
    const from = legal[0]
    const promotion = match[6] ? pieces[match[6]] : 0
    this.clock[g] = type === PAWN || b[o + to] ? 0 : this.clock[g] + 1
    if (type === PAWN && to === this.ep[g] && !b[o + to]) b[o + to - 8 * dir] = 0
    b[o + to] = promotion ? promotion | color : piece
    b[o + from] = 0
    if (type === KING) this.castling[g] &= color ? 3 : 12
    this.castling[g] &= ~((corners[from] ?? 0) | (corners[to] ?? 0))
    this.ep[g] = -1
    if (type === PAWN && Math.abs(to - from) === 16) this.#enPassant(g, from + 8 * dir, to, color)
    this.turn[g] ^= 1
    return true
  }

  #enPassant(g, square, pawn, color) {
    const b = this.board
    const o = g * 64
    const enemy = PAWN | (color ^ BLACK)
    const file = pawn % 8
    for (const df of [-1, 1]) {
      if (file + df < 0 || file + df > 7 || b[o + pawn + df] !== enemy) continue
      b[o + square] = enemy
      b[o + pawn + df] = 0
      b[o + pawn] = 0
      const safe = !this.#attacked(g, this.#king(g, color ^ BLACK), color)
      b[o + square] = 0
      b[o + pawn + df] = enemy
      b[o + pawn] = PAWN | color
      if (safe) {
        this.ep[g] = square
        return
      }
    }
  }

  #safe(g, from, to, color) {
    const b = this.board
    const o = g * 64
    const moving = b[o + from]
    const captured = b[o + to]
    b[o + to] = moving
    b[o + from] = 0
    const safe = !this.#attacked(g, this.#king(g, color), color ^ BLACK)
    b[o + from] = moving
    b[o + to] = captured
    return safe
  }

  #king(g, color) {
    const o = g * 64
    for (let s = 0; s < 64; s++) if (this.board[o + s] === (KING | color)) return s
    return -1
  }

  #attacked(g, square, by) {
    if (square < 0) return false
    const b = this.board
    const o = g * 64
    const file = square % 8
    const rank = square >> 3
    const at = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? b[o + f + 8 * r] : 0)
    const pawnRank = rank - (by ? -1 : 1)
    if (at(file - 1, pawnRank) === (PAWN | by) || at(file + 1, pawnRank) === (PAWN | by)) return true
    for (const [df, dr] of knightSteps) if (at(file + df, rank + dr) === (KNIGHT | by)) return true
    for (const [df, dr] of kingSteps) if (at(file + df, rank + dr) === (KING | by)) return true
    for (const [list, slider] of [
      [rookSteps, ROOK],
      [bishopSteps, BISHOP]
    ]) {
      for (const [df, dr] of list) {
        let f = file + df
        let r = rank + dr
        while (f >= 0 && f < 8 && r >= 0 && r < 8) {
          const found = b[o + f + 8 * r]
          if (found === (slider | by) || found === (QUEEN | by)) return true
          if (found) break
          f += df
          r += dr
        }
      }
    }
    return false
  }
}
