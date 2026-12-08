import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import vm from 'node:vm'
import test from 'node:test'

// Execute the actual sync functions with isolated draft producers and temp projects.
let source
for (const candidate of [new URL('../index.js', import.meta.url), new URL('../index.js', import.meta.url)]) {
  try { source = await fs.readFile(candidate, 'utf8'); break } catch {}
}
if (!source) throw new Error('index.js not found for sync-safety test')
const names = ['inside', 'hashOf', 'readJsonObject', 'safeProjectPath', 'writeJsonFile', 'readManifest', 'validateSyncManifest', 'currentHash', 'writeSyncFile', 'pruneEmptyDirectories', 'recoverSyncJournal', 'syncProject']
const functions = names.map((name) => {
  const start = source.search(new RegExp(`(?:async )?function ${name}\\(`))
  assert.ok(start >= 0, name)
  return source.slice(start, source.indexOf('\n}', start) + 2)
}).join('\n')

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-sync-'))
  t.after(async () => {
    // Remove junctions explicitly before recursive cleanup on Windows.
    for (const name of ['link', '.modstudio']) {
      const candidate = path.join(base, 'project', name)
      const entry = (await fs.readdir(path.dirname(candidate), { withFileTypes: true }).catch(() => []))
        .find((entry) => entry.name === name)
      if (entry?.isSymbolicLink()) await fs.rmdir(candidate)

    }
    await fs.rm(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 20 })
  })
  const root = path.join(base, 'project')
  const sourceRoot = path.join(base, 'source')
  await fs.mkdir(root)
  await fs.mkdir(sourceRoot)
  const context = vm.createContext({ fs, path, crypto, sourceAreaRoot: async () => sourceRoot,
    StudioError: class extends Error { constructor(code, message) { super(message); this.code = code } },
    MANIFEST_DIR: '.modstudio', MANIFEST_FILE: 'manifest.json',
    draftFiles: () => ({ files: context.files, skipped: context.skipped || [] }),
    localizationEntries: () => context.loc,
  })
  vm.runInContext(functions, context)
  context.files = new Map()
  context.loc = new Map()
  const put = async (relative, value) => {
    const file = path.join(root, relative)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, typeof value === 'string' ? value : JSON.stringify(value))
  }
  const get = (relative) => fs.readFile(path.join(root, relative), 'utf8')
  const manifest = () => context.readManifest(root)
  const saveManifest = (value) => put('.modstudio/manifest.json', { version: 1, files: {}, localization: {}, ...value })
  const sync = () => context.syncProject({ snapshot: () => ({ project: { root, modId: 'Test' } }) }, {})
  return { base, root, sourceRoot, context, put, get, manifest, saveManifest, sync }
}
const locPath = 'Test/localization/zhs/cards.json'
const journalPath = '.modstudio/sync-journal.json'

function failOnce(f, method, predicate) {
  let armed = true
  f.context.fs = new Proxy(fs, { get(target, key) {
    if (key !== method) return target[key]
    return async (...args) => {
      if (armed && predicate(...args)) { armed = false; throw Object.assign(new Error('injected failure'), { code: 'EIO' }) }
      return target[key](...args)
    }
  } })
}

test('rename target conflict retains stale code and localization until resolved', async (t) => {
  const f = await fixture(t)
  f.context.files.set('Old.cs', 'old')
  f.context.loc.set('cards.json', new Map([['old', 'old']]))
  await f.sync()
  f.context.files.clear()
  f.context.files.set('New.cs', 'new')
  f.context.loc.set('cards.json', new Map([['new', 'new']]))
  await f.put('New.cs', 'manual')
  assert.equal((await f.sync()).conflicts[0].reason, 'file-exists')
  assert.equal(await f.get('Old.cs'), 'old')
  assert.equal(JSON.parse(await f.get(locPath)).old, 'old')
  assert.ok((await f.manifest()).files['Old.cs'])
  await fs.rm(path.join(f.root, 'New.cs'))
  await f.sync()
  await assert.rejects(f.get('Old.cs'), { code: 'ENOENT' })
  assert.equal(JSON.parse(await f.get(locPath)).old, undefined)
})

