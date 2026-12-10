import test from 'node:test'
import assert from 'node:assert/strict'
import {logicGraph} from '../src/shell/design-logic-graph.mjs'

const label = (graph, id) => graph.nodes.find(node => node.id === id)?.label

test('a single-layer brief is grouped by component kind and keeps every component', () => {
  const {graph, groupedByKind} = logicGraph({
    layers: [{id: 'layer-1', name: '逻辑结构'}],
    components: [
      {name: 'SpellRuntime', kind: 'class', layer: '逻辑结构', role: '结算术式'},
      {name: 'IManaService', kind: 'interface', layer: '逻辑结构'},
      {name: 'CardKind', kind: 'enum', layer: '逻辑结构'},
      {name: 'SpellRuntime', kind: 'class'},
    ],
    interfaces: ['IManaService', 'IWeaponService'],
  })
  assert.equal(groupedByKind, true)
  assert.deepEqual(graph.layers.map(layer => layer.label), ['类', '接口', '枚举'])
  assert.deepEqual(graph.nodes.map(node => node.label), ['SpellRuntime', 'IManaService', 'CardKind', 'IWeaponService'])
  assert.equal(graph.nodes[0].description, '结算术式')
})

test('several layers stay as bands and unknown layers go to 未归层', () => {
  const {graph, groupedByKind} = logicGraph({
    layers: [{name: '表现层'}, {name: '规则层'}],
    components: [{name: 'Panel', layer: '表现层', kind: 'ui'}, {name: 'Rules', layer: '规则层'}, {name: 'Loose', layer: '其他'}],
  })
  assert.equal(groupedByKind, false)
  assert.deepEqual(graph.layers.map(layer => layer.label), ['表现层', '规则层', '未归层'])
})

test('flows resolve Type.Member endpoints, mention code names and keep prose as unresolved', () => {
  const {graph, unresolved, mentioned} = logicGraph({
    layers: [{name: '逻辑结构'}],
    components: [{name: 'Spell', kind: 'class', dependencies: ['SpellRuntime']}, {name: 'SpellRuntime', kind: 'class'}],
    flows: [
      {from: 'Spell', to: 'SpellRuntime.Resolve'},
      {from: 'Forge', to: 'ForgeRuntime.Construct'},
      {from: '校验', to: '扣费'},
      {from: 'Current', to: 'current.Value'},
    ],
  })
  const edges = graph.edges.map(edge => [label(graph, edge.from), label(graph, edge.to), edge.label])
  assert.deepEqual(edges, [
    ['Spell', 'SpellRuntime', '依赖'],
    ['Spell', 'SpellRuntime', 'Resolve'],
    ['Forge', 'ForgeRuntime', 'Construct'],
  ])
  assert.equal(mentioned, 2)
  assert.equal(graph.layers.at(-1).label, '文中提及（不在组件表中）')
  assert.deepEqual(unresolved.map(flow => flow.from), ['校验', 'Current'])
})
