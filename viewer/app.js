import { Chess } from 'chess.js'
import { createGraph } from './graph.js'
import { createBoard } from './board.js'
import {
  $,
  number,
  percent,
  keyOf,
  escape,
  link,
  label,
  lineText,
  moveRows,
  setupTheme,
  setupDialog,
  placeTooltip,
  setupSearch,
  onKeys
} from './ui.js'

const families = {
  A: 'Flank openings',
  B: 'Semi-open games',
  C: 'Open games and French',
  D: 'Closed games',
  E: 'Indian defences'
}

const params = new URLSearchParams(location.search)
if (params.has('embed')) document.body.classList.add('embed')
if (params.get('legend') === 'off') document.body.classList.add('no-legend')

const data = await (await fetch('data/graph.json')).json()
const nodes = data.nodes
const edges = data.links.map(([source, target, games, san]) => ({
  source: nodes[source],
  target: nodes[target],
  games,
  san
}))
const byKey = new Map()
for (const node of nodes) {
  node.parent = node.parent >= 0 ? nodes[node.parent] : null
  node.family = families[node.eco[0]] ? node.eco[0] : ''
  node.label = node.depth ? label(node.depth, node.line.at(-1)) : 'Start'
  node.out = []
  node.in = []
  byKey.set(keyOf(node.fen), node)
}
for (const edge of edges) {
  edge.source.out.push(edge)
  edge.target.in.push(edge)
}
for (const node of nodes) {
  node.out.sort((a, b) => b.games - a.games)
  node.in.sort((a, b) => b.games - a.games)
}

const chess = new Chess()
const state = { moves: [], node: nodes[0], path: [nodes[0]] }
const board = createBoard($('board'), { onMove: move => play(move) })
setupTheme($('theme'), params)
const graph = createGraph(
  $('graph'),
  { nodes, edges },
  { onPick: node => goTo(node.line), onHover: tooltip, still: params.has('still') }
)

$('summary').textContent = `${number(data.meta.positions)} positions · ${number(data.meta.games)} games`
renderAbout()
$('legend').innerHTML = Object.entries(families)
  .map(
    ([letter, name]) =>
      `<li><span class="dot" style="background: var(--eco-${letter.toLowerCase()})"></span><b>${letter}</b>${name}</li>`
  )
  .join('')

setupDialog($('about'), $('about-open'), $('about-close'))
$('fit').addEventListener('click', () => graph.fit())
$('back').addEventListener('click', back)
$('forward').addEventListener('click', forward)
$('start').addEventListener('click', () => goTo([]))
$('flip').addEventListener('click', () => board.flip())
$('line').addEventListener('click', event => {
  const ply = event.target.closest('button')?.dataset.ply
  if (ply) goTo(state.moves.slice(0, Number(ply)))
})
for (const id of ['next', 'previous']) {
  const list = $(id)
  list.addEventListener('click', event => {
    const row = event.target.closest('li[data-index]')
    if (!row) return
    const edge = (id === 'next' ? state.node.out : state.node.in)[row.dataset.index]
    if (id === 'next') play(edge.san)
    else goTo(edge.source.line)
  })
  list.addEventListener('pointerover', event => {
    const row = event.target.closest('li[data-index]')
    const edge = row && (id === 'next' ? state.node.out : state.node.in)[row.dataset.index]
    graph.highlight(edge ? (id === 'next' ? edge.target : edge.source) : null)
  })
  list.addEventListener('pointerleave', () => graph.highlight(null))
}

onKeys({ ArrowLeft: back, ArrowRight: forward, Home: () => goTo([]), f: () => board.flip() })

setupSearch($('search'), $('results'), {
  candidates: () => nodes.filter(node => node.named),
  choose: node => goTo(node.line)
})
addEventListener('hashchange', fromHash)
fromHash()
const zoom = Number(params.get('zoom'))
if (zoom > 0) graph.settled(() => graph.frame(state.node ?? state.path.at(-1), zoom))
if (params.has('still')) graph.render()

function fromHash() {
  const moves = decodeURIComponent(location.hash.slice(1)).split(',').filter(Boolean)
  if (moves.join() !== state.moves.join() || !moves.length) goTo(moves)
}

function goTo(moves) {
  chess.reset()
  const played = []
  for (const san of moves) {
    try {
      played.push(chess.move(san).san)
    } catch {
      break
    }
  }
  update(played)
}

function play(move) {
  try {
    const done = chess.move(move)
    update([...state.moves, done.san])
  } catch {
    board.set(chess, chess.history({ verbose: true }).at(-1))
  }
}

function back() {
  if (state.moves.length) goTo(state.moves.slice(0, -1))
}

function forward() {
  const edge = state.node?.out[0]
  if (edge) play(edge.san)
}

function update(moves) {
  const replay = new Chess()
  const path = [nodes[0]]
  let opening = null
  for (const san of moves) {
    replay.move(san)
    const key = keyOf(replay.fen())
    const node = byKey.get(key)
    if (node) path.push(node)
    if (data.openings[key]) opening = data.openings[key]
  }
  state.moves = moves
  state.node = byKey.get(keyOf(chess.fen())) ?? null
  state.path = path
  state.opening = opening
  history.replaceState(null, '', moves.length ? `#${moves.join(',')}` : location.pathname + location.search)
  graph.focus(state.node, path)
  render()
}

