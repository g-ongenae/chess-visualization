import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

export const chessComPlayer = 'gongenae'
const archiveDirectory = resolve('input', 'chesscom', chessComPlayer)
const base = `https://api.chess.com/pub/player/${chessComPlayer}/games`
const monthPattern = /^(\d{4})\/(0[1-9]|1[0-2])$/

export async function savedMonths() {
  const files = await readdir(archiveDirectory).catch(error => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  return files
    .filter(file => /^\d{4}-(0[1-9]|1[0-2])\.json$/.test(file))
    .sort()
    .reverse()
}

export async function readMonth(file) {
  return JSON.parse(await readFile(join(archiveDirectory, file), 'utf8'))
}

async function request(url, etag) {
  const headers = { 'User-Agent': `chess-visualization (Chess.com user ${chessComPlayer})` }
  if (etag) headers['If-None-Match'] = etag
  for (const delay of [1, 60, 120]) {
    await wait(delay * 1000)
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) })
    if (response.status === 304) return null
    if (response.ok) return { data: await response.json(), etag: response.headers.get('etag') }
    await response.body?.cancel()
    if (response.status !== 429 && response.status < 500) throw new Error(`${url} returned HTTP ${response.status}`)
    const retryAfter = response.headers.get('retry-after')
    if (retryAfter && delay !== 120) {
      const ms = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now()
      if (ms > 0) await wait(ms)
    }
  }
  throw new Error(`Chess.com kept throttling or returning server errors for ${url}`)
}

async function sync() {
  await mkdir(archiveDirectory, { recursive: true })
  const { data } = await request(`${base}/archives`)
  if (!Array.isArray(data.archives)) throw new Error('Chess.com returned an invalid archive list')
  const months = [
    ...new Set(
      data.archives.map(url => {
        const month = typeof url === 'string' && url.startsWith(`${base}/`) && url.slice(base.length + 1)
        if (!month || !monthPattern.test(month)) throw new Error(`Unexpected Chess.com archive URL: ${url}`)
        return month
      })
    )
  ]
    .sort()
    .reverse()
  const saved = new Set(await savedMonths())
  const recent = new Date()
  const thisMonth = recent.toISOString().slice(0, 7)
  recent.setUTCDate(1)
  recent.setUTCMonth(recent.getUTCMonth() - 1)
  const previousMonth = recent.toISOString().slice(0, 7)

  for (const month of months) {
    const key = month.replace('/', '-')
    const file = `${key}.json`
    const exists = saved.has(file)
    const cached = exists ? await readMonth(file) : null
    // Refresh both sides of the month boundary so late archive updates can arrive.
    if (exists && key < previousMonth && cached.checked > key) continue
    const response = await request(`${base}/${month}`, cached?.etag)
    const games = response ? response.data.games : cached.games
    if (!Array.isArray(games)) throw new Error(`Chess.com returned invalid games for ${month}`)
    const path = join(archiveDirectory, file)
    await writeFile(
      `${path}.part`,
      JSON.stringify({ etag: response ? response.etag : cached.etag, checked: thisMonth, games })
    )
    await rename(`${path}.part`, path)
    console.log(`${month}: ${games.length} games`)
  }

  let total = 0
  for (const file of await savedMonths()) total += (await readMonth(file)).games.length
  console.log(`${chessComPlayer}: ${total} Chess.com games archived across ${months.length} months`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await sync().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
}