test('partial atomic writes recover after ownership, retain before ownership and manual conflicts', async (t) => {
  const f = await fixture(t)
  for (const name of ['A.cs', 'B.cs', 'C.cs']) f.context.files.set(name, 'old')
  await f.sync()
  for (const name of ['A.cs', 'B.cs', 'C.cs']) f.context.files.set(name, 'new')
  failOnce(f, 'rename', (_, target) => target === path.join(f.root, 'B.cs'))
  await assert.rejects(f.sync(), /injected failure/)
  assert.equal(await f.get('A.cs'), 'new')
  assert.equal(await f.get('B.cs'), 'old')
  const journal = JSON.parse(await f.get(journalPath))
  assert.equal(journal.operations[0].before, f.context.hashOf('old'))
  assert.equal(journal.operations[0].after, f.context.hashOf('new'))
  await f.put('C.cs', 'manual')
  const conflicts = await f.context.recoverSyncJournal(f.root)
  assert.equal(conflicts[0].reason, 'recovery-user-edited')
  const manifest = await f.manifest()
  assert.equal(manifest.files['A.cs'], f.context.hashOf('new'))
  assert.equal(manifest.files['B.cs'], f.context.hashOf('old'))
  assert.equal(manifest.files['C.cs'], f.context.hashOf('old'))
  await f.sync()
  assert.equal(await f.get('B.cs'), 'new')
  assert.equal(await f.get('C.cs'), 'manual')
})

test('ambiguous localization remains a durable manual conflict across retries', async (t) => {
  const f = await fixture(t)
  f.context.loc.set('cards.json', new Map([['key', 'value']]))
  failOnce(f, 'rename', (_, target) => target.endsWith('manifest.json'))
  await assert.rejects(f.sync(), /injected failure/)
  await f.put(locPath, { manual: 'keep' })
  await f.context.recoverSyncJournal(f.root)
  for (let retry = 0; retry < 2; retry += 1) {
    assert.equal((await f.sync()).conflicts[0].reason, 'recovery-user-edited')
    assert.deepEqual(JSON.parse(await f.get(locPath)), { manual: 'keep' })
  }
})

test('manifest commit failure recovers newly created code and localization ownership', async (t) => {
  const f = await fixture(t)
  f.context.files.set('New.cs', 'new')
  f.context.loc.set('cards.json', new Map([['key', 'value']]))
  failOnce(f, 'rename', (_, target) => target.endsWith('manifest.json'))
  await assert.rejects(f.sync(), /injected failure/)
  await f.context.recoverSyncJournal(f.root)
  assert.equal((await f.manifest()).files['New.cs'], f.context.hashOf('new'))
  assert.ok((await f.manifest()).localization[locPath].key.hash)
  assert.equal((await f.sync()).conflicts.length, 0)
})

test('committed journal unlink failure retries without adopting subsequent manual edits', async (t) => {
  const f = await fixture(t)
  f.context.files.set('New.cs', 'new')
  failOnce(f, 'rm', (target) => target.endsWith('sync-journal.json'))
  await assert.rejects(f.sync(), /injected failure/)
  const committed = await f.get('.modstudio/manifest.json')
  await f.put('New.cs', 'manual')
  await f.context.recoverSyncJournal(f.root)
  assert.equal(await f.get('.modstudio/manifest.json'), committed)
  assert.equal((await f.sync()).conflicts[0].reason, 'user-edited')
})

test('an old journal cannot replace a newer manifest', async (t) => {
  const f = await fixture(t)
  f.context.files.set('New.cs', 'new')
  failOnce(f, 'rename', (_, target) => target.endsWith('manifest.json'))
  await assert.rejects(f.sync(), /injected failure/)
  await f.saveManifest({ syncTransaction: 'newer', files: { 'Other.cs': 'newer-hash' } })
  const newer = await f.get('.modstudio/manifest.json')
  await assert.rejects(f.sync(), { code: 'mod-studio/stale-journal' })
  assert.equal(await f.get('.modstudio/manifest.json'), newer)
  assert.ok(await f.get(journalPath))
})

test('journal publication failure and malformed preflight leave all targets unchanged', async (t) => {
  const f = await fixture(t)
  f.context.files.set('New.cs', 'new')
  failOnce(f, 'rename', (_, target) => target.endsWith('sync-journal.json'))
  await assert.rejects(f.sync(), /injected failure/)
  await assert.rejects(f.get('New.cs'), { code: 'ENOENT' })
  await assert.rejects(f.get(journalPath), { code: 'ENOENT' })
  f.context.loc.set('cards.json', new Map([['key', 'value']]))
  await f.put(locPath, '{broken')
  await assert.rejects(f.sync(), { code: 'mod-studio/invalid-json' })
  await assert.rejects(f.get(journalPath), { code: 'ENOENT' })
})

test('generation conflicts defer all stale cleanup including ownership-only removals', async (t) => {
  const f = await fixture(t)
  f.context.files.set('Old.cs', 'old')
  f.context.loc.set('cards.json', new Map([['old', 'value']]))
  await f.sync()
  f.context.files.clear()
  f.context.loc.clear()
  f.context.skipped = [{ reason: 'duplicate-class' }]
  await f.sync()
  assert.equal(await f.get('Old.cs'), 'old')
  assert.equal(JSON.parse(await f.get(locPath)).old, 'value')
  assert.ok((await f.manifest()).files['Old.cs'])
})

