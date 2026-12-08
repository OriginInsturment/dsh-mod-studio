import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-host-regression-'))
process.env.DSH_HOME = path.join(temp, 'home')
const root = path.join(temp, 'mod')
const source = path.join(temp, 'source')
await fs.cp('.fixtures/mod-project', root, { recursive: true })
await fs.mkdir(source)
await fs.writeFile(path.join(source, 'project.godot'), 'config_version=5')
await fs.mkdir(process.env.DSH_HOME)
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ sourcePath: source }))
const { apply } = await import('../index.js')
const routes = []
const scoped = { effect: fn => fn(), connection: { fetch: { register: route => routes.push(route) } } }
apply({ inject: (deps, fn) => { if (deps.includes('connection')) fn(scoped) } })
const call = async body => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', { method: 'POST', body: JSON.stringify(body) }))
  return response.json()
}
try {
  assert.equal((await call({ action: 'set-project', root })).ok, true)
  const drafts = { cards: [{ className: 'ZeroCard', hasAttack: true, damage: 0, upgradeDamage: 3, hasBlock: true, block: 0, upgradeBlock: 2, powers: [{ name: 'ArtifactPower', amount: 1, upgrade: 1 }], hoverTips: ['custom:FOO-BAR', 'custom:FOO_BAR'] }], tips: [{ key: 'FOO-BAR' }, { key: 'FOO_BAR' }] }
  assert.equal((await call({ action: 'sync', projectRoot: root, drafts })).ok, true)
  const code = await fs.readFile(path.join(root, 'Scripts/ModStudio/Generated/Cards/ZeroCard.cs'), 'utf8')
  for (const text of ['new DamageVar(0,', 'new BlockVar(0,', 'DamageCmd.Attack', 'CreatureCmd.GainBlock', 'DynamicVars["ArtifactPower"].BaseValue', 'DynamicVars["ArtifactPower"].UpgradeValueBy(1)', 'ModHoverTips.FooBar)', 'ModHoverTips.FooBar2)']) assert.ok(code.includes(text), text)
  console.log('PASS zero-base upgrades, arbitrary Power keys, colliding hover tips')
  const saves = await Promise.all(Array.from({ length: 12 }, (_, i) => call({ action: 'save-drafts', projectRoot: root, drafts: { design: [{ title: String(i) }] } })))
  assert.ok(saves.every(result => result.ok))
  assert.equal((await call({ action: 'state' })).drafts.design[0].title, '11')
  console.log('PASS concurrent saves serialize without temporary-file collisions')
  assert.equal((await call({ action: 'save-drafts', projectRoot: source, drafts: {} })).error.code, 'mod-studio/project-changed')
  assert.equal((await call({ action: 'set-project', root: source })).error.code, 'mod-studio/read-only-source')
  assert.equal((await call({ action: 'state' })).root, root)
  console.log('PASS stale project writes and game-source selection rejected')
  await fs.writeFile(path.join(root, 'Scripts', 'RescannedCard.cs'), 'namespace TestMod;\npublic sealed class RescannedCard : ModCardTemplate\n{\n}')
  const rescanned = await call({ action: 'scan', projectRoot: root })
  assert.equal(rescanned.ok, true)
  assert.ok(rescanned.scan.items.some(item => item.className === 'RescannedCard'))
  assert.ok(rescanned.project.cards.some(item => item.className === 'RescannedCard'))
  assert.deepEqual(rescanned.project, (await call({ action: 'state' })).project)
  assert.ok(rescanned.lastSync)
  console.log('PASS rescan returns code index and card library from one snapshot')
  const second = path.join(temp, 'second')
  await fs.cp('.fixtures/mod-project', second, { recursive: true })
  const switched = await call({ action: 'set-project', root: second })
  assert.equal(switched.ok, true)
  assert.equal(switched.lastSync, null)
  assert.equal((await call({ action: 'state' })).lastSync, null)
  assert.equal((await call({ action: 'set-project', root })).lastSync, null)
  console.log('PASS switching projects clears the previous sync report')
  const loc = path.join(root, 'TestMod/localization/zhs/cards.json')
  await fs.writeFile(loc, '{broken')
  assert.equal((await call({ action: 'localize', drafts })).error.code, 'mod-studio/invalid-json')
  assert.equal(await fs.readFile(loc, 'utf8'), '{broken')
  console.log('PASS quick localization preserves malformed JSON')
} finally {
  // temp is the exact mkdtemp root created by this test, never a user project.
  await fs.rm(temp, { recursive: true, force: true })
}
