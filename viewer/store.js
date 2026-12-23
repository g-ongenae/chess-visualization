// Keeps the Stockfish evaluations in IndexedDB, in this browser only, so positions are not analyzed twice.
// The imported games are not stored: a reload starts empty. Every function fails quietly: without storage the page still works.

let database = null
const evalStore = 'stockfish-rust-evals'

function open() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('chess-visualization', 4)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(evalStore)) db.createObjectStore(evalStore)
      // Version 1 also kept the imported games.
      if (db.objectStoreNames.contains('sessions')) db.deleteObjectStore('sessions')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return database
}

export async function loadEvals() {
  try {
    const db = await open()
    return await new Promise((resolve, reject) => {
      const map = new Map()
      const request = db.transaction(evalStore, 'readonly').objectStore(evalStore).openCursor()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return resolve(map)
        map.set(cursor.key, cursor.value)
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
    })
  } catch {
    return new Map()
  }
}

export async function saveEvals(entries) {
  try {
    const db = await open()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(evalStore, 'readwrite')
      const store = tx.objectStore(evalStore)
      for (const [key, value] of entries) store.put(value, key)
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } catch {}
}
