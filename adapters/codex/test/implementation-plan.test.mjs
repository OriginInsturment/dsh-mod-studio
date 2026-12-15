import test from 'node:test'
import assert from 'node:assert/strict'
import { planGroups, reviewStops } from '../src/implementation-plan.mjs'

test('确认频率不扩大范围，停在完整组之后，空计划不安排确认', () => {
  const g = [['r'], ['s'], ['c']], t = { r: 'base', s: 'base', c: 'content' }
  assert.deepEqual(['item','phase','final'].map(p => reviewStops(g,t,p)), [[1,2,3],[2,3],[3]])
  for (const p of ['item','phase','final']) assert.deepEqual(reviewStops([], {}, p), [])
  assert.throws(() => reviewStops(g, t, 'skip'))
})

test('单个字符串不能拆成多个已选 ID，重复条目 ID 不授权任何一个副本', () => {
  const items = [{ id: 'a', kind: 'cards' }, { id: 'b', kind: 'powers' }]
  assert.throws(() => planGroups({ items, selected: 'ab' }))
  const plan = planGroups({ items: [...items, { id:'a', kind:'mechanism' }], selected: ['a','b'] })
  assert.deepEqual(plan.groups, [['b']])
  assert.deepEqual(plan.blocked.map(row => row.id), ['a'])
})

test('优先完整底层链，独立同层稳定排序，审阅策略不改变分组', () => {
  const items = [
    { id: 'c', kind: 'cards', dependencies: ['潮汐'] },
    { id: 's', kind: 'powers', name: '潮汐', mechanisms: ['z'] },
    { id: 'z', kind: 'mechanism' },
    { id: 'b', kind: 'relics' },
    { id: 'a', kind: 'character' }
  ]
  const selected = items.map(x => x.id)
  const phase = planGroups({ items, selected, policy: 'phase' })
  assert.deepEqual(phase, {
    groups: [['z'],['s'],['a'],['b'],['c']],
    tiers: { z:'base', s:'base', a:'content', b:'content', c:'content' },
    stops: [2,5], missing: [], blocked: [], edges: [['s','c'],['z','s']]
  })
  assert.deepEqual(planGroups({ items: items.toReversed(), selected: selected.toReversed(), policy:'final' }),
    { ...phase, stops: [5] })
})

test('底层依赖终端时保留拓扑顺序，怪物规则方向沿用已确认引用', () => {
  const items = [
    { id: 'm', kind: 'monster' },
    { id: 'r', kind: 'monsterRule', details: { appliesTo: ['all'], mechanismIds: ['a'] } },
    { id: 'a', kind: 'mechanism', dependencies: ['首领牌'] },
    { id: 'z', kind: 'cards', name: '首领牌' },
    { id: 's', kind: 'powers' }
  ]
  const plan = planGroups({ items, selected: ['a','z','s','r','m'], policy:'phase' })
  assert.deepEqual(plan.groups, [['s'],['z'],['a'],['r'],['m']])
  assert.deepEqual(plan.stops, [1,2,4,5])
})

test('同文件关系与循环一起折叠，不把未选的文件使用者纳入计划', () => {
  const items = [
    { id: 'a', kind: 'cards', name: '灯', files: ['Scripts/Shared.cs'] },
    { id: 'b', kind: 'mechanism', name: '芯', dependencies: ['灯','火'] },
    { id: 'c', kind: 'powers', name: '火', dependencies: ['芯'] },
    { id: 'd', kind: 'relics', dependencies: ['火'], files: ['Scripts\\shared.cs'] },
    { id: 'e', kind: 'cards' },
    { id: 'f', kind: 'cards', files: ['Scripts/Shared.cs'] }
  ]
  const plan = planGroups({ items, selected: ['a','b','c','d','e','e'] })
  assert.deepEqual(plan.groups, [['a','b','c','d'],['e']])
  assert.deepEqual(plan.stops, [1,2])
  assert.deepEqual(plan.missing, [])
  assert.deepEqual(plan.edges, [['a','b'],['b','c'],['c','b'],['c','d']])
})

test('列出漏选的直接和间接上游，依赖方受阻，未选下游和独立组不受影响', () => {
  const items = [
    { id: 'a', kind: 'mechanism' },
    { id: 'b', kind: 'powers', name: '潮', mechanisms: ['a'] },
    { id: 'c', kind: 'cards', name: '灯', dependencies: ['潮'] },
    { id: 'd', kind: 'cards', dependencies: ['灯'] },
    { id: 'e', kind: 'relics' },
    { id: 'f', kind: 'cards', dependencies: ['灯'] }
  ]
  const plan = planGroups({ items, selected: ['d','c','e'] })
  assert.deepEqual(plan.groups, [['e']])
  assert.deepEqual(plan.missing, ['a','b'])
  assert.deepEqual(plan.edges, [['a','b'],['b','c'],['c','d']])
  assert.deepEqual(plan.blocked.map(row => row.id), ['c','d'])
  assert.ok(plan.blocked.every(row => row.reason))
  assert.deepEqual(planGroups({ items, selected: [] }), {
    groups: [], tiers: {}, stops: [], missing: [], blocked: [], edges: []
  })
})

test('未决玩法阻塞共文件组和下游，依赖重名或选择失效时不误连', () => {
  const items = [
    { id: 'a', kind: 'mechanism', name: '潮', blocked: '待决定消耗条件', files: ['Scripts/X.cs'] },
    { id: 'b', kind: 'powers', name: '火', files: ['Scripts/X.cs'] },
    { id: 'c', kind: 'cards', dependencies: ['火'] },
    { id: 'd', kind: 'mechanism', name: '潮' },
    { id: 'e', kind: 'relics', dependencies: ['潮'] }
  ]
  const plan = planGroups({ items, selected: ['a','b','c','d','e','gone'] })
  assert.deepEqual(plan.groups, [['d']])
  assert.deepEqual(plan.blocked.map(row => row.id), ['a','b','c','e','gone'])
  assert.equal(plan.blocked[0].reason, '待决定消耗条件')
  assert.match(plan.blocked[3].reason, /潮/)
  assert.deepEqual(plan.missing, [])
})
