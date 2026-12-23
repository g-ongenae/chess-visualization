import { readGames, isStandard, outcome, parseMoves } from './pgn.js'
import { Positions } from './board.js'

export const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export const positionKey = fen => fen.split(' ', 4).join(' ')

export async function loadGames(files, plies) {
  const tokens = new Map()
  const names = ['']
  let moves = new Uint16Array(4096 * plies)
  let results = new Uint8Array(4096)
  let count = 0
  let skipped = 0
  for (const file of files) {
    const before = count
    for await (const { tags, text } of readGames(file)) {
      const list = isStandard(tags) ? parseMoves(text, plies) : []
      if (!list.length) {
        skipped++
        continue
      }
      if (count === results.length) {
        moves = grow(moves, moves.length * 2)
        results = grow(results, results.length * 2)
      }
      for (let i = 0; i < list.length; i++) {
        let token = tokens.get(list[i])
        if (token === undefined) {
          if (names.length > 65535) break
          token = names.length
          tokens.set(list[i], token)
          names.push(list[i])
        }
        moves[count * plies + i] = token
      }
      results[count] = outcome(tags)
      count++
    }
    console.log(`${file}: ${(count - before).toLocaleString('en-US')} games`)
  }
  return { count, plies, moves, results, names, skipped }
}

function grow(array, size) {
  const next = new array.constructor(size)
  next.set(array)
  return next
}

const createNode = (key, hash, sample, ply, clock) => ({
  key,
  hash,
  sample,
  ply,
  clock,
  games: 0,
  results: [0, 0, 0, 0],
  moves: new Map()
})

export function buildTree({ count, plies, moves, results, names }, { minGames, maxPositions }) {
  const positions = new Positions(count)
  const root = createNode(positionKey(startFen), positions.hash(0), 0, 0, 0)
  const nodes = new Map([[root.hash, root]])
  // oxlint-disable-next-line unicorn/no-new-array -- Preallocate one slot per game.
  let previous = new Array(count).fill(root)
  let alive = Int32Array.from({ length: count }, (_, g) => g)
  root.games = count
  for (let g = 0; g < count; g++) root.results[results[g]]++

  for (let ply = 0; ply < plies && alive.length; ply++) {
    const slots = new Map()
    const hashes = new Float64Array(alive.length)
    const samples = new Int32Array(alive.length)
    const tallies = new Uint32Array(alive.length * 5)
    const slotOf = new Int32Array(count)
    const next = []
    for (const g of alive) {
      const token = moves[g * plies + ply]
      if (!token || !positions.play(g, names[token])) continue
      const hash = positions.hash(g)
      let slot = slots.get(hash)
      if (slot === undefined) {
        slot = slots.size
        slots.set(hash, slot)
        hashes[slot] = hash
        samples[slot] = g
      }
      tallies[slot * 5]++
      tallies[slot * 5 + 1 + results[g]]++
      slotOf[g] = slot
      next.push(g)
    }

    const threshold = cutoff(nodes, tallies, slots.size, minGames, maxPositions)
    // oxlint-disable-next-line unicorn/no-new-array -- Preallocate one entry per position slot.
    const found = new Array(slots.size)
    for (let slot = 0; slot < slots.size; slot++) {
      let node = nodes.get(hashes[slot])
      if (!node && tallies[slot * 5] >= threshold) {
        const g = samples[slot]
        node = createNode(positions.key(g), hashes[slot], g, ply + 1, positions.clock[g])
        nodes.set(node.hash, node)
      }
      if (!node) continue
      found[slot] = node
      if (node === root) continue
      node.games += tallies[slot * 5]
      for (let r = 0; r < 4; r++) node.results[r] += tallies[slot * 5 + 1 + r]
    }

    // oxlint-disable-next-line unicorn/no-new-array -- Preallocate one slot per game.
    const current = new Array(count)
    for (const g of next) {
      const parent = previous[g]
      const child = found[slotOf[g]]
      current[g] = child
      if (!parent || !child) continue
      let move = parent.moves.get(child)
      if (!move) {
        move = { san: names[moves[g * plies + ply]], node: child, games: 0 }
        parent.moves.set(child, move)
      }
      move.games++
    }

    previous = current
    alive = Int32Array.from(next)
    console.log(`ply ${ply + 1}: ${nodes.size.toLocaleString('en-US')} positions`)
  }

  const order = select(root, nodes, maxPositions)
  for (const node of order) {
    node.fen = node === root ? startFen : `${node.key} ${node.clock} ${Math.floor(node.ply / 2) + 1}`
    if (node !== root && !node.via)
      node.path = Array.from({ length: node.ply }, (_, i) => names[moves[node.sample * plies + i]])
  }
  return order
}

function cutoff(nodes, tallies, size, minGames, maxPositions) {
  if (nodes.size + size <= maxPositions) return minGames
  const counts = new Float64Array(nodes.size + size)
  let i = 0
  for (const node of nodes.values()) counts[i++] = node.games
  for (let slot = 0; slot < size; slot++) counts[i++] = tallies[slot * 5]
  counts.sort()
  return Math.max(minGames, counts[counts.length - maxPositions])
}

function select(root, nodes, maxPositions) {
  const allowed = new Set([...nodes.values()].sort((a, b) => b.games - a.games).slice(0, maxPositions))
  allowed.add(root)
  root.parent = null
  const order = [root]
  const seen = new Set(order)
  let frontier = order
  while (frontier.length) {
    const links = []
    for (const node of frontier) {
      for (const move of node.moves.values()) {
        if (allowed.has(move.node) && !seen.has(move.node)) links.push({ from: node, move })
      }
    }
    links.sort((a, b) => b.move.games - a.move.games)
    frontier = []
    for (const { from, move } of links) {
      if (seen.has(move.node)) continue
      seen.add(move.node)
      move.node.parent = from
      move.node.via = move
      frontier.push(move.node)
      order.push(move.node)
    }
  }
  order.push(...[...allowed].filter(node => !seen.has(node)).sort((a, b) => b.games - a.games))
  for (const node of order) seen.add(node)
  for (const node of order) node.from = []
  for (const node of order) {
    node.moves = [...node.moves.values()].filter(move => seen.has(move.node)).sort((a, b) => b.games - a.games)
    for (const move of node.moves) move.node.from.push({ move, node })
  }
  for (const node of order) node.from.sort((a, b) => b.move.games - a.move.games)
  return order
}
