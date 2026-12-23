import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { chessComPlayer, savedMonths, readMonth } from './chesscom.js'
import { gzipSync } from 'node:zlib'
import { loadGraph, sourceOptions } from './graph.js'
import { viewer, vendor, vendorFile, vendorLicense, vendorLicenseName } from './site.js'
import { AnalysisError, createEnginePool } from './engine.js'

const { values } = parseArgs({
  options: {
    output: { type: 'string', default: 'output' },
    port: { type: 'string', default: '4174' },
    host: { type: 'string', default: '127.0.0.1' },
    engine: { type: 'string', default: join(os.homedir(), '.local/opt/stockfish-rust/bin/stockfish') },
    'engine-workers': {
      type: 'string',
      default: String(Math.max(1, Math.min(4, (os.availableParallelism?.() ?? os.cpus().length) - 1)))
    },
    ...sourceOptions
  }
})

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
}

const workers = Number(values['engine-workers'])
if (!Number.isInteger(workers) || workers < 1 || workers > 16) {
  throw new Error('--engine-workers must be an integer from 1 to 16.')
}
const engine = createEnginePool(values.engine, workers)
const graph = await loadGraph(resolve(values.output), values)
if (!graph?.nodes.length) {
  console.log(`No graph found in ${resolve(values.output)}. Run npm start first.`)
  process.exit(1)
}
const body = gzipSync(JSON.stringify(graph))
const openings = gzipSync(JSON.stringify(graph.openings))
const licenses = new Map(Object.keys(vendor).map(name => [vendorLicenseName(name), vendorLicense(name)]))

createServer({ requestTimeout: 15_000 }, async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost')
    const path = decodeURIComponent(url.pathname)
    if (path === '/api/chesscom/games.pgn') return await chessComGames(request, response, url)
    if (path === '/api/analysis') return await analyze(request, response)
    if (path === '/data/graph.json' || path === '/data/openings.json') {
      response.writeHead(200, { 'content-type': types['.json'], 'content-encoding': 'gzip' })
      return response.end(path === '/data/graph.json' ? body : openings)
    }
    const name = path.slice(8)
    const page = path === '/' ? '/index.html' : path === '/games' ? '/games.html' : path
    const file = path.startsWith('/vendor/') ? (vendorFile(name) ?? licenses.get(name)) : viewerFile(page)
    if (!file) return notFound(response)
    const data = await readFile(file)
    response.writeHead(200, {
      'content-type': types[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-cache'
    })
    response.end(data)
  } catch {
    if (response.headersSent || response.destroyed) return response.destroy()
    notFound(response)
  }
}).listen(Number(values.port), values.host, () => {
  console.log(`${graph.nodes.length.toLocaleString('en-US')} positions from ${resolve(values.output)}`)
  console.log(`Open http://${values.host}:${values.port}`)
})

async function chessComGames(request, response, url) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET')
    return json(response, 405, { error: 'Use GET.' })
  }
  const months = await savedMonths()
  if (!months.length) return json(response, 404, { error: 'The Chess.com archive is empty.' })
  const headers = { 'content-type': 'application/x-chess-pgn; charset=utf-8', 'cache-control': 'no-store' }
  if (url.searchParams.has('download')) headers['content-disposition'] = `attachment; filename="${chessComPlayer}.pgn"`
  response.writeHead(200, headers)
  await pipeline(Readable.from(archivedPgns(months)), response)
}

async function* archivedPgns(months) {
  const seen = new Set()
  for (const month of months) {
    const { games } = await readMonth(month)
    for (const game of games) {
      if (!game.pgn?.trim() || (game.url && seen.has(game.url))) continue
      if (game.url) seen.add(game.url)
      yield game.pgn.trimEnd() + '\n\n'
    }
  }
}

async function analyze(request, response) {
  const controller = new AbortController()
  response.once('close', () => controller.abort())
  try {
    if (request.method === 'GET') return json(response, 200, { workers })
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'GET, POST')
      throw new AnalysisError(405, 'Use GET or POST.')
    }
    if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
      throw new AnalysisError(415, 'Send an application/json body.')
    }
    const { fen, depth } = await readAnalysisBody(request)
    const result = await engine.analyze(fen, depth, controller.signal)
    if (!controller.signal.aborted) json(response, 200, result)
  } catch (error) {
    if (controller.signal.aborted) return
    if (!(error instanceof AnalysisError)) console.error(error)
    if (error.status === 429) response.setHeader('Retry-After', '1')
    json(response, error.status ?? 500, { error: error.status ? error.message : 'Server analysis failed.' })
  }
}

async function readAnalysisBody(request) {
  const chunks = []
  let bytes = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > 512) {
      request.resume()
      throw new AnalysisError(413, 'The analysis request is too large.')
    }
    chunks.push(chunk)
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString())
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch {}
  throw new AnalysisError(400, 'Send a JSON object with fen and depth.')
}

function json(response, status, data) {
  response.writeHead(status, { 'content-type': types['.json'], 'cache-control': 'no-store' })
  response.end(JSON.stringify(data))
}

function viewerFile(path) {
  const file = resolve(viewer, `.${path}`)
  return file.startsWith(viewer + sep) ? file : null
}

function notFound(response) {
  response.writeHead(404, { 'content-type': 'text/plain' })
  response.end('Not found')
}