function render() {
  const node = state.node
  const [eco, name] = node?.opening ? [node.eco, node.opening] : (state.opening ?? ['', ''])
  $('title').textContent = name || 'Starting position'
  $('title').title = name
  $('eco').hidden = !eco
  $('eco').textContent = eco
  board.set(chess, chess.history({ verbose: true }).at(-1))
  $('status').textContent = node ? '' : 'Not in the graph'
  $('back').disabled = !state.moves.length
  $('forward').disabled = !node?.out.length
  $('line').innerHTML =
    moveRows(state.moves, state.moves.length - 1) ||
    '<li class="empty">Make a move on the board or click a position in the graph.</li>'
  renderResults(node)
  renderNext(node)
  renderPrevious(node)
}

function renderResults(node) {
  $('games').textContent = node ? `${number(node.games)} games` : ''
  if (!node) {
    $('results-body').innerHTML = '<p class="note">This position is not one of the positions in the graph.</p>'
    return
  }
  const total = node.white + node.draws + node.black
  $('results-body').innerHTML = `${bar(node)}
    <ul class="facts">
      <li><i style="background: var(--result-white)"></i>White <b>${percent(node.white, total)}</b></li>
      <li><i style="background: var(--result-draw)"></i>Draw <b>${percent(node.draws, total)}</b></li>
      <li><i style="background: var(--result-black)"></i>Black <b>${percent(node.black, total)}</b></li>
    </ul>`
}

function bar(node) {
  const total = node.white + node.draws + node.black || 1
  return `<div class="bar"><span class="w" style="width: ${(node.white / total) * 100}%"></span><span class="d" style="width: ${(node.draws / total) * 100}%"></span><span class="b" style="width: ${(node.black / total) * 100}%"></span></div>`
}

function renderNext(node) {
  const list = node?.out ?? []
  $('next-caption').textContent = list.length ? `${list.length} in the graph` : ''
  $('next').innerHTML = list.length
    ? list
        .map(
          (edge, i) => `<li data-index="${i}" title="${escape(edge.target.opening)}">
        <span class="move">${escape(label(state.moves.length + 1, edge.san))}</span>
        <span class="share">${bar(edge.target)}</span>
        <span class="count">${number(edge.games)} · ${percent(edge.games, node.games)}</span>
      </li>`
        )
        .join('')
    : `<li class="empty">${node ? 'No position after this one is in the graph.' : 'Go back to a position in the graph to see its moves.'}</li>`
}

function renderPrevious(node) {
  const list = node?.in ?? []
  $('previous-caption').textContent = list.length > 1 ? `${list.length} move orders` : ''
  $('previous').innerHTML = list.length
    ? list
        .map(
          (edge, i) => `<li data-index="${i}" title="${escape(edge.source.line.join(' '))}">
        <span class="move">${escape(label(edge.source.depth + 1, edge.san))}</span>
        <span class="from">after ${escape(edge.source.depth ? lineText(edge.source.line) : 'the start')}</span>
        <span class="count">${number(edge.games)}</span>
      </li>`
        )
        .join('')
    : `<li class="empty">${node?.depth === 0 ? 'This is the starting position.' : 'No earlier position in the graph leads here.'}</li>`
}

function tooltip(node, event) {
  const tip = $('tooltip')
  if (!node || !event) {
    tip.hidden = true
    return
  }
  const total = node.white + node.draws + node.black
  tip.innerHTML = `<div class="head"><b>${escape(node.label)}</b><span>${escape(node.opening || 'Starting position')}</span></div>
    <div>${escape(lineText(node.line)) || 'No moves yet'}</div>
    <div>${number(node.games)} games · White ${percent(node.white, total)} · Draw ${percent(node.draws, total)} · Black ${percent(node.black, total)}</div>`
  placeTooltip(tip, event)
}

function renderAbout() {
  const { meta } = data
  const source = meta.source
    ? meta.sourceUrl
      ? link(meta.sourceUrl, meta.source)
      : escape(meta.source)
    : 'your own PGN files'
  $('about-body').innerHTML = `
    <p>Every position from the first ${Math.ceil(meta.plies / 2)} moves of ${number(meta.games)} chess games, as one graph. Different move orders that reach the same position meet in one node. Node size is the number of games and color is the opening family.</p>
    <p>Click a position to see its board, results and next moves, or play moves on the board yourself.</p>
    <p>To see your own games as a graph, with Stockfish judging every move, open <a href="games.html">Your games</a>.</p>
    <h3>Credits</h3>
    <ul>
      <li>Games from ${source}${meta.sourceNote ? `<span>${escape(meta.sourceNote)}</span>` : ''}</li>
      <li>Opening names from ${link('https://github.com/lichess-org/chess-openings', 'lichess-org/chess-openings')}<span>CC0 1.0</span></li>
      <li>Chess pieces by ${link('https://commons.wikimedia.org/wiki/User:Cburnett', 'Colin M.L. Burnett')}<span>${link('https://creativecommons.org/licenses/by-sa/3.0/', 'CC BY-SA 3.0')}</span></li>
      <li>Built with ${link('https://github.com/jhlywa/chess.js', 'chess.js')} and ${link('https://d3js.org/d3-force', 'd3-force')}<span>BSD 2-Clause and ISC licenses</span></li>
    </ul>
    <h3>Source code</h3>
    <p>${link('https://github.com/joshuadam/chess-visualization', 'joshuadam/chess-visualization')} on GitHub, MIT license.</p>
    <p>This is an independent project. It is not affiliated with or endorsed by Lichess or Chess.com.</p>`
}
