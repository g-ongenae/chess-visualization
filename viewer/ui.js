export const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export const $ = id => document.getElementById(id)
export const number = n => n.toLocaleString('en-US')
export const percent = (n, total) => `${total ? Math.round((n / total) * 100) : 0}%`
export const keyOf = fen => fen.split(' ', 4).join(' ')
export const escape = text =>
  String(text).replace(/[&<>"]/g, c => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[c]};`)
export const link = (url, text) => `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(text)}</a>`

export function label(depth, san) {
  return depth % 2 ? `${(depth + 1) / 2}. ${san}` : `${depth / 2}… ${san}`
}

export function lineText(moves) {
  return moves.map((san, i) => (i % 2 ? san : `${i / 2 + 1}. ${san}`)).join(' ')
}

// The moves as buttons. classes holds an extra class name for each move, if any.
export function moveRows(moves, current, classes = []) {
  const items = []
  moves.forEach((san, i) => {
    if (i % 2 === 0) items.push(`<li class="num">${i / 2 + 1}.</li>`)
    const names = [i === current ? 'current' : '', classes[i] ?? ''].filter(Boolean).join(' ')
    items.push(`<li><button type="button" data-ply="${i + 1}" class="${names}">${escape(san)}</button></li>`)
  })
  return items.join('')
}

const themes = ['system', 'light', 'dark']
const themeIcons = {
  system: '<rect x="2" y="2.5" width="12" height="8.5" rx="1.5"/><path d="M5.5 13.5h5M8 11v2.5"/>',
  light:
    '<circle cx="8" cy="8" r="2.75"/><path d="M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M3.4 12.6l1.06-1.06M11.54 4.46l1.06-1.06"/>',
  dark: '<path d="M13.5 9.6A5.75 5.75 0 0 1 6.4 2.5a5.75 5.75 0 1 0 7.1 7.1Z"/>'
}

export function setupTheme(button, params) {
  const systemDark = matchMedia('(prefers-color-scheme: dark)')
  let setting = read()

  const apply = () => {
    const dark = setting === 'dark' || (setting === 'system' && systemDark.matches)
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    const name = setting[0].toUpperCase() + setting.slice(1)
    button.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${themeIcons[setting]}</svg>`
    button.title = `Theme: ${name}`
    button.setAttribute('aria-label', `Theme: ${name}`)
    document.dispatchEvent(new Event('themechange'))
  }

  function read() {
    const query = params.get('theme')
    if (query === 'light' || query === 'dark') return query
    try {
      const stored = localStorage.getItem('theme')
      return themes.includes(stored) ? stored : 'system'
    } catch {
      return 'system'
    }
  }

  button.addEventListener('click', () => {
    setting = themes[(themes.indexOf(setting) + 1) % themes.length]
    try {
      if (setting === 'system') localStorage.removeItem('theme')
      else localStorage.setItem('theme', setting)
    } catch {}
    apply()
  })
  systemDark.addEventListener('change', () => {
    if (setting === 'system') apply()
  })
  apply()
}

export function setupDialog(dialog, open, close) {
  open?.addEventListener('click', () => dialog.showModal())
  close?.addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close()
  })
}

export function placeTooltip(tip, event) {
  tip.hidden = false
  const x = Math.min(event.clientX + 14, innerWidth - tip.offsetWidth - 8)
  const y =
    event.clientY + 16 + tip.offsetHeight > innerHeight ? event.clientY - tip.offsetHeight - 12 : event.clientY + 16
  tip.style.left = `${x}px`
  tip.style.top = `${y}px`
}

export function setupSearch(
  input,
  results,
  { candidates, choose: onChoose, empty = 'No opening with that name in the graph' }
) {
  let matches = []
  let active = 0

  const show = () => {
    results.innerHTML = matches.length
      ? matches
          .map(
            (node, i) => `<li data-index="${i}" class="${i === active ? 'active' : ''}">
          <span class="name">${escape(node.opening)}</span><span class="pill">${escape(node.eco)}</span>
          <span class="meta">${escape(lineText(node.line))} · ${number(node.games)} ${node.games === 1 ? 'game' : 'games'}</span>
        </li>`
          )
          .join('')
      : `<li class="none">${escape(empty)}</li>`
    results.hidden = false
  }

  const choose = node => {
    input.value = ''
    results.hidden = true
    input.blur()
    onChoose(node)
  }

  input.addEventListener('input', () => {
    const query = input.value.trim().toLowerCase()
    if (!query) {
      results.hidden = true
      return
    }
    matches = candidates()
      .filter(node => node.opening.toLowerCase().includes(query) || node.eco.toLowerCase() === query)
      .slice(0, 10)
    active = 0
    show()
  })

  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      input.value = ''
      results.hidden = true
      input.blur()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!matches.length) return
      active = (active + (event.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length
      show()
    } else if (event.key === 'Enter' && matches[active]) {
      choose(matches[active])
    }
  })

  results.addEventListener('pointerdown', event => {
    const row = event.target.closest('li[data-index]')
    if (row) choose(matches[row.dataset.index])
  })

  input.addEventListener('blur', () =>
    setTimeout(() => {
      results.hidden = true
    }, 100)
  )
}

export function onKeys(handlers) {
  addEventListener('keydown', event => {
    if (event.target.closest('input, textarea, select, dialog') || event.ctrlKey || event.metaKey || event.altKey)
      return
    const handler = handlers[event.key]
    if (!handler) return
    handler()
    event.preventDefault()
  })
}
