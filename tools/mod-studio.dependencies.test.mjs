import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// The overview's framework choice and dependency list must land in the mod
// manifest immediately, and switching frameworks must replace the old entry
// instead of leaving both behind.
const workspace = path.resolve('.')
const fixture = path.join(workspace, '.fixtures', 'mod-project')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-deps-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
const projectRoot = path.join(tempRoot, 'DepMod')
await fs.cp(fixture, projectRoot, { recursive: true })
const sourceRoot = path.join(tempRoot, 'GameSource')
await fs.mkdir(sourceRoot, { recursive: true })
await fs.writeFile(path.join(sourceRoot, 'project.godot'), 'config_version=5\n')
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
const fakeScoped = { effect: (fn) => { fn(); return () => {} }, connection: { fetch: { register: (route) => { routes.push(route); return () => {} } } } }
apply({ effect: (fn) => { fn(); return () => {} }, inject: (deps, callback) => { if (deps.includes('connection')) callback(fakeScoped) } })
const call = async (body) => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  return await response.json()
}
const manifest = async () => JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod.json'), 'utf8'))
const ids = async () => (await manifest()).dependencies.map((dep) => (typeof dep === 'string' ? dep : dep.id))

try {
  await call({ action: 'set-project', root: projectRoot })
  const initial = await manifest()
  check('fixture starts on the RitsuLib framework', (await ids()).includes('STS2-RitsuLib'), initial.dependencies)

  // Switching framework replaces it in place.
  const toBase = await call({ action: 'project-settings', library: 'base', externalDependencies: [] })
  check('switching to BaseLib succeeds', toBase.ok === true, toBase.error)
  const baseIds = await ids()
  check('BaseLib is written', baseIds.includes('BaseLib'), baseIds)
  check('the old framework entry is removed', !baseIds.includes('STS2-RitsuLib'), baseIds)
  const baseEntry = (await manifest()).dependencies.find((dep) => dep.id === 'BaseLib')
  check('the framework entry carries a min_version', typeof baseEntry?.min_version === 'string' && baseEntry.min_version.length > 0, baseEntry)

  // Switching back replaces it again, keeping the richer existing object out of the way.
  await call({ action: 'project-settings', library: 'ritsu', externalDependencies: [] })
  const ritsuIds = await ids()
  check('switching back to RitsuLib is clean', ritsuIds.includes('STS2-RitsuLib') && !ritsuIds.includes('BaseLib'), ritsuIds)

  // Vanilla project: the framework entry must disappear, externals stay.
  await call({ action: 'project-settings', library: 'ritsu', externalDependencies: ['ExtraLib'] })
  check('external dependency is written', (await ids()).includes('ExtraLib'), await ids())
  const toNone = await call({ action: 'project-settings', library: 'none', externalDependencies: ['ExtraLib'] })
  check('switching to vanilla succeeds', toNone.ok === true, toNone.error)
  const noneIds = await ids()
  check('vanilla drops the framework entry', !noneIds.includes('STS2-RitsuLib') && !noneIds.includes('BaseLib'), noneIds)
  check('vanilla keeps external dependencies', noneIds.includes('ExtraLib'), noneIds)

  // Removing the last external dependency empties the list instead of leaving stale ids.
  await call({ action: 'project-settings', library: 'none', externalDependencies: [] })
  check('empty dependency list is written', (await ids()).length === 0, await ids())

  // Selecting every option in sequence must never accumulate frameworks, and the
  // min_version seen in the project manifest is reused when a framework returns.
  for (const library of ['base', 'ritsu', 'none', 'base', 'ritsu']) {
    await call({ action: 'project-settings', library })
    const current = await ids()
    const frameworks = current.filter((id) => /baselib|ritsulib/i.test(id))
    check(`selecting ${library} keeps exactly one framework`, frameworks.length <= 1, current)
  }
  const restored = (await manifest()).dependencies.find((dep) => dep.id === 'STS2-RitsuLib')
  check('returning to a framework restores its original min_version', restored?.min_version === '0.2.27', restored)

  // A library-only change must not wipe dependencies the manifest already declares.
  await call({ action: 'project-settings', library: 'ritsu', externalDependencies: ['KeepMe'] })
  await call({ action: 'project-settings', library: 'base' })
  check('library-only change keeps manifest dependencies', (await ids()).includes('KeepMe'), await ids())

  // The library choice is persisted too, so reopening keeps it.
  const state = await call({ action: 'state' })
  check('library choice is persisted', state.project?.library === 'base', state.project?.library)
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true })
}
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)