test('interrupted stale deletion recovers only completed removals', async (t) => {
  const f = await fixture(t)
  f.context.files.set('A.cs', 'old')
  f.context.files.set('B.cs', 'old')
  f.context.loc.set('cards.json', new Map([['old', 'value']]))
  await f.sync()
  f.context.files.clear()
  f.context.loc.clear()
  failOnce(f, 'rm', (target) => target === path.join(f.root, 'B.cs'))
  await assert.rejects(f.sync(), /injected failure/)
  await f.context.recoverSyncJournal(f.root)
  const manifest = await f.manifest()
  assert.equal(Object.hasOwn(manifest.files, 'A.cs'), false)
  assert.ok(manifest.files['B.cs'])
  assert.ok(manifest.localization[locPath].old)
  await f.sync()
  await assert.rejects(f.get('B.cs'), { code: 'ENOENT' })
  assert.deepEqual(JSON.parse(await f.get(locPath)), {})
})

test('recovery manifest commit and journal cleanup failures are retryable', async (t) => {
  for (const failure of ['commit', 'cleanup']) {
    const f = await fixture(t)
    f.context.files.set('New.cs', 'new')
    failOnce(f, 'rename', (_, target) => target.endsWith('manifest.json'))
    await assert.rejects(f.sync(), /injected failure/)
    if (failure === 'commit') failOnce(f, 'rename', (_, target) => target.endsWith('manifest.json'))
    else failOnce(f, 'rm', (target) => target.endsWith('sync-journal.json'))
    await assert.rejects(f.context.recoverSyncJournal(f.root), /injected failure/)
    await f.context.recoverSyncJournal(f.root)
    assert.equal((await f.manifest()).files['New.cs'], f.context.hashOf('new'))
    assert.equal((await f.sync()).conflicts.length, 0)
  }
})

test('generated file conflicts retain ownership through update and stale cleanup', async (t) => {
  const f = await fixture(t)
  f.context.files.set('Generated.cs', 'generated')
  await f.sync()
  const baseline = (await f.manifest()).files['Generated.cs']
  await f.put('Generated.cs', 'user edit')
  assert.equal((await f.sync()).conflicts[0].reason, 'user-edited')
  assert.equal((await f.manifest()).files['Generated.cs'], baseline)
  f.context.files.clear()
  assert.equal((await f.sync()).conflicts[0].reason, 'stale-but-edited')
  assert.equal((await f.manifest()).files['Generated.cs'], baseline)
  await f.put('Generated.cs', 'generated')
  await f.sync()
  await assert.rejects(f.get('Generated.cs'), { code: 'ENOENT' })
  assert.equal(Object.hasOwn((await f.manifest()).files, 'Generated.cs'), false)
})

test('localization updates and deletes only unchanged owned keys', async (t) => {
  const f = await fixture(t)
  f.context.loc.set('cards.json', new Map([['owned', 'old'], ['stale', 'old'], ['clean', 'old']]))
  await f.sync()
  const baseline = JSON.stringify((await f.manifest()).localization[locPath].owned)
  await f.put(locPath, { owned: 'user edit', stale: 'user stale', clean: 'old', other: 'unowned' })
  f.context.loc.set('cards.json', new Map([['owned', 'new'], ['other', 'new'], ['added', 'new']]))
  assert.equal((await f.sync()).conflicts.length, 3)
  assert.deepEqual(JSON.parse(await f.get(locPath)), { owned: 'user edit', stale: 'user stale', clean: 'old', other: 'unowned', added: 'new' })
  assert.equal(JSON.stringify((await f.manifest()).localization[locPath].owned), baseline)
  f.context.loc.clear()
  await f.sync()
  assert.deepEqual(JSON.parse(await f.get(locPath)), { owned: 'user edit', stale: 'user stale', clean: 'old', other: 'unowned', added: 'new' })
  assert.equal(Object.keys((await f.manifest()).localization[locPath]).length, 4)
})

test('legacy localization arrays never authorize overwrites or deletions', async (t) => {
  const f = await fixture(t)
  await f.put(locPath, { owned: 'unknown baseline', stale: 'user text' })
  await f.saveManifest({ localization: { [locPath]: ['owned', 'stale'] } })
  f.context.loc.set('cards.json', new Map([['owned', 'new']]))
  assert.equal((await f.sync()).conflicts.length, 2)
  assert.equal((await f.manifest()).localization[locPath].owned, null)
  f.context.loc.clear()
  assert.equal((await f.sync()).conflicts.length, 2)
  assert.deepEqual(JSON.parse(await f.get(locPath)), { owned: 'unknown baseline', stale: 'user text' })
})

