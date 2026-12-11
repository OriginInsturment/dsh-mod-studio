import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// Character presets and code deletion survive a reload the way the page shows
// them: a new preset stays unsaved, a deleted preset or character stays gone.
const workspace = path.resolve('.')
const fixture = path.join(workspace, '.fixtures', 'mod-project')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-character-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
const projectRoot = path.join(tempRoot, 'CharMod')
await fs.cp(fixture, projectRoot, { recursive: true })
const sourceRoot = path.join(tempRoot, 'GameSource')
await fs.mkdir(sourceRoot, { recursive: true })
await fs.writeFile(path.join(sourceRoot, 'project.godot'), 'config_version=5\n')
await fs.mkdir(process.env.DSH_HOME, { recursive: true })
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: sourceRoot }))

const { apply, normalizeDrafts } = await import(pathToFileURL(path.resolve('index.js')).href)

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 700)}`)
  }
}
const routes = []
const scoped = { effect: (fn) => { fn(); return () => {} }, connection: { fetch: { register: (route) => { routes.push(route); return () => {} } } } }
apply({ effect: (fn) => { fn(); return () => {} }, inject: (deps, callback) => { if (deps.includes('connection')) callback(scoped) } })
const call = async (body) => (await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}))).json()
const exists = (relative) => fs.stat(path.join(projectRoot, relative)).then(() => true).catch(() => false)
const hero = (uid, className) => ({
  uid, enabled: true, className, title: className, description: '', maxHp: 80, startingGold: 99, gender: 'Neutral', color: '#8d7bff',
  cardPool: `${className}CardPool`, relicPool: `${className}RelicPool`, potionPool: `${className}PotionPool`,
})
const base = { version: 2, cards: [], relics: [], powers: [], potions: [], events: [], enchantments: [], keywords: [], variables: [], tips: [], design: [], settings: {} }
const saved = (drafts) => (drafts?.characters || []).map((entry) => entry.className)

try {
  check('legacy drafts without a preset list still promote the active preset', normalizeDrafts({ character: hero('l1', 'Legacy') }).characters.length === 1)
  check('current drafts keep an unsaved preset out of the saved list', normalizeDrafts({ version: 2, character: hero('n1', 'Fresh') }).characters.length === 0)

  const opened = await call({ action: 'set-project', root: projectRoot })
  check('opens the fixture project', opened.ok === true, opened.error)

  await call({ action: 'save-drafts', drafts: { ...base, character: hero('n1', 'NewHero'), characters: [] } })
  const reloaded = await call({ action: 'state' })
  check('a new unsaved preset is not listed as saved after reload', reloaded.drafts?.character?.className === 'NewHero' && saved(reloaded.drafts).length === 0, saved(reloaded.drafts))

  const renamed = { ...base, character: hero('n3', 'Renamed'), characters: [hero('n3', 'Original'), hero('n4', 'Other')] }
  await call({ action: 'save-drafts', drafts: renamed })
  const deleted = await call({ action: 'delete-character-preset', className: 'Renamed', uid: 'n3', drafts: renamed })
  const afterRename = await call({ action: 'state' })
  check('deleting a renamed active preset also removes its saved entry', deleted.ok === true && afterRename.drafts?.character === null && saved(afterRename.drafts).join() === 'Other', saved(afterRename.drafts))

  const only = { ...base, character: null, characters: [hero('n4', 'Other')] }
  const deleteListed = await call({ action: 'delete-character-preset', className: 'Other', uid: 'n4', drafts: only })
  const afterList = await call({ action: 'state' })
  check('deleting the last listed preset leaves no preset behind', deleteListed.ok === true && afterList.drafts?.character === null && saved(afterList.drafts).length === 0, afterList.drafts)

  // Generate a hero, then release ownership the way 删除此预设 does: the class keeps
  // its generator header but is no longer in the manifest.
  const gen = { ...base, character: hero('g1', 'GenHero'), characters: [hero('g1', 'GenHero')] }
  const synced = await call({ action: 'sync', drafts: gen })
  check('sync generates the hero', synced.ok === true && await exists('Scripts/Characters/GenHero.cs'), synced.report)
  const released = await call({ action: 'delete-character-preset', className: 'GenHero', uid: 'g1', drafts: gen })
  check('deleting the preset keeps the code', released.ok === true && await exists('Scripts/Characters/GenHero.cs') && (released.project?.characters || []).some((entry) => entry.className === 'GenHero'))

  await fs.mkdir(path.join(projectRoot, 'Scripts', 'Characters'), { recursive: true })
  await fs.writeFile(path.join(projectRoot, 'Scripts', 'Characters', 'GenHeroPotionPool.cs'), 'namespace CharMod;\n\n// hand-written\npublic class GenHeroPotionPool { }\n')
  const removed = await call({ action: 'delete-character', className: 'GenHero', drafts: released.drafts })
  check('deleting the character removes the released class and its generated pools', removed.ok === true && !(await exists('Scripts/Characters/GenHero.cs')) && !(await exists('Scripts/Characters/GenHeroCardPool.cs')) && !(await exists('Scripts/Characters/GenHeroRelicPool.cs')), removed.removed)
  check('hand-written pool files are kept and reported', await exists('Scripts/Characters/GenHeroPotionPool.cs') && (removed.removed?.kept || []).includes('Scripts/Characters/GenHeroPotionPool.cs'), removed.removed)
  check('deleted files are backed up', removed.removed?.backup && await exists(`${removed.removed.backup}/Scripts/Characters/GenHero.cs`), removed.removed)
  const afterDelete = await call({ action: 'state' })
  check('the deleted character stays gone after reload', !(afterDelete.project?.characters || []).some((entry) => entry.className === 'GenHero'), (afterDelete.project?.characters || []).map((entry) => entry.className))
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true })
}
if (failed) {
  console.log(`${failed} check(s) failed`)
  process.exitCode = 1
} else console.log('all character delete checks passed')
