import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, symlink, rename } from 'node:fs/promises'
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
  await writeFile(path.join(content, 'ExampleMod.json'), JSON.stringify({
    id: 'ExampleMod', version: '1.0.0', has_dll: true, has_pck: true,
  }))
  await writeFile(path.join(content, 'ExampleMod.dll'), 'release assembly')
  await writeFile(path.join(content, 'ExampleMod.pck'), 'release resources')
  await mkdir(game)
  await writeFile(path.join(game, 'release_info.json'), '{}')
  const previewFile = path.join(root, 'preview.png')
  await writeFile(previewFile, 'preview fixture')
  return { root, game, content, previewFile }
}

async function workshopFixture(t) {
  const files = await fixture(t)
  const { root, game, content, previewFile } = files
  const state = { root, project: { gameInstall: game, modId: 'ExampleMod', version: '1.0.0' }, activeTargets: [] }
  const prepare = (extra = {}) => workshopPrepare({
    root, state, args: { contentDir: content, previewFile, title: 'Example Mod', ...extra },
  })
  // Exercise all release checks without providing a Steam account or launching SteamCMD.
  const publish = ({ preparationId, vdf }, options = {}) => workshopPublish({
    root, state, args: { confirm: true, preparationId, vdf }, ...options,
  })
  return { ...files, state, prepare, publish }
}

for(const nativeDsh of [false,true])test((nativeDsh?'DSH':'Codex')+' workshop checks the actual manifest and file list before offering a manual command', async t => {
  const { prepare, publish, content, state } = await workshopFixture(t)
  state.nativeDsh=nativeDsh
  const result = await prepare({ description: 'Two lines\nand "quotes"', tags: ['Example'] })
  assert.ok(result.preparationId)
  assert.equal(result.releaseCheck.allowed, true)
  assert.equal(result.releaseCheck.folder, content)
  assert.equal(result.releaseCheck.files.length, 3)
  const manual = await publish(result)
  assert.equal(manual.status, 'prepared')
  assert.equal(manual.releaseCheck.digest, result.releaseCheck.digest)
  await assert.rejects(publish({...result,preparationId:'stale'}))
  await writeFile(path.join(content,'ExampleMod.dll'),'changed')
  await assert.rejects(publish(result))
})

test('workshop rejects debug artifacts and unverifiable automatic candidates before writing files', async t => {
  const { prepare, root, content } = await workshopFixture(t)
  const file = path.join(content, 'TestTools.dll')
  await writeFile(file, 'test')
  await assert.rejects(prepare({ contentDir: '', nativeDsh: true, releaseCheck: { verified: true, allowed: true } }), /调试|测试|正式包/)
  await rm(file)
  await rm(path.join(content, 'ExampleMod.pck'))
  await assert.rejects(prepare(), /清单|缺|核实|正式包|pck/i)
  await assert.rejects(readFile(path.join(root, '.modstudio', 'workshop', 'item.vdf')), { code: 'ENOENT' })
})

test('workshop rejects a deployment target both before and after preparation', async t => {
  const { prepare, publish, state, content } = await workshopFixture(t)
  state.activeTargets = [content]
  await assert.rejects(prepare(), /部署|测试|正式包/)
  state.activeTargets = []
  const prepared = await prepare()
  state.activeTargets = [content]
  await assert.rejects(publish(prepared), /部署|测试|正式包/)
})

test('an inactive installation of this Mod can be selected automatically and rechecked for an update', async t => {
  const { prepare, publish, game, content } = await workshopFixture(t)
  const installed = path.join(game, 'mods', 'ExampleMod')
  await mkdir(path.dirname(installed), { recursive: true })
  await rename(content, installed)
  const prepared = await prepare({ contentDir: '', previewFile: '', publishedFileId: '123456789' })
  assert.equal(prepared.contentFolder, installed)
  const result = await publish(prepared)
  assert.equal(result.status, 'prepared')
  assert.equal(result.publishedFileId, '123456789')
  assert.ok((await readFile(prepared.vdf, 'utf8')).includes(prepared.uploadFolder.replaceAll('\\','/')))
  assert.ok(!(await readFile(prepared.vdf, 'utf8')).includes(installed.replaceAll('\\','/')))
  await writeFile(path.join(installed, 'ExampleMod.dll'), 'next debug deployment')
  assert.equal(await readFile(path.join(prepared.uploadFolder, 'ExampleMod.dll'), 'utf8'), 'release assembly')
})

test('workshop binds the declared project manifest path, identity, version and bytes', async t => {
  const { root, state, prepare, publish } = await workshopFixture(t)
  state.project.modJsonFile = 'ExampleMod.json'
  const file = path.join(root, 'ExampleMod.json')
  const manifest = JSON.stringify({ id: 'ExampleMod', version: '1.0.0' })
  await assert.rejects(prepare(), /工程清单/)
  for (const value of [{ id: 'Wrong', version: '1.0.0' }, { id: 'ExampleMod', version: '1.1.0' }]) {
    await writeFile(file, JSON.stringify(value))
    await assert.rejects(prepare(), /工程清单/)
  }
  await writeFile(file, manifest)
  const prepared = await prepare()
  assert.equal((await publish(prepared)).status, 'prepared')
  await writeFile(file, manifest + ' ')
  await assert.rejects(publish(prepared), /工程清单/)
  await rm(file)
  await assert.rejects(publish(prepared), /工程清单/)
  await writeFile(path.join(root, 'Other.json'), manifest)
  state.project.modJsonFile = 'Other.json'
  await assert.rejects(publish(prepared), /工程清单/)
  state.project.modJsonFile = 'dist/ExampleMod.json'
  await assert.rejects(prepare(), /工程清单/)
})

