import test from 'node:test'
import assert from 'node:assert/strict'
import { simulate, scenarios } from '../src/shell/mechanism-rules.mjs'

const rule = (op, keys = ['甲', '乙']) => ({ id: 'r', condition: { op, keys } })

test('消耗继承保留未知分支，四种组合按条件顺序枚举', () => {
  const values = op => scenarios(rule(op)).map(row => row.value)
  assert.deepEqual(values('bothOnly'), [null, null, null, true])
  assert.deepEqual(values('all'), [false, false, false, true])
  assert.deepEqual(values('any'), [false, true, true, true])
  assert.deepEqual(scenarios(rule('any')).map(row => row.facts), [
    { 甲: false, 乙: false }, { 甲: false, 乙: true },
    { 甲: true, 乙: false }, { 甲: true, 乙: true }
  ])
})

test('试算路径说明条件和待核对分支，切换情境不改写规则或输入', () => {
  const r = rule('bothOnly')
  const facts = { 甲: true, 乙: false }
  const result = simulate(r, facts)
  assert.equal(result.value, null)
  assert.match(result.path.join(' → '), /甲.*乙.*未定义/)
  assert.equal(simulate(r, { 甲: true, 乙: true }).value, true)
  assert.deepEqual(r, rule('bothOnly'))
  assert.deepEqual(facts, { 甲: true, 乙: false })
})

test('缺少布尔值、非法条件或自由代码均不猜测结果', () => {
  for (const op of ['any', 'all', 'bothOnly']) {
    for (const facts of [{ 甲: true }, { 甲: false }, { 甲: true, 乙: 1 }, Object.create({ 甲: true, 乙: true })]) {
      assert.equal(simulate(rule(op), facts).value, null)
    }
  }
  for (const r of [{}, rule('unknown'), rule('script'), rule('all', []), rule('bothOnly', ['甲']), rule('all', ['甲', '甲'])]) {
    const result = simulate(r, { 甲: true, 乙: true })
    assert.equal(result.value, null)
    assert.ok(result.path.length)
  }
})

test('无条件直接命中，最多枚举三个条件，超出仍可对给定输入试算', () => {
  assert.deepEqual(scenarios(rule('always', [])), [{ facts: {}, value: true }])
  assert.deepEqual(scenarios({}), [{ facts: {}, value: null }])
  assert.deepEqual(scenarios(rule('all', ['甲'])).map(row => row.value), [false, true])
  assert.deepEqual(scenarios(rule('any', ['甲', '乙', '丙'])).map(row => row.value),
    [false, true, true, true, true, true, true, true])
  const r = rule('all', ['甲', '乙', '丙', '丁'])
  assert.deepEqual(scenarios(r), [])
  assert.equal(simulate(r, { 甲: true, 乙: true, 丙: true, 丁: true }).value, true)
})
