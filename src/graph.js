import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Chess } from 'chess.js'
import { Positions } from './board.js'
import { parseMoves } from './pgn.js'
import { positionKey, startFen } from './tree.js'

export const sourceOptions = {
  source: { type: 'string' },
  'source-url': { type: 'string' },
  'source-note': { type: 'string' }
}

export const graphFile = dir => join(dir, 'graph.json')

// The named openings from data/openings.tsv, by position: { key: [eco, name] }.
export async function loadOpenings() {
  const file = new URL('../data/openings.tsv', import.meta.url)
  const rows = (await readFile(file, 'utf8'))
    .split(/\r?\n/)
    .slice(1)
    .map(row => row.split('\t'))
    .filter(row => row[2])
  const positions = new Positions(rows.length)
  const openings = {}
  rows.forEach(([eco, name, pgn], i) => {
    if (parseMoves(pgn, 100).every(san => positions.play(i, san))) openings[positions.key(i)] = [eco, name]
  })
  return openings
}

// Turns the positions from buildTree into the graph the viewer draws.
// Nodes are sorted by games, most played first, so the starting position is node 0.
// A link is [from, to, games, san]. A node's parent is the last position on its move order that is in the graph.
export function makeGraph(order, openings) {
  describe(order, openings)
  const sorted = [...order].sort((a, b) => b.games - a.games)
  const index = new Map(sorted.map((node, i) => [node, i]))
  const keys = new Map(sorted.map((node, i) => [node.key, i]))
  const positions = new Positions(sorted.length)
  const links = []
  const nodes = sorted.map((node, i) => {
    let parent = i ? 0 : -1
    for (let ply = 0; ply < node.line.length - 1; ply++) {
      if (!positions.play(i, node.line[ply])) break
      const found = keys.get(positions.key(i))
      if (found !== undefined && found !== i) parent = found
    }
    for (const move of node.moves) links.push([i, index.get(move.node), move.games, move.san])
    const [white, draws, black] = node.results
    return {
      fen: node.fen,
      games: node.games,
      white,
      draws,
      black,
      eco: node.opening?.[0] ?? '',
      opening: node.opening?.[1] ?? '',
      named: Boolean(openings[node.key]),
      line: node.line,
      parent,
      depth: node.line.length
    }
  })
  const meta = {
    positions: nodes.length,
    games: nodes[0]?.games ?? 0,
    plies: Math.max(0, ...nodes.map(node => node.depth))
  }
  return { meta, nodes, links }
}

// Gives every position a move order that reaches it (line, as SAN moves) and the opening it belongs to,
// and writes the moves in standard notation.
function describe(order, openings) {
  const board = new Chess()
  for (const node of order) {
    if (node.via) {
      node.line = [...node.parent.line, node.via.san]
      node.opening = openings[node.key] ?? node.parent.opening
    } else if (node.path) {
      node.line = []
      board.load(startFen)
      for (const san of node.path) {
        node.line.push(board.move(san).san)
        node.opening = openings[positionKey(board.fen())] ?? node.opening
      }
    } else {
      node.line = []
    }
    board.load(node.fen)
    for (const move of node.moves) {
      move.san = board.move(move.san).san
      board.undo()
    }
  }
}

// Reads the graph that npm start wrote, with the source of the games and the opening names for the viewer.
export async function loadGraph(dir, values = {}) {
  let graph
  try {
    graph = JSON.parse(await readFile(graphFile(dir), 'utf8'))
  } catch {
    return null
  }
  const meta = {
    ...graph.meta,
    source: values.source ?? '',
    sourceUrl: values['source-url'] ?? '',
    sourceNote: values['source-note'] ?? ''
  }
  return { meta, nodes: graph.nodes, links: graph.links, openings: await loadOpenings() }
}
