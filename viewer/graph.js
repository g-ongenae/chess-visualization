import { forceSimulation, forceLink, forceManyBody, forceCollide, forceRadial } from 'd3-force'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const families = { A: '--eco-a', B: '--eco-b', C: '--eco-c', D: '--eco-d', E: '--eco-e', '': '--eco-none' }

// nodes: positions, with games, depth, label, parent (the node it hangs from in the tree), out and in (edges).
// edges: moves, with source, target and games.
// colors maps a group name to a CSS color variable. nodeGroup and edgeGroup put a node or an edge in a group.
// An edge without a group is drawn in the plain edge color. minRadius gives some groups a bigger smallest size on screen, in pixels.
// radius gives the size of a node from its games and the games of the start position.
// visible, when given, hides the nodes it returns false for, and their edges. Only the drawing changes: the layout keeps them,
// and the start, the selected position, the line to it and a highlighted node are always drawn.
export function createGraph(canvas, { nodes, edges }, options) {
  const {
    onPick,
    onHover,
    still = false,
    colors = families,
    nodeGroup = node => node.family,
    edgeGroup = () => null,
    edgeWidth = () => 1,
    minRadius = {},
    radius = (node, top) => 1.6 + 22 * Math.sqrt(node.games / top),
    visible = null
  } = options
  const groups = Object.keys(colors)
  const instant = still || reduced.matches
  const listen = new AbortController()
  const on = (target, type, handler, settings = {}) =>
    target.addEventListener(type, handler, { ...settings, signal: listen.signal })
  let destroyed = false
  const context = canvas.getContext('2d')
  const view = { x: 0, y: 0, k: 1 }
  const size = { width: 0, height: 0, ratio: 1 }
  const focus = { node: null, path: new Set(), pathEdges: new Set() }
  let theme = readTheme()
  let hovered = null
  let flight = null
  let press = null
  let pending = false
  let touched = false
  // shown is null when every node is drawn. drawn is what the last frame drew, for hit testing.
  let shown = null
  let shownNodes = nodes
  let shownEdges = edges
  let drawn = nodes
  setVisible(visible)

  const top = nodes[0].games
  for (const node of nodes) node.r = radius(node, top)
  for (const edge of edges) edge.tree = edge.target.parent === edge.source
  const rings = layout(nodes)
  nodes[0].fx = 0
  nodes[0].fy = 0
  const tree = nodes.filter(node => node.parent).map(node => ({ source: node.parent, target: node }))

  const simulation = forceSimulation(nodes)
    .alpha(1)
    .alphaDecay(0.02)
    .velocityDecay(0.4)
    .force(
      'link',
      forceLink(tree)
        .distance(link => 6 + (link.source.r + link.target.r) * 0.8)
        .strength(0.8)
    )
    .force(
      'charge',
      forceManyBody()
        .strength(node => -14 - node.r * 3)
        .distanceMax(500)
    )
    .force(
      'collide',
      forceCollide(node => node.r + 1.5)
    )
    .force('radial', forceRadial(node => rings[node.depth] * 0.5).strength(0.02))
    .on('tick', () => {
      if (!touched && size.width) fit(false)
      invalidate()
    })
  let settled = []
  simulation.on('end.settle', () => {
    const list = settled
    settled = null
    for (const callback of list ?? []) callback()
  })
  resize()
  if (instant) {
    simulation.stop().tick(400)
    settled = null
    fit(false)
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)

  function resize() {
    const rect = canvas.getBoundingClientRect()
    if (rect.width === size.width && rect.height === size.height) return
    const first = !size.width
    size.width = rect.width
    size.height = rect.height
    size.ratio = devicePixelRatio || 1
    canvas.width = Math.round(rect.width * size.ratio)
    canvas.height = Math.round(rect.height * size.ratio)
    if (first) fit(false)
    invalidate()
  }

  on(document, 'themechange', () => {
    theme = readTheme()
    invalidate()
  })

  on(canvas, 'pointerdown', event => {
    touched = true
    canvas.setPointerCapture(event.pointerId)
    press = { x: event.clientX, y: event.clientY, node: hit(event), view: { ...view }, moved: false }
  })

  on(canvas, 'pointermove', event => {
    if (!press) return hover(hit(event), event)
    const dx = event.clientX - press.x
    const dy = event.clientY - press.y
    if (!press.moved && Math.hypot(dx, dy) < 4) return
    press.moved = true
    flight = null
    canvas.classList.add('grabbing')
    hover(null)
    if (press.node && press.node !== nodes[0]) {
      const [x, y] = toWorld(event)
      press.node.fx = x
      press.node.fy = y
      simulation.alphaTarget(0.15).restart()
    } else {
      view.x = press.view.x - dx / view.k
      view.y = press.view.y - dy / view.k
      invalidate()
    }
  })

  on(canvas, 'pointerup', event => {
    if (press && !press.moved && press.node) onPick(press.node)
    if (press?.moved && press.node && press.node !== nodes[0]) {
      press.node.fx = null
      press.node.fy = null
      simulation.alphaTarget(0)
    }
    press = null
    canvas.classList.remove('grabbing')
    hover(hit(event), event)
  })

  on(canvas, 'pointerleave', () => {
    if (!press) hover(null)
  })

  on(
    canvas,
    'wheel',
    event => {
      event.preventDefault()
      touched = true
      const [x, y] = toWorld(event)
      const k = Math.min(8, Math.max(0.02, view.k * Math.exp(-event.deltaY * 0.0015)))
      const rect = canvas.getBoundingClientRect()
      view.x = x - (event.clientX - rect.left - size.width / 2) / k
      view.y = y - (event.clientY - rect.top - size.height / 2) / k
      view.k = k
      flight = null
      invalidate()
    },
    { passive: false }
  )

  function readTheme() {
    const style = getComputedStyle(document.documentElement)
    const value = name => style.getPropertyValue(name).trim()
    return {
      canvas: value('--canvas'),
      edge: value('--edge'),
      fg: value('--fg'),
      muted: value('--fg-muted'),
      accent: value('--accent'),
      sans: value('--sans'),
      colors: Object.fromEntries(groups.map(group => [group, value(colors[group])]))
    }
  }

  function toWorld(event) {
    const rect = canvas.getBoundingClientRect()
    return [
      view.x + (event.clientX - rect.left - size.width / 2) / view.k,
      view.y + (event.clientY - rect.top - size.height / 2) / view.k
    ]
  }

  function toScreen(node) {
    return [(node.x - view.x) * view.k + size.width / 2, (node.y - view.y) * view.k + size.height / 2]
  }

  function hit(event) {
    const [x, y] = toWorld(event)
    const slack = 5 / view.k
    let best = null
    let distance = Infinity
    for (const node of drawn) {
      const d = Math.hypot(node.x - x, node.y - y)
      if (d < Math.max(node.r, 2 / view.k) + slack && d - node.r < distance) {
        best = node
        distance = d - node.r
      }
    }
    return best
  }

  function hover(node, event) {
    if (node !== hovered) {
      hovered = node
      canvas.classList.toggle('pointing', !!node)
      invalidate()
    }
    onHover(node, event)
  }

  function invalidate() {
    if (pending || destroyed) return
    pending = true
    requestAnimationFrame(draw)
  }

  function setVisible(test) {
    if (test) {
      shownNodes = nodes.filter((node, i) => i === 0 || test(node))
      shown = new Set(shownNodes)
      shownEdges = edges.filter(edge => shown.has(edge.source) && shown.has(edge.target))
    } else {
      shown = null
      shownNodes = nodes
      shownEdges = edges
    }
    drawn = shownNodes
    if (hovered && shown && !shown.has(hovered)) hover(null)
    invalidate()
  }

  function fit(animate = true) {
    move(bounds(), animate)
  }

  function bounds() {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const node of shownNodes) {
      minX = Math.min(minX, node.x - node.r)
      minY = Math.min(minY, node.y - node.r)
      maxX = Math.max(maxX, node.x + node.r)
      maxY = Math.max(maxY, node.y + node.r)
    }
    const k = Math.min(size.width / (maxX - minX), size.height / (maxY - minY)) * 0.92
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, k }
  }

  function move(target, animate = true) {
    if (!animate || instant) {
      Object.assign(view, target)
      flight = null
      invalidate()
      return
    }
    flight = { from: { ...view }, to: target, start: performance.now() }
    invalidate()
  }

  function reveal(node) {
    if (!node || !size.width || (!touched && simulation.alpha() > simulation.alphaMin())) return
    const [x, y] = toScreen(node)
    const margin = 0.18
    const inside =
      x > size.width * margin &&
      x < size.width * (1 - margin) &&
      y > size.height * margin &&
      y < size.height * (1 - margin)
    if (inside) return
    touched = true
    move({ x: node.x, y: node.y, k: view.k })
  }

  function draw(now) {
    pending = false
    if (destroyed) return
    if (flight) {
      const t = Math.min(1, (now - flight.start) / 520)
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
      view.x = flight.from.x + (flight.to.x - flight.from.x) * e
      view.y = flight.from.y + (flight.to.y - flight.from.y) * e
      view.k = flight.from.k * (flight.to.k / flight.from.k) ** e
      if (t < 1) invalidate()
      else flight = null
    }

    const { width, height, ratio } = size
    const { k } = view
    // Hidden nodes that are drawn anyway: the selected one, the line to it and the highlighted one.
    const extra = shown
      ? [...new Set([focus.node, hovered, ...focus.path])].filter(node => node && !shown.has(node))
      : []
    const isShown = node => !shown || shown.has(node) || extra.includes(node)
    const showsEdge = edge => isShown(edge.source) && isShown(edge.target)
    let drawnEdges = shownEdges
    drawn = shownNodes
    if (extra.length) {
      drawn = [...shownNodes, ...extra]
      const more = new Set(extra.flatMap(node => [...node.in, ...node.out]).filter(showsEdge))
      drawnEdges = [...shownEdges, ...more]
    }
    const near = hovered
      ? new Set(
          [hovered, ...hovered.out.map(edge => edge.target), ...hovered.in.map(edge => edge.source)].filter(isShown)
        )
      : null
    const only = list => (shown ? [...list].filter(showsEdge) : list)
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.fillStyle = theme.canvas
    context.fillRect(0, 0, width, height)
    context.setTransform(
      ratio * k,
      0,
      0,
      ratio * k,
      ratio * (width / 2 - view.x * k),
      ratio * (height / 2 - view.y * k)
    )

    drawEdges(near, drawnEdges)

    const selected = focus.node
    if (selected) {
      strokeEach(only(selected.in), theme.muted, 1.25)
      strokeEach(only(selected.out), theme.accent, 1.5)
    }
    strokeEach(focus.pathEdges, theme.fg, 2, false)
    if (hovered) strokeEach(only([...hovered.out, ...hovered.in]), theme.fg, 1.25)

    const byGroup = new Map(groups.map(group => [group, []]))
    for (const node of drawn) (byGroup.get(nodeGroup(node)) ?? byGroup.get(groups[0])).push(node)
    for (const [group, list] of byGroup) {
      const min = minRadius[group] ?? 1.2
      context.fillStyle = theme.colors[group]
      if (near) {
        context.globalAlpha = 0.32
        circles(
          list.filter(node => !near.has(node)),
          min
        )
        context.globalAlpha = 1
        circles(
          list.filter(node => near.has(node)),
          min
        )
      } else {
        circles(list, min)
      }
    }

    context.lineWidth = 2 / k
    if (selected) {
      context.strokeStyle = theme.accent
      context.beginPath()
      context.arc(selected.x, selected.y, Math.max(selected.r, 2 / k) + 3.5 / k, 0, Math.PI * 2)
      context.stroke()
    }
    if (hovered && hovered !== selected) {
      context.strokeStyle = theme.fg
      context.lineWidth = 1.5 / k
      context.beginPath()
      context.arc(hovered.x, hovered.y, Math.max(hovered.r, 2 / k) + 3 / k, 0, Math.PI * 2)
      context.stroke()
    }

    labels(near, isShown)
  }

  function drawEdges(near, list) {
    const plain = new Map()
    const colored = new Map()
    for (const edge of list) {
      const group = edgeGroup(edge)
      const width = edgeWidth(edge)
      const alpha = group == null ? (edge.tree ? (near ? 0.3 : 1) : near ? 0.1 : 0.35) : near ? 0.3 : 0.9
      const color = group == null ? theme.edge : theme.colors[group]
      const buckets = group == null ? plain : colored
      const key = `${color} ${alpha} ${width}`
      if (!buckets.has(key)) buckets.set(key, { color, alpha, width, list: [] })
      buckets.get(key).list.push(edge)
    }
    for (const { color, alpha, width, list } of [...plain.values(), ...colored.values()]) {
      context.globalAlpha = alpha
      stroke(list, color, width)
    }
    context.globalAlpha = 1
  }

  // Draws each edge a little wider than usual: in its group color, or in color when it has no group or keepGroup is false.
  function strokeEach(list, color, extra, keepGroup = true) {
    for (const edge of list) {
      const group = keepGroup ? edgeGroup(edge) : null
      stroke([edge], group == null ? color : theme.colors[group], Math.max(edgeWidth(edge) + extra - 1, extra))
    }
  }

  function stroke(list, color, width) {
    context.strokeStyle = color
    context.lineWidth = width / view.k
    context.beginPath()
    for (const edge of list) {
      context.moveTo(edge.source.x, edge.source.y)
      context.lineTo(edge.target.x, edge.target.y)
    }
    context.stroke()
  }

  function circles(list, pixels) {
    const min = pixels / view.k
    context.beginPath()
    for (const node of list) {
      const r = Math.max(node.r, min)
      context.moveTo(node.x + r, node.y)
      context.arc(node.x, node.y, r, 0, Math.PI * 2)
    }
    context.fill()
  }

  function labels(near, isShown) {
    const { width, height, ratio } = size
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.font = `12px ${theme.sans}`
    context.textAlign = 'center'
    context.textBaseline = 'top'
    context.lineJoin = 'round'
    const important = new Set([focus.node, hovered, ...focus.path].filter(Boolean))
    if (focus.node) for (const edge of focus.node.out) if (isShown(edge.target)) important.add(edge.target)
    if (near) for (const node of near) important.add(node)
    const list = [...important]
    for (const node of drawn) {
      if (list.length > 400) break
      if (node.r * view.k >= 7 && !important.has(node)) list.push(node)
    }
    const taken = []
    for (const node of list) {
      const [x, y] = toScreen(node)
      if (x < -40 || y < -20 || x > width + 40 || y > height + 20) continue
      const top = y + Math.max(node.r, 1.2 / view.k) * view.k + 4
      const text = node.label
      const w = context.measureText(text).width + 6
      const box = [x - w / 2, top, x + w / 2, top + 15]
      if (taken.some(other => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1]))
        continue
      taken.push(box)
      const strong = important.has(node)
      context.globalAlpha = near && !near.has(node) ? 0.3 : 1
      context.lineWidth = 3
      context.strokeStyle = theme.canvas
      context.strokeText(text, x, top)
      context.fillStyle = node === focus.node ? theme.accent : strong ? theme.fg : theme.muted
      context.font = `${strong ? 600 : 400} 12px ${theme.sans}`
      context.fillText(text, x, top)
    }
    context.globalAlpha = 1
  }

  return {
    fit,
    frame(node, zoom, animate = false) {
      touched = true
      move({ x: node.x, y: node.y, k: bounds().k * zoom }, animate)
    },
    render() {
      draw(performance.now())
    },
    refresh: invalidate,
    setVisible,
    destroy() {
      destroyed = true
      listen.abort()
      observer.disconnect()
      simulation.stop()
    },
    settled(callback) {
      if (settled) settled.push(callback)
      else callback()
    },
    focus(node, path) {
      focus.node = node
      focus.path = new Set(path)
      focus.pathEdges = new Set()
      for (let i = 1; i < path.length; i++) {
        const edge = path[i - 1].out.find(item => item.target === path[i])
        if (edge) focus.pathEdges.add(edge)
      }
      reveal(node ?? path.at(-1))
      invalidate()
    },
    highlight(node) {
      hover(node)
    }
  }
}

function layout(nodes) {
  const children = new Map(nodes.map(node => [node, []]))
  for (const node of nodes) if (node.parent) children.get(node.parent).push(node)
  for (const node of [...nodes].sort((a, b) => b.depth - a.depth)) {
    node.size = 1 + children.get(node).reduce((sum, child) => sum + child.size, 0)
  }
  const rings = [0]
  const deepest = Math.max(...nodes.map(node => node.depth))
  for (let depth = 1; depth <= deepest; depth++) rings[depth] = rings[depth - 1] + Math.max(36, 120 - depth * 7)

  const place = (node, from, to) => {
    const angle = (from + to) / 2
    node.x = Math.cos(angle) * rings[node.depth]
    node.y = Math.sin(angle) * rings[node.depth]
    const list = children.get(node).sort((a, b) => b.size - a.size)
    const ordered = []
    list.forEach((child, i) => (i % 2 ? ordered.push(child) : ordered.unshift(child)))
    const total = list.reduce((sum, child) => sum + child.size, 0)
    let at = from
    for (const child of ordered) {
      const span = ((to - from) * child.size) / total
      place(child, at, at + span)
      at += span
    }
  }
  place(nodes[0], -1.5 * Math.PI, 0.5 * Math.PI)
  return rings
}
