import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// Character cascade deletion, pool CRUD and the compile test. Compile needs a
// real dotnet SDK; it is skipped when one is not on PATH.
const workspace = path.resolve('.')
const fixture = path.join(workspace, '.fixtures', 'mod-project')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-pools-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
const projectRoot = path.join(tempRoot, 'PoolMod')
await fs.cp(fixture, projectRoot, { recursive: true })
const sourceRoot = path.join(tempRoot, 'GameSource')
await fs.mkdir(sourceRoot, { recursive: true })
await fs.writeFile(path.join(sourceRoot, 'project.godot'), 'config_version=5\n')
// A minimal source tree so vanilla pool discovery has something to read.
for (const [dir, names] of [['CardPools', ['IroncladCardPool', 'ColorlessCardPool']], ['RelicPools', ['SharedRelicPool']], ['PotionPools', ['SharedPotionPool']]]) {
  const base = path.join(sourceRoot, 'src', 'Core', 'Models', dir)
  await fs.mkdir(base, { recursive: true })
  for (const name of names) await fs.writeFile(path.join(base, `${name}.cs`), `namespace Game;\n\npublic class ${name} { }\n`)
}
await fs.mkdir(process.env.DSH_HOME, { recursive: true })
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: sourceRoot }))

const { apply } = await import(pathToFileURL(path.resolve('index.js')).href)

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 700)}`)
  }
}

const routes = []
const fakeScoped = {
  effect: (fn) => { fn(); return () => {} },
  connection: { fetch: { register: (route) => { routes.push(route); return () => {} } } },
}
apply({
  effect: (fn) => { fn(); return () => {} },
  inject: (deps, callback) => { if (deps.includes('connection')) callback(fakeScoped) },
})

const call = async (body) => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  return await response.json()
}

const exists = (relative) => fs.stat(path.join(projectRoot, relative)).then(() => true).catch(() => false)
const read = (relative) => fs.readFile(path.join(projectRoot, relative), 'utf8')

try {
  const opened = await call({ action: 'set-project', root: projectRoot })
  check('opens the fixture project', opened.ok === true, opened)

  // Vanilla pools come from the mounted source area and are never deletable.
  const cardPools = opened.project?.cardPools || []
  check('lists base-game card pools', cardPools.some((pool) => pool.className === 'IroncladCardPool' && pool.vanilla === true), cardPools)
  check('lists base-game relic and potion pools', (opened.project?.relicPools || []).some((pool) => pool.className === 'SharedRelicPool' && pool.vanilla) && (opened.project?.potionPools || []).some((pool) => pool.className === 'SharedPotionPool' && pool.vanilla), { relic: opened.project?.relicPools, potion: opened.project?.potionPools })

  const vanillaDelete = await call({ action: 'delete-pool', kind: 'card', className: 'IroncladCardPool' })
  check('base-game pools cannot be deleted', vanillaDelete.ok === false && vanillaDelete.error?.code === 'mod-studio/pool-is-vanilla', vanillaDelete)

  const created = await call({ action: 'create-pool', kind: 'card', className: 'ExtraCardPool' })
  check('creates a card pool file', created.ok === true && await exists('Scripts/Pools/ExtraCardPool.cs'), created)
  check('created pool lists as a mod pool', (created.project?.cardPools || []).some((pool) => pool.className === 'ExtraCardPool' && pool.vanilla === false), created.project?.cardPools)
  const poolCode = await read('Scripts/Pools/ExtraCardPool.cs')
  check('created pool matches the RitsuLib contract', poolCode.includes(': TypeListCardPoolModel') && poolCode.includes('override string Title') && poolCode.includes('override bool IsColorless'), poolCode)

  // A preset that still points at the pool blocks deletion.
  const character = {
    uid: 'c1', enabled: true, className: 'PoolHero', title: '池英雄', description: '', maxHp: 80,
    startingGold: 99, gender: 'Neutral', color: '#8d7bff', cardPool: 'PoolHeroCardPool', relicPool: 'PoolHeroRelicPool', potionPool: 'PoolHeroPotionPool',
  }
  const drafts = {
    character,
    cards: [
      { uid: 'k1', enabled: true, className: 'PoolStrike', title: '打击', type: 'Attack', rarity: 'Basic', target: 'AnyEnemy', cost: 1, hasAttack: true, damage: 6, hits: 1, upgradeDamage: 3, starter: true, starterCount: 4, starterFor: 'PoolHero', pool: '' },
      { uid: 'k2', enabled: true, className: 'ExtraCard', title: '额外卡', type: 'Skill', rarity: 'Common', target: 'Self', cost: 1, hasAttack: false, hasBlock: true, block: 5, pool: 'ExtraCardPool' },
    ],
    relics: [{ uid: 'r1', enabled: true, className: 'PoolRelic', title: '遗物', description: '', rarity: 'Common', pool: 'PoolHeroRelicPool', cards: 0 }],
    potions: [{ uid: 'p1', enabled: true, className: 'PoolPotion', title: '药水', rarity: 'Common', usage: 'CombatOnly', target: 'Self', pool: 'PoolHeroPotionPool' }],
    keywords: [], variables: [], tips: [], events: [], enchantments: [], design: [], settings: {},
  }
  const synced = await call({ action: 'sync', drafts })
  check('sync generates the character and its pools', synced.ok === true && await exists('Scripts/Characters/PoolHeroCardPool.cs') && await exists('Scripts/Characters/PoolHeroRelicPool.cs') && await exists('Scripts/Characters/PoolHeroPotionPool.cs'), synced.report)

  const inUse = await call({ action: 'delete-pool', kind: 'card', className: 'ExtraCardPool' })
  check('a pool still used by a preset is protected', inUse.ok === false && inUse.error?.code === 'mod-studio/pool-in-use', inUse)

  const deleted = await call({ action: 'delete-character', className: 'PoolHero', drafts })
  check('deletes the character', deleted.ok === true && deleted.drafts?.character === null, deleted.report)
  // Regression: the response must carry the project snapshot. Without it the panel
  // rebuilt itself with an empty project root and looked like the project was gone.
  check('delete keeps the project open in the response', deleted.project?.root && path.resolve(deleted.project.root) === path.resolve(projectRoot), deleted.project?.root)
  const afterDelete = await call({ action: 'state' })
  check('the project is still loaded afterwards', afterDelete.project?.root && path.resolve(afterDelete.project.root) === path.resolve(projectRoot), afterDelete.project?.root)
  check('the project still scans after deletion', (await call({ action: 'scan' })).ok === true)
  check('unrelated classes survive the cascade', (await exists('Scripts/Cards/ExtraCard.cs')) === true)
  check('removes the character class file', (await exists('Scripts/Characters/PoolHero.cs')) === false, 'still present')
  check('removes all three pool files', (await exists('Scripts/Characters/PoolHeroCardPool.cs')) === false && (await exists('Scripts/Characters/PoolHeroRelicPool.cs')) === false && (await exists('Scripts/Characters/PoolHeroPotionPool.cs')) === false)
  check('removes cards from the character pool', (await exists('Scripts/Cards/PoolStrike.cs')) === false)
  check('removes relics and potions from the character pools', (await exists('Scripts/Relics/PoolRelic.cs')) === false && (await exists('Scripts/Potions/PoolPotion.cs')) === false)
  check('keeps cards that live in another pool', (await exists('Scripts/Cards/ExtraCard.cs')) === true)
  check('reports what it removed', (deleted.removed?.pools || []).length === 3 && (deleted.removed?.cards || []).includes('PoolStrike') && (deleted.removed?.relics || []).includes('PoolRelic') && (deleted.removed?.potions || []).includes('PoolPotion'), deleted.removed)

  // Hand-written references cannot be rewritten safely; they are reported instead.
  await fs.mkdir(path.join(projectRoot, 'Scripts', 'Manual'), { recursive: true })
  await fs.writeFile(path.join(projectRoot, 'Scripts', 'Manual', 'UsesHero.cs'), 'class UsesHero { PoolHero h; }\n')
  const again = await call({ action: 'delete-character', className: 'PoolHero', drafts: deleted.drafts })
  check('reports surviving hand-written references', (again.references || []).some((entry) => entry.file === 'Scripts/Manual/UsesHero.cs'), again.references)

  // Once unused, a mod pool can be deleted.
  const freed = await call({ action: 'save-drafts', drafts: { ...deleted.drafts, cards: [] } })
  check('saves drafts without the pooled card', freed.ok === true, freed)
  const poolDelete = await call({ action: 'delete-pool', kind: 'card', className: 'ExtraCardPool' })
  check('deletes an unused mod pool', poolDelete.ok === true && (await exists('Scripts/Pools/ExtraCardPool.cs')) === false, poolDelete)

  // Compile test: reports errors with their cause instead of throwing.
  const hasDotnet = await import('node:child_process').then(({ execFile }) => new Promise((resolve) => {
    execFile('dotnet', ['--version'], { windowsHide: true }, (error) => resolve(!error))
  }))
  if (!hasDotnet) {
    console.log('SKIP compile test: dotnet not on PATH')
  } else {
    const broken = await call({ action: 'compile-project' })
    check('compile test answers with a diagnostics payload', broken.ok === true && Array.isArray(broken.errors), broken)
    check('compile test is not reported as clean', broken.passed === false, broken)
    check('compile failures carry file, code and reason', broken.errors?.length > 0 && broken.errors.every((entry) => entry.file && entry.code && entry.message), broken.errors?.slice(0, 3))
  }
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true })
}
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
