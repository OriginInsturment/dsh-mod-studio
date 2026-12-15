import test from 'node:test'
import assert from 'node:assert/strict'
import { dependencyIndex, impact } from '../src/rule-dependencies.mjs'

test('怪物规则的机制和生效范围按实际使用方向传播，all 只指向怪物', () => {
  const items = [
    { id: 'm', kind: 'mechanism', name: '轮转' },
    { id: 'r', kind: 'monsterRule', name: '行动', details: { mechanismIds: ['m'], appliesTo: ['g'] } },
    { id: 'g', kind: 'monster', name: '首领' },
    { id: 'h', kind: 'monster', name: '小怪' }
  ]
  assert.deepEqual(dependencyIndex(items), { edges: [['m','r'],['r','g']], unresolved: [] })
  items[1].mechanisms = ['m']
  items[1].details.appliesTo.push('all', 'missing', 'm')
  items[2].rules = ['r']
  const { edges, unresolved } = dependencyIndex(items)
  assert.deepEqual(edges.sort(), [['m','r'],['r','g'],['r','h']])
  assert.deepEqual(impact(edges, ['m']), [['m'], ['r'], ['g'], ['h']])
  assert.deepEqual(unresolved.map(x => [x.id, x.name]), [['r','missing'], ['r','m']])
})

test('循环不重复，独立项保持已核对', () => {
  const edges = [['a', 'b'], ['b', 'a'], ['b', 'c'], ['x', 'y']]
  assert.deepEqual(impact(edges, ['a']), [['a', 'b'], ['c']])
  assert.deepEqual(impact(edges, ['c']), [['c']])
  assert.deepEqual(impact(edges, []), [])
  assert.deepEqual(impact(edges, ['solo', 'solo']), [['solo']])
})

test('多处变更汇入循环后再向下游传播，各组稳定且不带入未变更的前置项', () => {
  const edges = [
    ['base', 'b'], ['b', 'a'], ['a', 'b'], ['b', 'b'], ['a', 'c'], ['b', 'd'],
    ['c', 'z'], ['d', 'z'], ['d', 'z'], ['z', 'y'], ['y', 'z'], ['y', 'end'], ['other', 'end']
  ]
  const expected = [['a', 'b'], ['c'], ['d'], ['y', 'z'], ['end']]
  assert.deepEqual(impact(edges, ['end', 'c', 'a']), expected)
  assert.deepEqual(impact(edges.toReversed(), ['b', 'a', 'end']), expected)
})

test('长依赖链不消耗递归调用栈', () => {
  const edges = Array.from({ length: 12000 }, (_, i) => [String(i), String(i + 1)])
  const groups = impact(edges, ['0'])
  assert.equal(groups.length, edges.length + 1)
  assert.deepEqual(groups.at(-1), ['12000'])
})

test('精确名称和别名与已确认 ID 指向同一项时只建一条边', () => {
  const items = [
    { id: 'm', kind: 'mechanism', name: '界域结合', alias: '融合', aliases: ['结合', '融合'] },
    { id: 'p', kind: 'powers', name: '炎' },
    { id: 'r', kind: 'monsterRule', name: '轮转', dependencies: [' 融合 ', '结合', '界域结合'] },
    { id: 'u', kind: 'monster', name: '首领', rules: ['r'], mechanisms: ['m'], dependencies: ['融合'] },
    { id: 'c', kind: 'cards', name: '炎之力', excerpt: '触发界域结合并获得炎。' }
  ]
  const { edges, unresolved } = dependencyIndex(items)
  assert.deepEqual(edges.sort(), [['m', 'r'], ['m', 'u'], ['r', 'u']])
  assert.deepEqual(unresolved, [])
  assert.deepEqual(impact(edges, ['m']), [['m'], ['r'], ['u']])
})

test('重名、别名冲突和名称片段均待核对，明确 ID 仍有效', () => {
  const { edges, unresolved } = dependencyIndex([
    { id: 'a', kind: 'mechanism', name: '领域', aliases: ['界域'] },
    { id: 'b', kind: 'powers', name: '领域' },
    { id: 'c', kind: 'mechanism', name: '界域' },
    { id: 'x', kind: 'cards', name: '结合', mechanisms: ['a'], dependencies: ['领域', '界域', '域', '领域'] }
  ])
  assert.deepEqual(edges, [['a', 'x']])
  assert.deepEqual(unresolved.map(row => row.name), ['领域', '界域', '域'])
  assert.ok(unresolved.every(row => row.id === 'x' && row.reason))
  assert.notEqual(unresolved[0].reason, unresolved[2].reason)
})

test('失效 ID 不回退到同名项，类型不符和重复 ID 均不能误连', () => {
  const { edges, unresolved } = dependencyIndex([
    { id: 'a', kind: 'mechanism', name: '旧ID' },
    { id: 'b', kind: 'mechanism', name: '甲' },
    { id: 'b', kind: 'mechanism', name: '乙' },
    { id: 'x', kind: 'monster', name: '首领', mechanisms: ['旧ID', 'b'], rules: ['a'] }
  ])
  assert.deepEqual(edges, [])
  assert.deepEqual(unresolved.map(row => row.name).sort(), ['a', 'b', '旧ID'])
})
