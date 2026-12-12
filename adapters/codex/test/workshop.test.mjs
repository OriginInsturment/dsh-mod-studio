import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { workshopPrepare, workshopPublish } from '../src/workshop.mjs'
import { workshopDraftReducer } from '../src/shell/release.mjs'

async function fixture(t) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'studio-workshop-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const root = path.join(home, 'project')
  const game = path.join(home, 'game')
  const content = path.join(root, 'dist')
  await mkdir(content, { recursive: true })
  await mkdir(game)
  await writeFile(path.join(game, 'release_info.json'), '{}')
  const previewFile = path.join(root, 'preview.png')
  await writeFile(previewFile, 'preview fixture')
  return { root, game, content, previewFile }
}

test('workshop preparation writes the VDF, README and preview copy only inside project data', async t => {
  const { root, game, content, previewFile } = await fixture(t)
  const result = await workshopPrepare({
    root,
    state: { project: { gameInstall: game, modId: 'ExampleMod', modName: 'Example Mod' } },
    args: { contentDir: content, previewFile, title: 'Example Mod', visibility: 'private' },
  })
  const workshop = path.join(root, '.modstudio', 'workshop')
  assert.deepEqual(result.files.map(file => path.dirname(file)), [workshop, workshop, workshop])
  assert.match(await readFile(result.vdf, 'utf8'), /"visibility"\s+"2"/)
  assert.equal(await readFile(result.preview, 'utf8'), 'preview fixture')
  assert.ok((await readFile(result.readme, 'utf8')).includes('SteamCMD'))
})

test('workshop publishing rejects a missing explicit confirmation before launching SteamCMD', async t => {
  const { root } = await fixture(t)
  await assert.rejects(
    workshopPublish({ root, state: { project: {} }, args: {} }),
    /先生成上传文件并确认发布内容/,
  )
})

test('editing workshop fields invalidates prepared upload and pending confirmation', () => {
  const state = {
    form: { title: 'Old title', account: 'tester' },
    prepared: { vdf: 'old-item.vdf' },
    result: { status: 'published' },
    armed: true,
  }
  const next = workshopDraftReducer(state, { type: 'edit', fields: { title: 'New title' } })
  assert.deepEqual(next.form, { title: 'New title', account: 'tester' })
  assert.equal(next.prepared, null)
  assert.equal(next.result, null)
  assert.equal(next.armed, false)
})

test('starting a new workshop preparation invalidates the previous prepared upload', () => {
  const state = {
    form: { title: 'Same title' },
    prepared: { vdf: 'old-item.vdf' },
    result: { status: 'published' },
    armed: true,
  }
  const next = workshopDraftReducer(state, { type: 'preparing' })
  assert.deepEqual(next.form, state.form)
  assert.equal(next.prepared, null)
  assert.equal(next.result, null)
  assert.equal(next.armed, false)
})

test('a successful first publish invalidates its VDF and carries the new item ID forward', () => {
  const state = {
    form: { title: 'Example Mod', publishedFileId: '' },
    prepared: { vdf: 'item.vdf' },
    result: null,
    armed: false,
  }
  const next = workshopDraftReducer(state, {
    type: 'result',
    value: { status: 'published', publishedFileId: '123456789' },
  })
  assert.equal(next.prepared, null)
  assert.equal(next.form.publishedFileId, '123456789')
  assert.equal(next.result.status, 'published')
})

test('a successful publish without a returned ID still invalidates its VDF', () => {
  const state = {
    form: { title: 'Example Mod', publishedFileId: '' },
    prepared: { vdf: 'item.vdf' },
    result: null,
    armed: false,
  }
  const next = workshopDraftReducer(state, { type: 'result', value: { status: 'published' } })
  assert.equal(next.prepared, null)
  assert.equal(next.outcomeUncertain, true)
})

test('uncertain publish outcomes invalidate prepared files and require reconciliation', () => {
  const state = {
    form: { title: 'Example Mod', publishedFileId: '' },
    prepared: { vdf: 'item.vdf' },
    result: null,
    armed: true,
    outcomeUncertain: false,
    outcomeConfirmed: false,
  }
  const next = workshopDraftReducer(state, { type: 'result', value: { status: 'timeout' } })
  assert.equal(next.prepared, null)
  assert.equal(next.armed, false)
  assert.equal(next.outcomeUncertain, true)
  assert.equal(next.outcomeConfirmed, false)
})

