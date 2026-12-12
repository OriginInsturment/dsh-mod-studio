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

test('qualified calls and mixed Chinese endpoints resolve without guessing ambiguous short names', () => {
  const flows = [
    {from:'法力面板',to:'Core.Mana.Pay()'}, {from:'Mana',to:'Game.Store.Save'},
    {from:'Mana',to:'Store.Save'}, {from:'Mana',to:'Core.Mana.Reset'},
    {from:'法力面板',to:'存档服务'}, {from:'存档服务',to:'Audit.Write'},
  ]
  const components = ['法力面板','Core.Mana','Core.Store','Game.Store'].map(name=>({name}))
  const {graph,reasons,mentioned}=logicGraph({components,flows})
  assert.deepEqual(graph.edges.map(e=>[label(graph,e.from),label(graph,e.to),e.label]),[
    ['法力面板','Core.Mana','Pay'],['Core.Mana','Game.Store','Save'],['法力面板','存档服务','调用'],['存档服务','Audit','Write'],
  ])
  assert.equal(mentioned,2)
  assert.equal(reasons.get(flows[2]),'名称有歧义')
  assert.equal(reasons.get(flows[3]),'组件内部调用')
})

test('a full mention budget never produces a dangling external card',()=>{
  const flows=Array.from({length:23},(_,i)=>({from:'Router',to:'Handler'+i}))
  flows.push({from:'Unknown',to:'Missing'})
  const {graph,reasons,mentioned}=logicGraph({components:[{name:'Router'}],flows})
  assert.equal(mentioned,23)
  assert.equal(graph.edges.length,23)
  assert.equal(reasons.get(flows.at(-1)),'提及节点已达上限')
})
