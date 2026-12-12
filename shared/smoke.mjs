import assert from 'node:assert/strict'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'

async function project(workspace, name) {
  const root = path.join(workspace, name)
  await mkdir(root)
  await writeFile(path.join(root, 'project.godot'), 'config_version=5\n')
  await writeFile(path.join(root, name + '.csproj'),
    `<Project><PropertyGroup><TargetFramework>net9.0</TargetFramework><RootNamespace>${name}</RootNamespace></PropertyGroup></Project>`)
  await writeFile(path.join(root, name + '.json'), JSON.stringify({ id: name, name, dependencies: [{ id: 'STS2-RitsuLib' }] }))
  return root
}

const hero = className => ({ uid: 'hero', className, title: className, enabled: true })
const card = className => ({ uid: className, className, title: className, pool: 'ColorlessCardPool', cost: 1, enabled: true })
const drafts = (character, cards = []) => ({ version: 2, character, characters: [character], cards })
const missing = file => assert.rejects(readFile(file), { code: 'ENOENT' })

// Run the same project protocol through each packaged host, never a source-level store.
// The caller owns a fresh temporary workspace and its cleanup.
export async function smokeStudio(workspace, dispatch) {
  async function call(action, payload = {}) {
    const { status, body } = await dispatch(action, payload)
    assert.equal(status, 200, action + ': ' + (body?.error?.message || status))
    assert.equal(body.ok, true, action)
    return body
  }
  const scoped = (projectRoot, action, payload) => call(action, { projectRoot, ...payload })
  const inspect = root => scoped(root, 'sync-inspect')
  const apply = async root => {
    const plan = await inspect(root)
    assert.deepEqual(plan.conflicts, [])
    assert.ok(plan.token)
    const { report } = await scoped(root, 'sync-apply', { token: plan.token })
    assert.deepEqual(report.conflicts, [])
  }
  const select = async (root, tab) => {
    const opened = await call('set-project', { root })
    assert.equal(opened.root, root)
    assert.equal(opened.lastTab, tab)
    return opened
  }

  assert.equal((await call('state')).root, null)
  const base = await realpath(workspace)
  const source = path.join(base, 'GameSource')
  await mkdir(source)
  await writeFile(path.join(source, 'project.godot'), 'config_version=5\n')
  await call('source-configure', { path: source })
  const a = await project(base, 'SmokeA')
  const b = await project(base, 'SmokeB')
  await select(a)
  await scoped(a, 'ui-state', { tab: 'cards' })
  await select(b)
  await scoped(b, 'ui-state', { tab: 'design' })
  assert.equal((await dispatch('save-drafts', { projectRoot: a, drafts: {} })).status, 409)
  await select(a, 'cards')

  // Preview is read-only. An obsolete token must not apply a newer draft.
  const original = 'Scripts/Characters/Original.cs'
  const file = path.join(a, original)
  await scoped(a, 'save-drafts', { drafts: drafts(hero('Original')) })
  const preview = await inspect(a)
  assert.ok(preview.token && preview.changes.some(c => c.path === original && c.type === 'create'))
  await missing(file)
  const revised = drafts({ ...hero('Original'), title: 'Updated' })
  await scoped(a, 'save-drafts', { drafts: revised })
  const stale = await dispatch('sync-apply', { projectRoot: a, token: preview.token })
  assert.equal(stale.body.error?.code, 'mod-studio/stale-preview')
  await missing(file)
  await apply(a)
  const before = await readFile(file, 'utf8')
  assert.match(before, /class Original\b/)

  // Renaming and saving must not lose the association with previously generated code.
  await scoped(a, 'save-drafts', { drafts: drafts(hero('Renamed')) })
  await select(b, 'design')
  assert.equal((await select(a, 'cards')).drafts.character.className, 'Renamed')
  const { removed } = await scoped(a, 'delete-character-preset', { uid: 'hero', className: 'Renamed', confirm: true })
  assert.ok(removed.files.includes(original))
  await apply(a)
  const saved = (await call('state')).drafts
  assert.equal(saved.character, null)
  assert.deepEqual(saved.characters, [])
  assert.equal(await readFile(file, 'utf8'), before)

  // Deleting a character is not approval to publish other pending card changes.
  await select(b, 'design')
  const owner = hero('Second')
  await scoped(b, 'save-drafts', { drafts: drafts(owner, [card('Existing')]) })
  await apply(b)
  const second = path.join(b, 'Scripts/Characters/Second.cs')
  const existing = path.join(b, 'Scripts/Cards/Existing.cs')
  const oldCard = await readFile(existing)
  assert.match(await readFile(second, 'utf8'), /class Second\b/)
  const pending = drafts(owner, [{ ...card('Existing'), cost: 3 }, card('Pending')])
  await scoped(b, 'delete-character', { className: owner.className, drafts: pending, confirm: true })
  await missing(second)
  await missing(path.join(b, 'Scripts/Cards/Pending.cs'))
  assert.deepEqual(await readFile(existing), oldCard)
  const remaining = (await inspect(b)).changes
  assert.ok(remaining.some(c => c.path === 'Scripts/Cards/Pending.cs' && c.type === 'create'))
  assert.ok(remaining.some(c => c.path === 'Scripts/Cards/Existing.cs' && c.type === 'update'))
  await select(a, 'cards')
  return { restore: true, preview: true, renamedPreset: true, isolatedDelete: true }
}