test('workshop preparation refuses an unconfirmed retry after an uncertain publish', async t => {
  const { root, game, content, previewFile } = await fixture(t)
  const stateFile = path.join(root, '.modstudio', 'workshop', 'state.json')
  await mkdir(path.dirname(stateFile), { recursive: true })
  await writeFile(stateFile, JSON.stringify({ lastResult: { ok: false, timedOut: true } }))
  const args = { contentDir: content, previewFile, title: 'Example Mod' }
  const input = { root, state: { project: { gameInstall: game, modId: 'ExampleMod' } }, args }
  await assert.rejects(workshopPrepare(input), /核对.*工坊|已发布 ID/)
  await assert.rejects(readFile(path.join(root, '.modstudio', 'workshop', 'item.vdf')), { code: 'ENOENT' })
})

test('workshop preparation records explicit reconciliation before retrying without an ID', async t => {
  const { root, game, content, previewFile } = await fixture(t)
  const stateFile = path.join(root, '.modstudio', 'workshop', 'state.json')
  await mkdir(path.dirname(stateFile), { recursive: true })
  await writeFile(stateFile, JSON.stringify({ lastResult: { ok: false, code: null, timedOut: true } }))
  await workshopPrepare({
    root,
    state: { project: { gameInstall: game, modId: 'ExampleMod' } },
    args: { contentDir: content, previewFile, title: 'Example Mod', confirmNoExistingItem: true },
  })
  const saved = JSON.parse(await readFile(stateFile, 'utf8'))
  assert.equal(saved.lastResult.reconciled, true)
})

test('a known published ID permits safe preparation of an update after an uncertain result', async t => {
  const { root, game, content, previewFile } = await fixture(t)
  const stateFile = path.join(root, '.modstudio', 'workshop', 'state.json')
  await mkdir(path.dirname(stateFile), { recursive: true })
  await writeFile(stateFile, JSON.stringify({ lastResult: { ok: false, timedOut: true } }))
  const result = await workshopPrepare({
    root,
    state: { project: { gameInstall: game, modId: 'ExampleMod' } },
    args: { contentDir: content, previewFile, title: 'Example Mod', publishedFileId: '123456789' },
  })
  assert.match(await readFile(result.vdf, 'utf8'), /"publishedfileid"\s+"123456789"/)
  const saved = JSON.parse(await readFile(stateFile, 'utf8'))
  assert.equal(saved.lastResult.reconciled, true)
})

test('explicitly clearing an old published ID does not reuse it during reconciliation', async t => {
  const { root, game, content, previewFile } = await fixture(t)
  const stateFile = path.join(root, '.modstudio', 'workshop', 'state.json')
  await mkdir(path.dirname(stateFile), { recursive: true })
  await writeFile(stateFile, JSON.stringify({ publishedFileId: '987654321', lastResult: { ok: false, timedOut: true } }))
  const result = await workshopPrepare({
    root,
    state: { project: { gameInstall: game, modId: 'ExampleMod' } },
    args: { contentDir: content, previewFile, title: 'Example Mod', publishedFileId: '', confirmNoExistingItem: true },
  })
  assert.doesNotMatch(await readFile(result.vdf, 'utf8'), /"publishedfileid"/)
  const saved = JSON.parse(await readFile(stateFile, 'utf8'))
  assert.equal(saved.publishedFileId, '')
  assert.equal(saved.lastResult.reconciled, true)
})

test('workshop preparation rejects a published ID combined with no-item confirmation', async t => {
  const { root, game, content, previewFile } = await fixture(t)
  await assert.rejects(workshopPrepare({
    root,
    state: { project: { gameInstall: game, modId: 'ExampleMod' } },
    args: { contentDir: content, previewFile, title: 'Example Mod', publishedFileId: '123456789', confirmNoExistingItem: true },
  }), /不能同时|互相矛盾/)
})