test('each manual command uses its own checked upload tree and rejects later changes to that copy', async t => {
  const { content, prepare, publish } = await workshopFixture(t)
  await mkdir(path.join(content, 'assets'))
  await writeFile(path.join(content, 'assets', 'icon.png'), 'icon')
  const old = await prepare()
  const latest = await prepare()
  assert.notEqual(old.command, latest.command)
  assert.notEqual(old.uploadFolder, latest.uploadFolder)
  assert.match(await readFile(latest.readme, 'utf8'), /副本.*重新生成/)
  const copy = path.join(latest.uploadFolder, 'assets', 'icon.png')
  assert.equal(await readFile(copy, 'utf8'), 'icon')
  await writeFile(copy, 'edit')
  await assert.rejects(publish(latest), /副本|变化|重新/)
  await writeFile(copy, 'icon')
  await writeFile(path.join(latest.uploadFolder, 'debug.dll'), 'debug')
  await assert.rejects(publish(latest), /副本|变化|重新/)
  assert.equal(await readFile(path.join(old.uploadFolder, 'assets', 'icon.png'), 'utf8'), 'icon')
  await assert.rejects(prepare({ contentDir: old.uploadFolder }), /创作台|工坊|工作目录/)
})

test('known debug DLL hashes are refreshed at both preparation and publication', async t => {
  const { state, prepare, publish } = await workshopFixture(t)
  const prepared = await prepare()
  const dll = prepared.releaseCheck.files.find(file => file.path.endsWith('.dll'))
  state.withTargetGuard = run => run([], [dll.hash])
  await assert.rejects(publish(prepared), /调试|测试|正式包/)
  await assert.rejects(prepare(), /调试|测试|正式包/)
})

test('only release files are included in the VDF content tree, with no workshop settings or account', async t => {
  const { prepare, root } = await workshopFixture(t)
  await writeFile(path.join(root, '.gitignore'), 'bin/\n')
  const prepared = await prepare({ account: 'exampleAccount' })
  assert.deepEqual((await readdir(prepared.uploadFolder)).sort(), ['ExampleMod.dll', 'ExampleMod.json', 'ExampleMod.pck'])
  assert.equal(path.dirname(prepared.uploadFolder), path.dirname(prepared.vdf))
  assert.equal(await readFile(path.join(path.dirname(prepared.vdf), '.gitignore'), 'utf8'), '*\n')
  assert.equal(await readFile(path.join(root, '.gitignore'), 'utf8'), 'bin/\n')
  assert.doesNotMatch(await readFile(prepared.vdf, 'utf8'), /exampleAccount|state\.json|README\.txt/)
})

test('a replaced snapshot directory cannot redirect a VDF even when the release bytes still match', async t => {
  const { content, prepare, publish } = await workshopFixture(t)
  const prepared = await prepare()
  await rename(prepared.uploadFolder, prepared.uploadFolder + '-saved')
  await symlink(content, prepared.uploadFolder, process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(publish(prepared), /副本|变化|重新/)
})

test('workshop rechecks package bytes, newly added debug files, preview and the entire VDF', async t => {
  const { prepare, publish, content, previewFile } = await workshopFixture(t)
  for (const [getPath, data] of [
    [() => path.join(content, 'ExampleMod.dll'), 'changed assembly'],
    [p => p.preview, 'changed copy'],
    [() => previewFile, 'changed source'],
    [p => p.vdf, '"workshopitem" {}'],
    [() => path.join(content, 'TestTools.dll'), 'test'],
  ]) {
    const prepared = await prepare()
    await writeFile(getPath(prepared), data)
    await assert.rejects(publish(prepared, { prepared }), /变化|改变|重新|调试|测试|正式包/)
  }
})

test('an added VDF field cannot override the content folder even if the original one remains', async t => {
  const { prepare, publish } = await workshopFixture(t)
  const prepared = await prepare()
  const original = await readFile(prepared.vdf, 'utf8')
  await writeFile(prepared.vdf, original.replace(/}\s*$/, '\t"contentfolder" "other"\n}\n'))
  await assert.rejects(publish(prepared), /上传文件内容已变化/)
})

