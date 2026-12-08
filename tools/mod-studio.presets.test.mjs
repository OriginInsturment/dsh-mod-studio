import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const workspace = path.resolve('.')
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-presets-'))
process.env.DSH_HOME = path.join(temp, 'home')
const root = path.join(temp, 'TestMod')
const source = path.join(temp, 'GameSource')
await fs.cp(path.join(workspace, '.fixtures', 'mod-project'), root, { recursive: true })
await fs.mkdir(source)
await fs.writeFile(path.join(source, 'project.godot'), 'config_version=5\n')
await fs.mkdir(process.env.DSH_HOME)
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: source }))

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 800)}`)
  }
}

const { apply } = await import(pathToFileURL(path.join(workspace, 'index.js')).href)
const routes = []
const scoped = { effect: (fn) => { fn(); return () => {} }, connection: { fetch: { register: (route) => { routes.push(route); return () => {} } } } }
apply({ effect: (fn) => { fn() }, inject: (deps, callback) => { if (deps.includes('connection')) callback(scoped) } })
const call = async (body) => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  return await response.json()
}
const manifest = () => fs.readFile(path.join(root, 'TestMod.json'), 'utf8').then(JSON.parse)
const dependencyIds = async () => (await manifest()).dependencies.map((dep) => String(typeof dep === 'string' ? dep : dep?.id || ''))

try {
  check('opens the fixture project', (await call({ action: 'set-project', root })).ok === true)

  // Selecting a base library writes its id into the manifest dependencies.
  await call({ action: 'project-settings', library: 'base' })
  check('selecting BaseLib adds its dependency id', (await dependencyIds()).includes('BaseLib'), await dependencyIds())

  // External dependency ids selected in the studio are written too.
  await call({ action: 'project-settings', library: 'ritsu', externalDependencies: ['MyLib', 'OtherLib'] })
  const ids = await dependencyIds()
  check('external dependency ids are written', ids.includes('MyLib') && ids.includes('OtherLib'), ids)
  check('framework dependency is preserved', ids.includes('STS2-RitsuLib'), ids)

  await call({ action: 'project-settings', library: 'ritsu', externalDependencies: ['MyLib'] })
  const pruned = await dependencyIds()
  check('removing a dependency updates the manifest', !pruned.includes('OtherLib') && pruned.includes('MyLib'), pruned)

  // Character presets are stored as saved entries, not just one working draft.
  const hero = {
    uid: 'hero-1', enabled: true, className: 'Hero', title: '英雄', description: '', maxHp: 80, startingGold: 99,
    gender: 'Neutral', color: '#8d7bff', cardPool: '', relicPool: 'SharedRelicPool', potionPool: 'SharedPotionPool',
  }
  const heroTwo = { ...hero, uid: 'hero-2', className: 'HeroTwo', title: '第二英雄' }
  const starter = {
    uid: 'card-1', enabled: true, className: 'HeroStrike', title: '打击', type: 'Attack', rarity: 'Basic', target: 'AnyEnemy',
    cost: 1, hasAttack: true, damage: 6, hits: 1, upgradeDamage: 3, hasBlock: false, block: 0, upgradeBlock: 0,
    starter: true, starterCount: 4, starterFor: 'Hero', pool: '',
  }
  await call({ action: 'save-drafts', drafts: { character: hero, characters: [hero, heroTwo], cards: [starter] } })
  const saved = await call({ action: 'state' })
  check('character presets persist as a list', saved.drafts.characters?.length === 2 && saved.drafts.characters[1].className === 'HeroTwo', saved.drafts.characters)
  check('the active character stays available for generation', saved.drafts.character?.className === 'Hero', saved.drafts.character)

  const previewHero = await call({ action: 'preview-generation', drafts: { character: hero, cards: [starter] } })
  const heroCode = (previewHero.files || []).find((file) => file.path.endsWith('/HeroStrike.cs'))?.content || ''
  check('starter cards no longer self-register', !heroCode.includes('RegisterCharacterStarterCard'), heroCode.slice(0, 400))
  const heroCharacter = (previewHero.files || []).find((file) => file.path === 'Scripts/Characters/Hero.cs')?.content || ''
  check('the character carries its starter deck', (heroCharacter.match(/ModelDb\.Card<HeroStrike>\(\)/g) || []).length === 4, heroCharacter)

  const previewOther = await call({ action: 'preview-generation', drafts: { character: heroTwo, cards: [starter] } })
  const otherCode = (previewOther.files || []).find((file) => file.path.endsWith('/HeroStrike.cs'))?.content || ''
  check('starter cards of another character do not bind to the active one', !otherCode.includes('RegisterCharacterStarterCard'), otherCode.slice(0, 400))
  const otherCharacter = (previewOther.files || []).find((file) => file.path === 'Scripts/Characters/HeroTwo.cs')?.content || ''
  check('a foreign starter stays out of the new deck', !otherCharacter.includes('ModelDb.Card<HeroStrike>()'), otherCharacter)

  // Legacy drafts with a single character are migrated into the preset list.
  await call({ action: 'save-drafts', drafts: { character: hero } })
  const migrated = await call({ action: 'state' })
  check('legacy single character migrates into the list', migrated.drafts.characters?.some((entry) => entry.className === 'Hero'), migrated.drafts.characters)
} finally {
  // temp is the exact mkdtemp root created by this test.
  await fs.rm(temp, { recursive: true, force: true })
}

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
