// Reads games from the public APIs of Lichess, straight from the browser.

export const speeds = {
  lichess: { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', classical: 'Classical', daily: 'Correspondence' }
}

// An error to show in the import dialog. file is true when importing a PGN file is the way around it.
class ImportError extends Error {
  constructor(message, { file = true } = {}) {
    super(message)
    this.name = 'ImportError'
    this.file = file
  }
}

const lichessPerfs = {
  bullet: ['ultraBullet', 'bullet'],
  blitz: ['blitz'],
  rapid: ['rapid'],
  classical: ['classical'],
  daily: ['correspondence']
}

// Lichess streams the games as PGN, newest first. Without a token it sends about 20 games a second.
// After a 429 Lichess wants a full minute of rest, so there is no retry here.
export async function fetchLichess(username, { max, speeds: chosen, signal, onProgress }) {
  const url = new URL(`https://lichess.org/api/games/user/${encodeURIComponent(username)}`)
  url.searchParams.set('max', max)
  url.searchParams.set('perfType', chosen.flatMap(speed => lichessPerfs[speed]).join(','))
  url.searchParams.set('clocks', 'false')
  url.searchParams.set('evals', 'false')
  url.searchParams.set('opening', 'false')
  const response = await request(url, { headers: { Accept: 'application/x-chess-pgn' }, signal }, 'Lichess')
  if (response.status === 404) throw new ImportError(`Lichess has no player called “${username}”.`, { file: false })
  check(response, 'Lichess')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let count = 0
  let from = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      text += decoder.decode(value, { stream: true })
      for (let at = text.indexOf('[Event ', from); at >= 0; at = text.indexOf('[Event ', at + 1)) {
        count++
        from = at + 1
      }
      onProgress?.(`Fetching games from Lichess… ${count} of ${max}`)
    }
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new ImportError(`The connection to Lichess broke after ${count} games. Try again, or import a PGN file.`)
  }
  return text + decoder.decode()
}

// A failed fetch is a network error, or a block: an answer without CORS headers looks the same to the page.
async function request(url, init, site) {
  try {
    return await fetch(url, init)
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new ImportError(
      `Could not read your games from ${site}. Check your connection and try again, or download your games from ${site} and import the PGN file.`
    )
  }
}

function check(response, site) {
  if (response.status === 429)
    throw new ImportError(
      `${site} is limiting how fast games can be read. Wait a minute and try again, or download your games from ${site} and import the PGN file.`
    )
  if (response.status === 403)
    throw new ImportError(
      `${site} refused the request. Download your games from ${site} and import the PGN file instead.`
    )
  if (!response.ok)
    throw new ImportError(`${site} answered with error ${response.status}. Try again later, or import a PGN file.`)
}
