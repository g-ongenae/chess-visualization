import { Chess } from 'chess.js'
import { keyOf, label } from './ui.js'

// The graph of a player's games: those with one color ('w' or 'b'), or all of them when color is null.
// Nodes are positions and edges are moves:
//   node: { index, key, fen, turn, games, yours, win, draw, loss, list (the games), out, in, parent, via, depth, line, label, eco, opening, named }
//   edge: { index, source, target, san, uci, games, mine }
// paths holds one { game, edges } per game: the edges it went through, in order.
// games counts every game. yours counts the games where the player is to move in the position, and mine the games
// where the player made the move, so a move with mine 0 was only ever played by the opponents.
// parent and via (the edge from the parent) make a tree for the layout:
// every position hangs from the position it is reached from most often, by the fewest moves.
export function buildRepertoire(games, { color = null, plies, openings }) {
  const chess = new Chess()
  const root = createNode(chess.fen(), 0)
  const nodes = [root]
  const edges = []
  const byKey = new Map([[root.key, root]])
  const list = color ? games.filter(game => game.color === color) : games
  const paths = []

  for (const game of list) {
    chess.reset()
    const path = []
    paths.push({ game, edges: path })
    let node = root
    const seen = new Set([root])
    count(root, game)
    for (const san of game.moves.slice(0, plies)) {
      let move
      try {
        move = chess.move(san)
      } catch {
        break
      }
      const fen = chess.fen()
      const key = keyOf(fen)
      let next = byKey.get(key)
      if (!next) {
        next = createNode(fen, nodes.length)
        nodes.push(next)
        byKey.set(key, next)
      }
      let edge = node.out.find(item => item.target === next)
      if (!edge) {
        edge = {
          index: edges.length,
          source: node,
          target: next,
          san: move.san,
          uci: move.from + move.to + (move.promotion ?? ''),
          games: 0,
          mine: 0
        }
        edges.push(edge)
        node.out.push(edge)
        next.in.push(edge)
      }
      edge.games++
      if (node.turn === game.color) edge.mine++
      path.push(edge)
      if (!seen.has(next)) {
        seen.add(next)
        count(next, game)
      }
      node = next
    }
  }

  root.parent = null
  root.via = null
  root.depth = 0
  root.line = []
  let frontier = [root]
  const placed = new Set(frontier)
  const order = [root]
  while (frontier.length) {
    const links = frontier.flatMap(node => node.out.filter(edge => !placed.has(edge.target)))
    links.sort((a, b) => b.games - a.games)
    frontier = []
    for (const edge of links) {
      const child = edge.target
      if (placed.has(child)) continue
      placed.add(child)
      child.parent = edge.source
      child.via = edge
      child.depth = edge.source.depth + 1
      child.line = [...edge.source.line, edge.san]
      frontier.push(child)
      order.push(child)
    }
  }

  for (const node of order) {
    const named = openings[node.key]
    node.named = !!named
    ;[node.eco, node.opening] = named ?? (node.parent ? [node.parent.eco, node.parent.opening] : ['', ''])
    node.label = node.depth ? label(node.depth, node.line.at(-1)) : 'Start'
    node.out.sort((a, b) => b.games - a.games)
    node.in.sort((a, b) => b.games - a.games)
    node.list.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))
  }
  return { color, nodes, edges, byKey, root, games: list, paths }
}

function createNode(fen, index) {
  return {
    index,
    key: keyOf(fen),
    fen,
    turn: fen.split(' ')[1],
    games: 0,
    yours: 0,
    win: 0,
    draw: 0,
    loss: 0,
    list: [],
    out: [],
    in: []
  }
}

function count(node, game) {
  node.games++
  if (node.turn === game.color) node.yours++
  if (game.outcome) node[game.outcome]++
  node.list.push(game)
}
