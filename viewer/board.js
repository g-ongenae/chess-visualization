const files = 'abcdefgh'

export function createBoard(element, { onMove }) {
  let chess = null
  let last = null
  let flipped = false
  let picked = null
  let drag = null
  let arrows = []

  element.addEventListener('pointerdown', event => {
    if (event.button !== 0) return
    const square = squareAt(event.target)
    if (!square) return
    if (picked && square !== picked && targets().has(square)) return play(picked, square)
    const piece = chess.get(square)
    if (!piece || piece.color !== chess.turn()) {
      picked = null
      return render()
    }
    const again = picked === square
    picked = square
    render()
    const image = element.querySelector(`[data-square="${square}"] img`)
    drag = { square, again, image, ghost: null, x: event.clientX, y: event.clientY }
    addEventListener('pointermove', dragMove)
    addEventListener('pointerup', dragEnd, { once: true })
  })

  function dragMove(event) {
    if (!drag) return
    if (!drag.ghost) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return
      const size = element.getBoundingClientRect().width / 8
      drag.ghost = drag.image.cloneNode()
      drag.ghost.className = 'ghost'
      drag.ghost.style.width = `${size}px`
      drag.ghost.style.height = `${size}px`
      document.body.append(drag.ghost)
      drag.image.classList.add('lifted')
    }
    const size = drag.ghost.offsetWidth
    drag.ghost.style.left = `${event.clientX - size / 2}px`
    drag.ghost.style.top = `${event.clientY - size / 2}px`
  }

  function dragEnd(event) {
    removeEventListener('pointermove', dragMove)
    const current = drag
    drag = null
    if (!current) return
    current.ghost?.remove()
    current.image?.classList.remove('lifted')
    const square = squareAt(document.elementFromPoint(event.clientX, event.clientY))
    if (square && square !== current.square && targets().has(square)) return play(current.square, square)
    if (square === current.square && current.again && !current.ghost) picked = null
    render()
  }

  function squareAt(target) {
    return target?.closest?.('[data-square]')?.dataset.square ?? null
  }

  function targets() {
    if (!picked) return new Map()
    return new Map(chess.moves({ square: picked, verbose: true }).map(move => [move.to, move]))
  }

  function play(from, to) {
    const move = targets().get(to)
    picked = null
    onMove({ from, to, promotion: move?.promotion ? 'q' : undefined })
  }

  function render() {
    const board = chess.board()
    const moves = targets()
    const html = []
    for (let row = 0; row < 8; row++) {
      for (let column = 0; column < 8; column++) {
        const rank = flipped ? row : 7 - row
        const file = flipped ? 7 - column : column
        const square = files[file] + (rank + 1)
        const piece = board[7 - rank][file]
        const classes = ['square', (rank + file) % 2 ? 'light' : 'dark']
        if (last && (last.from === square || last.to === square)) classes.push('last')
        if (picked === square) classes.push('pick')
        if (moves.has(square)) classes.push('target')
        let inner = ''
        if (column === 0) inner += `<span class="coord rank">${rank + 1}</span>`
        if (row === 7) inner += `<span class="coord file">${files[file]}</span>`
        if (piece) inner += `<img src="pieces/${piece.color}${piece.type.toUpperCase()}.svg" alt="" draggable="false">`
        if (moves.has(square))
          inner += `<span class="${piece || moves.get(square).flags.includes('e') ? 'hint-ring' : 'hint-dot'}"></span>`
        html.push(`<div class="${classes.join(' ')}" data-square="${square}">${inner}</div>`)
      }
    }
    if (arrows.length)
      html.push(`<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">${arrows.map(drawArrow).join('')}</svg>`)
    element.innerHTML = html.join('')
  }

  function center(square) {
    const file = files.indexOf(square[0])
    const rank = Number(square[1]) - 1
    return [(flipped ? 7 - file : file) + 0.5, (flipped ? rank : 7 - rank) + 0.5]
  }

  function drawArrow({ from, to, kind = '' }) {
    const [x1, y1] = center(from)
    const [x2, y2] = center(to)
    const length = Math.hypot(x2 - x1, y2 - y1)
    const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length]
    const [nx, ny] = [-uy, ux]
    const shaft = 0.09
    const head = 0.24
    const tip = [x2 - ux * 0.08, y2 - uy * 0.08]
    const base = [tip[0] - ux * 0.42, tip[1] - uy * 0.42]
    const start = [x1 + ux * 0.18, y1 + uy * 0.18]
    const points = [
      [start[0] + nx * shaft, start[1] + ny * shaft],
      [base[0] + nx * shaft, base[1] + ny * shaft],
      [base[0] + nx * head, base[1] + ny * head],
      tip,
      [base[0] - nx * head, base[1] - ny * head],
      [base[0] - nx * shaft, base[1] - ny * shaft],
      [start[0] - nx * shaft, start[1] - ny * shaft]
    ]
    return `<polygon class="${kind}" points="${points.map(point => point.map(n => n.toFixed(3)).join(',')).join(' ')}"/>`
  }

  return {
    // arrows: [{ from, to, kind }], drawn over the board. kind is a class name for the color.
    set(game, move, list = []) {
      chess = game
      last = move
      picked = null
      arrows = list
      render()
    },
    arrows(list) {
      if (JSON.stringify(list) === JSON.stringify(arrows)) return
      arrows = list
      if (chess) render()
    },
    flip() {
      flipped = !flipped
      render()
    },
    orient(color) {
      flipped = color === 'b'
      if (chess) render()
    }
  }
}
