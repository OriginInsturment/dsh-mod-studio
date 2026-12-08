import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'

const source = await fs.readFile(path.resolve('index.js'), 'utf8')
const extract = (name) => {
  const start = source.indexOf(`function ${name}(`)
  assert.ok(start >= 0, name)
  const end = source.indexOf('\n}', start)
  assert.ok(end > start, name)
  return source.slice(start, end + 2)
}
const factory = new Function(`${extract('snakeUpper')}\n${extract('localizationNamespacePrefix')}\n${extract('localizedKey')}\nreturn { localizedKey, localizationNamespacePrefix }`)
const { localizedKey } = factory()

test('BaseLib localization key uses the namespace first segment', () => {
  assert.equal(localizedKey({ library: 'base', modId: 'TestMod', namespace: 'Other.Scripts' }, 'CARD', 'TestCard'), 'OTHER-TEST_CARD')
  assert.equal(localizedKey({ library: 'base', modId: 'TestMod', namespace: 'TestMod' }, 'RELIC', 'TestRelic'), 'TESTMOD-TEST_RELIC')
})

test('RitsuLib localization key still uses mod id and category', () => {
  assert.equal(localizedKey({ library: 'ritsu', modId: 'TestMod', namespace: 'Other.Scripts' }, 'POWER', 'TestPower'), 'TESTMOD_POWER_TEST_POWER')
})
