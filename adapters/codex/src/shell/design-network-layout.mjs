// Layout in SVG units. All columns share the same gutters, including across
// bands. Header pills stay over the first/last card, never in a gutter.
const CARD = 220, GUTTER = 48, PITCH = CARD + GUTTER, LEFT = 58
const TITLE_WIDTH = CARD - 64

// No DOM measurement: keep a conservative allowance for wide Latin letters,
// CJK and symbols. SVG can constrain the final line to this same budget.
function advance(char, size) {
  if (/^[ilI.,:;'!| ]$/.test(char)) return size * .38
  if (/^[MWmw@%]$/.test(char)) return size
  if (/^[A-Z]$/.test(char)) return size * .78
  return char.codePointAt(0) > 255 ? size : size * .64
}

export function fitLines(value, width, size, limit = 1) {
  const lines = []
  let text = '', length = 0
  for (const char of String(value ?? '').replace(/\s+/g, ' ').trim()) {
    const step = advance(char, size)
    if (length + step > width) {
      if (lines.length + 1 === limit) {
        const chars = [...text]
        while (chars.length && length + size > width) length -= advance(chars.pop(), size)
        text = chars.join('') + '…'
        length += size
        break
      }
      lines.push({ text, length })
      text = ''
      length = 0
    }
    text += char
    length += step
  }
  lines.push({ text, length })
  return lines
}

// Reserve entire horizontal runs, not just their midpoint. A short edge
// between neighbours must have room for its badge and both arrow stubs too.
function reserve(tracks, x1, x2, label) {
  const x = (x1 + x2) / 2
  const line = label && fitLines(label, 110, 10)[0]
  const width = line ? Math.ceil(line.length) + 16 : 0
  const left = Math.min(x1, x2, x - width / 2), right = Math.max(x1, x2, x + width / 2)
  // A fan can share an unlabelled trunk when it uses the same two ports.
  // Never reuse a labelled span: it must remain individually readable.
  if (!line) {
    const shared = tracks.find(t => t.spans.some(s => !s.labelled && s.left === left && s.right === right))
    if (shared) return { track: shared, badge: null }
  }
  let track = tracks.find(t => t.spans.every(span => right + 10 <= span.left || left >= span.right + 10))
  if (!track) {
    track = { spans: [], height: 8 }
    tracks.push(track)
  }
  track.spans.push({ left, right, labelled: !!line })
  if (line) track.height = 24
  return { track, badge: line ? { ...line, x, width } : null }
}

function placeTracks(tracks, y, minimum) {
  if (!tracks.length) return y + minimum
  y += 12
  for (const track of tracks) {
    track.y = y + track.height / 2
    y += track.height
  }
  return y + 12
}

// Short trips use one row gap. Longer ones use two gaps and a vertical
// gutter. Bound port/rail offsets strictly inside the space reserved for them.
function planRoutes(edges, cells) {
  const rails = new Map()
  const plans = []
  for (const edge of edges) {
    const a = cells.get(edge.from), b = cells.get(edge.to)
    if (!a || !b || a === b) continue
    const same = a.row === b.row, down = a.row.index < b.row.index
    const below = same ? a.row.below.length < a.row.above.length : down
    const atBottom = same ? below : !down
    const start = below ? a.row.below : a.row.above
    const end = atBottom ? b.row.below : b.row.above
    const ax = a.node.x + CARD / 2 + portOffset(a, below)
    const bx = b.node.x + CARD / 2 + portOffset(b, atBottom)
    const plan = { edge, a, b, ax, bx, below, atBottom }
    if (start === end) {
      plan.exit = reserve(start, ax, bx, edge.label)
    } else {
      const left = Math.min(a.column, b.column), right = Math.max(a.column, b.column)
      // For aligned endpoints use either side; otherwise stay between them.
      const first = left === right ? left : left + 1
      let rail = first
      for (let i = first + 1; i <= (left === right ? right + 1 : right); i++) {
        if ((rails.get(i) || 0) < (rails.get(rail) || 0)) rail = i
      }
      const used = rails.get(rail) || 0
      rails.set(rail, used + 1)
      plan.via = LEFT + rail * PITCH - GUTTER / 2 + [0, 5, -5, 10, -10][used % 5]
      // Put the label at the less crowded end of a fan-in/fan-out.
      const atStart = start.length <= end.length
      plan.exit = reserve(start, ax, plan.via, atStart && edge.label)
      plan.entry = reserve(end, plan.via, bx, !atStart && edge.label)
    }
    plans.push(plan)
  }
  return plans
}

function portOffset(cell, bottom) {
  const used = bottom ? cell.bottom++ : cell.top++
  return [0, 8, -8, 16, -16, 24, -24][used % 7]
}

function route({ edge, a, b, ax, bx, below, atBottom, exit, entry, via }, index) {
  const points = [
    { x: ax, y: a.node.y + (below ? a.node.h : 0) },
    { x: ax, y: exit.track.y },
  ]
  if (entry) points.push({ x: via, y: exit.track.y }, { x: via, y: entry.track.y })
  points.push({ x: bx, y: (entry || exit).track.y }, { x: bx, y: b.node.y + (atBottom ? b.node.h : 0) })
  const run = exit.badge ? exit : entry
  const badge = run?.badge ? { ...run.badge, y: run.track.y } : null
  return { ...edge, index, points, badge }
}

export function hierarchyLayout(graph, { perRow = 3 } = {}) {
  const groups = new Map((graph.layers || []).map(layer => [layer.id, { layer, nodes: [] }]))
  if (!groups.size) groups.set('default', { layer: { id: 'default', label: '未归层' }, nodes: [] })
  const first = groups.values().next().value, ids = new Set()
  for (const node of graph.nodes) {
    if (ids.has(node.id)) continue
    ids.add(node.id)
    const group = groups.get(node.layer) || first
    group.nodes.push(node)
  }
  const widest = Math.max(1, ...Array.from(groups.values(), g => g.nodes.length))
  const columns = Math.min(widest, 6, Math.max(1, Math.floor(perRow) || 3))
  const width = 2 * LEFT + columns * PITCH - GUTTER
  const cells = new Map(), bands = [], nodes = []
  let rowIndex = 0
  for (const group of groups.values()) {
    const rows = []
    for (let i = 0; i < group.nodes.length; i++) {
      const column = i % columns
      if (!column) rows.push({ index: rowIndex++, above: rows.at(-1)?.below || [], below: [], cards: [], h: 56 })
      const row = rows.at(-1), source = group.nodes[i]
      const title = fitLines(source.label, TITLE_WIDTH, 12, 2)
      const node = { ...source, layer: group.layer.id, x: LEFT + column * PITCH, w: CARD, title }
      row.h = Math.max(row.h, title.length === 2 ? 72 : 56)
      row.cards.push(node)
      nodes.push(node)
      cells.set(node.id, { node, row, column, top: 0, bottom: 0 })
    }
    group.rows = rows
  }

  const plans = planRoutes(graph.edges, cells)
  let y = 22
  for (const { layer, rows, nodes: list } of groups.values()) {
    const top = y
    y += 38
    for (const row of rows) {
      y = placeTracks(row.above, y, row === rows[0] ? 10 : 24)
      for (const node of row.cards) Object.assign(node, { y, h: row.h })
      y += row.h
    }
    y = placeTracks(rows.at(-1)?.below || [], y, 16)
    const count = fitLines(`${list.length} 个`, 80, 10.5)[0]
    const countWidth = Math.ceil(count.length) + 16
    const heading = fitLines(layer.label, CARD - 22 - (columns === 1 ? countWidth + 10 : 0), 11.5)[0]
    const labelWidth = Math.ceil(heading.length) + 22
    bands.push({ ...layer, y: top, height: y - top, count: list.length,
      heading: { ...heading, x: LEFT, width: labelWidth },
      tally: { ...count, x: width - LEFT - countWidth, width: countWidth } })
    y += 18
  }
  return { kind: 'hierarchy', width, height: y + 4, nodeWidth: CARD, layers: bands, bands, nodes, edges: plans.map(route) }
}
