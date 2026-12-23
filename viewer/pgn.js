import { startFen } from './ui.js'

const tagLine = /^\[(\w+)\s+"(.*)"\]$/
const endings = new Set(['1-0', '0-1', '1/2-1/2', '½-½', '*'])

// Splits PGN text into games: { tags, moves }, with the moves of the main line in SAN.
export function parsePgn(text) {
  const games = []
  let tags = {}
  let body = []
  const flush = () => {
    if (body.length || Object.keys(tags).length) games.push({ tags, moves: parseMoves(body.join('\n')) })
    tags = {}
    body = []
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const tag = line.startsWith('[') && tagLine.exec(line)
    if (tag) {
      if (body.length) flush()
      tags[tag[1]] = tag[2].replace(/\\(["\\])/g, '$1')
    } else if (line && !line.startsWith('%')) {
      body.push(line)
    }
  }
  flush()
  return games
}

function parseMoves(text) {
  const moves = []
  let depth = 0
  let start = -1
  for (let i = 0; i <= text.length; i++) {
    const c = text[i]
    if (c !== undefined && c !== ' ' && c !== '\n' && c !== '\t' && c !== '{' && c !== '(' && c !== ')' && c !== ';') {
      if (start < 0) start = i
      continue
    }
    if (start >= 0) {
      if (depth === 0) {
        const move = cleanMove(text.slice(start, i))
        if (move === null) return moves
        if (move) moves.push(move)
      }
      start = -1
    }
    if (c === '{' || c === ';') {
      const end = text.indexOf(c === '{' ? '}' : '\n', i)
      if (end < 0) return moves
      i = end
    } else if (c === '(') {
      depth++
    } else if (c === ')') {
      depth = Math.max(0, depth - 1)
    }
  }
  return moves
}

function cleanMove(token) {
  if (endings.has(token)) return null
  const move = token
    .replace(/^\d+\.+/, '')
    .replace(/[+#!?]+$/, '')
    .replace(/^0-0-0$/, 'O-O-O')
    .replace(/^0-0$/, 'O-O')
  if (!move || move[0] === '$') return ''
  if (move === '--' || move === 'Z0') return null
  return move
}

function isStandard(tags) {
  const variant = (tags.Variant ?? 'standard').toLowerCase()
  if (variant !== 'standard' && variant !== 'chess') return false
  return !tags.FEN || tags.FEN === startFen
}

// The names that play the most games, most first: the owner of the games is usually the first.
export function players(games) {
  const counts = new Map()
  for (const { tags } of games) {
    for (const name of new Set([tags.White, tags.Black].filter(Boolean))) {
      const key = name.toLowerCase()
      const entry = counts.get(key) ?? { name, games: 0 }
      entry.games++
      counts.set(key, entry)
    }
  }
  return [...counts.values()].sort((a, b) => b.games - a.games)
}

// Turns parsed games into the games of one player. Skips variants, games from a set-up position and games of other players.
export function gamesOf(parsed, names, source) {
  const wanted = new Set(names.map(name => name.trim().toLowerCase()).filter(Boolean))
  const games = []
  let skipped = 0
  for (const { tags, moves } of parsed) {
    const white = (tags.White ?? '').toLowerCase()
    const black = (tags.Black ?? '').toLowerCase()
    const color = wanted.has(white) ? 'w' : wanted.has(black) ? 'b' : null
    if (!color || !isStandard(tags) || !moves.length) {
      skipped++
      continue
    }
    const result = tags.Result ?? '*'
    const won = color === 'w' ? '1-0' : '0-1'
    const lost = color === 'w' ? '0-1' : '1-0'
    const date = (tags.UTCDate ?? tags.Date ?? '').replaceAll('.', '-')
    const time = tags.UTCTime ?? tags.EndTime?.split(' ')[0] ?? ''
    games.push({
      id:
        tags.Link ??
        (tags.Site?.startsWith('http')
          ? tags.Site
          : `${tags.White}|${tags.Black}|${date}|${time}|${moves.slice(0, 30).join(' ')}`),
      url: tags.Link ?? (tags.Site?.startsWith('http') ? tags.Site : ''),
      source,
      color,
      player: color === 'w' ? tags.White : tags.Black,
      opponent: (color === 'w' ? tags.Black : tags.White) ?? '?',
      opponentElo: (color === 'w' ? tags.BlackElo : tags.WhiteElo) ?? '',
      outcome:
        result === won ? 'win' : result === lost ? 'loss' : result === '1/2-1/2' || result === '½-½' ? 'draw' : null,
      date: /^\d{4}-\d\d-\d\d$/.test(date) ? date : '',
      time,
      speed: speedOf(tags),
      moves
    })
  }
  return { games, skipped }
}

function speedOf(tags) {
  const control = tags.TimeControl ?? ''
  if (control.includes('/') || /correspondence|daily/i.test(tags.Event ?? '')) return 'daily'
  const [base, increment = 0] = control.split('+').map(Number)
  if (!Number.isFinite(base)) return ''
  const total = base + 40 * increment
  return total < 180 ? 'bullet' : total < 480 ? 'blitz' : total < 1500 ? 'rapid' : 'classical'
}

export function mergeGames(...lists) {
  const seen = new Map()
  for (const game of lists.flat()) if (!seen.has(game.id)) seen.set(game.id, game)
  return [...seen.values()].sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))
}