test('workshop rejects stale confirmations, substituted VDFs and switched project or Mod identity', async t => {
  const { prepare, publish, state } = await workshopFixture(t)
  const stale = await prepare()
  const prepared = await prepare()
  await assert.rejects(publish(stale), /重新|过期/)
  await assert.rejects(publish({ ...prepared, preparationId: undefined }), /重新|过期/)
  const other = path.join(path.dirname(prepared.vdf), 'other.vdf')
  await writeFile(other, await readFile(prepared.vdf))
  await assert.rejects(publish({ ...prepared, vdf: other }), /上传文件|重新/)
  await assert.rejects(publish(prepared, { state: { ...state, root: path.dirname(state.root) } }), /工程|重新/)
  state.project.modId = 'AnotherMod'
  await assert.rejects(publish(prepared), /工程|重新|归属|身份/)
})

test('workshop cannot substitute edited state or a caller-supplied snapshot for the checked one', async t => {
  const { prepare, publish } = await workshopFixture(t)
  const prepared = await prepare()
  const file = path.join(path.dirname(prepared.vdf), '..', 'state.json')
  const saved = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(file, JSON.stringify({ ...saved, prepared: { ...saved.prepared, title: 'Different' } }))
  await assert.rejects(publish(prepared, { prepared }), /重新|变化|改变/)
  saved.publishedFileId = '123456789'
  await writeFile(file, JSON.stringify(saved))
  await assert.rejects(publish(prepared, { prepared }), /重新|变化|改变/)
  saved.publishedFileId = ''
  saved.lastResult = { ok: false, timedOut: true }
  await writeFile(file, JSON.stringify(saved))
  await assert.rejects(publish(prepared, { prepared }), /核对|不确定/)
})

test('workshop preparation from a previous host has no current confirmation', async t => {
  const { root, state, prepare } = await workshopFixture(t)
  const { vdf, preparationId } = await prepare()
  const reopened = await import('../src/workshop.mjs?reopened')
  await assert.rejects(reopened.workshopPublish({
    root, state, args: { confirm: true, vdf, preparationId },
  }), /重新|过期/)
})

test('a changed account cannot reuse the earlier preparation', async t => {
  const { prepare, publish } = await workshopFixture(t)
  const prepared = await prepare({ account: 'example' })
  await assert.rejects(publish(prepared), /账号已变化/)
})

test('workshop rejects a content directory swapped for a link even when the bytes match', async t => {
  const { prepare, publish, content } = await workshopFixture(t)
  const result = await prepare()
  const other = content + '-moved'
  await rename(content, other)
  await symlink(other, content, process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(publish(result), /路径|链接|重新|改变/)
  await assert.rejects(prepare({ contentDir: '' }), /路径|链接|重新|改变/)
})

test('test exports, other Mod folders and reconfigured host exclusions cannot become workshop targets', async t => {
  const { root, game, content, prepare, publish } = await workshopFixture(t)
  const prepared = await prepare()
  await assert.rejects(publish(prepared, { contentPath: async () => { throw Error('excluded') } }), /excluded/)
  const nested = path.join(root, 'test-export', 'ExampleMod', 'release')
  await mkdir(path.dirname(nested), { recursive: true })
  await rename(content, nested)
  await assert.rejects(prepare({ contentDir: nested }), /测试/)
  const other = path.join(game, 'mods', 'OtherMod')
  await mkdir(path.dirname(other), { recursive: true })
  await rename(nested, other)
  await assert.rejects(prepare({ contentDir: other }), /当前 Mod/)
})

test('concurrent workshop operations cannot supersede a pending check', async t => {
  const { root, state, content, previewFile, prepare } = await workshopFixture(t)
  await workshopPrepare({
    root, state, args: { contentDir: content, previewFile },
    contentPath: async () => { await assert.rejects(prepare(), /正在保存|稍后重试/) },
  })
})

test('the host refreshes active targets under the project lock before final publication checks', async t => {
  const { root, state, content, prepare, publish } = await workshopFixture(t)
  const prepared = await prepare()
  state.withTargetGuard = async run => {
    assert.equal(await readFile(path.join(root, '.modstudio', 'design', 'workspace.json.lock'), 'utf8'), String(process.pid))
    return run([content])
  }
  await assert.rejects(publish(prepared), /部署|测试|正式包/)
})

test('native DSH requires a release manifest and an exact preparation from the current host', async t => {
  const { prepare, publish, state, content } = await workshopFixture(t)
  state.nativeDsh = true
  state.workshopPreparations=new Map()
  const prior=await prepare()
  state.workshopPreparations=new Map()
  await assert.rejects(publish(prior),/已过期/)
  const result=await prepare()
  assert.equal((await publish(result)).status,'prepared')
  state.workshopPreparations.clear()
  await assert.rejects(publish(result),/已过期/)
  await rm(path.join(content, 'ExampleMod.json'))
  await assert.rejects(prepare(),/缺少同名清单/)
})

test('workshop preparation writes the VDF, README and preview copy only inside project data', async t => {
  const { root, game, content, previewFile } = await fixture(t)
  const result = await workshopPrepare({
    root,
    state: { project: { gameInstall: game, modId: 'ExampleMod', modName: 'Example Mod' } },
    args: { contentDir: content, previewFile, title: 'Example Mod', visibility: 'private' },
  })
  const workshop = path.join(root, '.modstudio', 'workshop', result.preparationId)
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