test('malformed and nonobject JSON abort before any code writes', async (t) => {
  for (const bad of ['{broken', '[]', 'null', '42']) {
    const f = await fixture(t)
    f.context.files.set('Generated.cs', 'new')
    f.context.loc.set('cards.json', new Map([['key', 'value']]))
    await f.put(locPath, bad)
    await assert.rejects(f.sync(), { code: 'mod-studio/invalid-json' })
    assert.equal(await f.get(locPath), bad)
    await assert.rejects(f.get('Generated.cs'), { code: 'ENOENT' })
    await f.put('.modstudio/manifest.json', bad)
    await assert.rejects(f.sync(), { code: 'mod-studio/invalid-json' })
    assert.equal(await f.get('.modstudio/manifest.json'), bad)
  }
})

test('stale code and localization traversal fail before touching outside files', async (t) => {
  for (const kind of ['files', 'localization']) {
    const f = await fixture(t)
    const outside = path.join(f.base, 'outside.json')
    const text = '{"owned":"outside"}'
    await fs.writeFile(outside, text)
    await f.saveManifest({ [kind]: { '../outside.json': kind === 'files' ? f.context.hashOf(text) : ['owned'] } })
    await assert.rejects(f.sync(), { code: 'mod-studio/outside-project' })
    assert.equal(await fs.readFile(outside, 'utf8'), text)
  }
})

test('stale junctions and manifest junctions cannot escape the project', async (t) => {
  const f = await fixture(t)
  await fs.writeFile(path.join(f.sourceRoot, 'owned.json'), '{"key":"source"}')
  await fs.symlink(f.sourceRoot, path.join(f.root, 'link'), process.platform === 'win32' ? 'junction' : 'dir')
  await f.saveManifest({ localization: { 'link/owned.json': ['key'] } })
  await assert.rejects(f.sync(), { code: 'mod-studio/outside-project' })
  assert.equal(await fs.readFile(path.join(f.sourceRoot, 'owned.json'), 'utf8'), '{"key":"source"}')
  const second = await fixture(t)
  await fs.symlink(second.sourceRoot, path.join(second.root, '.modstudio'), process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(second.sync(), { code: 'mod-studio/outside-project' })
})

test('missing files alone return null; other hash read errors propagate', async (t) => {
  const f = await fixture(t)
  assert.equal(await f.context.currentHash(path.join(f.root, 'missing')), null)
  await assert.rejects(f.context.currentHash(f.root))
})

test('deleted localization values are treated as user modifications', async (t) => {
  const f = await fixture(t)
  f.context.loc.set('cards.json', new Map([['key', 'value']]))
  await f.sync()
  await f.put(locPath, {})
  assert.equal((await f.sync()).conflicts[0].reason, 'user-edited')
  assert.deepEqual(JSON.parse(await f.get(locPath)), {})
  assert.ok((await f.manifest()).localization[locPath].key.hash)
})

// Migrating generated code out of Scripts/ModStudio/Generated leaves nothing
// behind: the emptied folder chain is removed, but user files still protect theirs.
test('retired generated paths prune their empty studio folders', async (t) => {
  const f = await fixture(t)
  f.context.files.set('Scripts/ModStudio/Generated/Cards/Old.cs', 'old')
  await f.sync()
  f.context.files.clear()
  f.context.files.set('Scripts/Cards/Old.cs', 'new')
  await f.sync()
  await assert.rejects(fs.stat(path.join(f.root, 'Scripts', 'ModStudio')), { code: 'ENOENT' })
  assert.equal(await f.get('Scripts/Cards/Old.cs'), 'new')
})

test('pruning stops at directories the user still fills', async (t) => {
  const f = await fixture(t)
  f.context.files.set('Scripts/ModStudio/Generated/Cards/Old.cs', 'old')
  await f.sync()
  await f.put('Scripts/ModStudio/Generated/notes.txt', 'keep me')
  f.context.files.clear()
  f.context.files.set('Scripts/Cards/Old.cs', 'new')
  await f.sync()
  assert.equal(await f.get('Scripts/ModStudio/Generated/notes.txt'), 'keep me')
  await assert.rejects(fs.stat(path.join(f.root, 'Scripts', 'ModStudio', 'Generated', 'Cards')), { code: 'ENOENT' })
  assert.equal(await f.get('Scripts/Cards/Old.cs'), 'new')
})
