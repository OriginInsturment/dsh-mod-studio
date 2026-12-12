import test from 'node:test'
import assert from 'node:assert/strict'
import { fitLines, hierarchyLayout } from '../src/shell/design-network-layout.mjs'

function graphOf(sizes, pairs) {
  const layers = sizes.map((_, i) => ({ id: `layer${i}`, label: '结构名称很长的分层'.repeat(4) + i }))
  const nodes = sizes.flatMap((size, i) => Array.from({ length: size }, () => ({ layer: layers[i].id })))
    .map((node, i) => ({ ...node, id: String(i), label: i % 2 ? `Node${i}` : `VeryLongComponentIdentifier_组件${i}` }))
  const edges = pairs.map(([from, to], i) => ({ from: String(from), to: String(to), label: i % 2 ? '触发' : 'ResolveComponentAndUpdateState' }))
  return { layers, nodes, edges }
}

function overlaps(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

function checkGeometry({ width, height, nodes, bands, edges }) {
  const obstacles = [...nodes]
  for (const band of bands) {
    for (const pill of [band.heading, band.tally]) {
      obstacles.push({ x: pill.x, y: band.y + 12, w: pill.width, h: 22 })
    }
  }
  const boxes = [...obstacles]
  for (const { from, to, points, label, badge } of edges) {
    for (const [id, point] of [[from, points[0]], [to, points.at(-1)]]) {
      const card = nodes.find(n => n.id === id)
      assert.ok(point.x > card.x && point.x < card.x + card.w)
      assert.ok(point.y === card.y || point.y === card.y + card.h)
    }
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i]
      assert.ok(a.x === b.x || a.y === b.y)
      assert.ok(b.x >= 0 && b.x <= width && b.y >= 0 && b.y <= height)
      const segment = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
      assert.ok(!obstacles.some(rect => overlaps(segment, rect)), `blocked route ${from} → ${to}`)
      if (i < points.length - 1) {
        // A quadratic SVG bend stays within 9px of its control point.
        assert.ok(!obstacles.some(rect => overlaps({ x: b.x - 9, y: b.y - 9, w: 18, h: 18 }, rect)))
      }
    }
    if (!label) { assert.equal(badge, null); continue }
    assert.ok(badge.text && badge.length <= badge.width - 16)
    assert.ok(points.some((p, i) => i && p.y === badge.y && points[i - 1].y === badge.y && (p.x + points[i - 1].x) / 2 === badge.x))
    boxes.push({ x: badge.x - badge.width / 2, y: badge.y - 9, w: badge.width, h: 18 })
  }
  for (const [i, box] of boxes.entries()) {
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= width && box.y + box.h <= height)
    for (let j = 0; j < i; j++) assert.ok(!overlaps(box, boxes[j]), `overlapping boxes ${i} and ${j}`)
  }
}

test('near, far, parallel, reverse, wrapped and cross-band edges avoid cards and headers', () => {
  const graph = graphOf([8, 1, 7], [[0, 1], [0, 1], [1, 0], [0, 2], [3, 0], [2, 4], [0, 7], [8, 7], [0, 15], [15, 0], [8, 12]])
  graph.edges[0].variant = 'dashed'
  delete graph.edges[5].label
  const snapshot = structuredClone(graph)
  for (const perRow of [1, 2, 3, 4, 6]) {
    const layout = hierarchyLayout(graph, { perRow })
    assert.equal(layout.edges.length, graph.edges.length)
    assert.equal(layout.edges[0].variant, 'dashed')
    assert.notDeepEqual(layout.edges[0].points, layout.edges[1].points)
    assert.equal(layout.nodes.length, graph.nodes.length)
    checkGeometry(layout)
  }
  assert.deepEqual(graph, snapshot)
})

test('dense fan-out keeps every relationship label and allocates collision-free rows', () => {
  const pairs = Array.from({ length: 120 }, (_, i) => [i % 4, 4 + (i * 7) % 47])
  const graph = graphOf([12, 20, 19], pairs)
  const layout = hierarchyLayout(graph, { perRow: 4 })
  assert.equal(layout.edges.filter(e => e.badge).length, pairs.length)
  checkGeometry(layout)
})

test('wide Latin, Chinese and astral labels use bounded lines and keep the source text', () => {
  const name = '同步WW界面🧭'.repeat(9)
  const lines = fitLines(name, 156, 12, 2)
  assert.equal(lines.length, 2)
  assert.ok(lines.every(line => line.length <= 156 && line.text.isWellFormed()))
  assert.ok(lines[1].text.endsWith('…'))
  const graph = graphOf([2], [])
  graph.nodes[0].label = name
  const layout = hierarchyLayout(graph)
  assert.equal(layout.nodes[0].label, name)
  assert.equal(layout.nodes[0].h, layout.nodes[1].h)
  assert.ok(layout.nodes[0].h > 56)
  checkGeometry(layout)
})

test('missing layer metadata and stale endpoints do not drop valid cards', () => {
  const graph = graphOf([2], [[0, 1], [1, 99], [0, 0]])
  delete graph.layers
  graph.nodes.push({ ...graph.nodes[0] })
  const layout = hierarchyLayout(graph)
  assert.equal(layout.nodes.length, 2)
  assert.equal(layout.edges.length, 1)
  checkGeometry(layout)
})
