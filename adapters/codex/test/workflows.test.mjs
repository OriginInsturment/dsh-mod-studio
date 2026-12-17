import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile, symlink } from 'node:fs/promises'
import path from 'node:path'
import { createHost } from '../src/host.mjs'

import { workflowFixture } from './fixtures.mjs'

async function createFixture() {
  const f = await workflowFixture()
  const gameInstall = path.join(f.home, 'Game')
  const gameData = path.join(gameInstall, 'data_sts2_windows_x86_64')
  await mkdir(gameData, { recursive: true })
  await writeFile(path.join(gameData, 'sts2.dll'), '')
  const parentDir = path.join(f.home, 'ExternalMods')
  await mkdir(parentDir)
  return { ...f, input: { parentDir, modId: 'OutsideMod', folderName: '外部工程', library: 'none', gameInstall } }
}

for (const api of ['panel','agent']) test(api + ': external create, scan, reload and create without switching', async () => {
  const { host, input, config, load } = await createFixture()
  const create = async args => api === 'panel'
    ? (await host.dispatch('create-project', args)).body
    : (await host.agent({ action: 'create', ...args })).data
  const root = path.join(input.parentDir, input.folderName)
  if (api === 'panel') await mkdir(root)
  const created = await create({ ...input })
  assert.equal(created.opened, true, JSON.stringify(created.error))
  assert.equal(created.root, root)
  assert.equal((await host.dispatch('scan', { projectRoot: root })).body.ok, true)
  const only = await create({ ...input, modId:'SecondMod', folderName:'  ', openAfterCreate:false })
  assert.equal(only.opened, false)
  assert.equal(only.root, path.join(input.parentDir, 'SecondMod'))
  for (const instance of [host, await createHost(config, load)]) {
    const current = (await instance.dispatch('state')).body
    assert.equal(current.root, root)
    assert.equal(current.project.modId, input.modId)
    assert.ok((await instance.dispatch('recent-list')).body.recent.some(r=>r.root===root && r.available))
  }
  await assert.rejects(host.dispatch('read-doc', {projectRoot:root,path:'../SecondMod/README.md'}), /workspace|selected project/i)
})

test('external creation keeps reserved paths, links and occupied targets untouched', async () => {
  const { input, config, load, workspace, home } = await createFixture()
  const excluded = path.join(input.parentDir,'Blocked')
  const guarded = await createHost({ ...config, excludedRoots:[excluded] }, load)
  const create = overrides => guarded.dispatch('create-project', {...input, ...overrides})
  await assert.rejects(create({ parentDir: 'relative' }), /absolute/)
  await assert.rejects(create({ parentDir:workspace, folderName:'data' }), /数据/)
  await assert.rejects(create({ parentDir:config.data }), /studio data/)
  await assert.rejects(create({ folderName:'Blocked' }), /excluded/)
  await assert.rejects(create({ modId:'Blocked', folderName:'  ' }), /excluded/)
  await assert.rejects(create({ folderName:'../Sibling' }), /单层/)
  const occupied = path.join(input.parentDir, 'Busy')
  await mkdir(occupied)
  const file = path.join(occupied, 'keep.txt')
  await writeFile(file,'unchanged')
  await assert.rejects(create({ folderName:'Busy' }), /非空/)
  assert.equal(await readFile(file,'utf8'),'unchanged')
  const sibling = path.join(home, 'Sibling')
  await mkdir(sibling)
  await symlink(sibling, path.join(input.parentDir,'Linked'), 'junction')
  await assert.rejects(create({ folderName:'Linked' }), /链接/)
})

for (const library of ['base', 'ritsu']) test(library + ': external project → draft → preview → explicit sync → restore and conflict', async () => {
  const { host, project, config, load } = await workflowFixture(library, true)
  const design = '## 卡牌\n### CodexStrike\n- 类名：CodexStrike\n- 类型：攻击\n- 费用：1\n- 目标：任意敌人\n- 效果：造成 9 点伤害。\n'
  const parsed = await host.agent({ action: 'parse', text: design })
  assert.equal(parsed.data.stats.cards, 1)
  await host.agent({ action: 'import', text: design })
  assert.equal((await host.agent({ action: 'drafts' })).data.drafts.cards.length, 0)
  await host.agent({ action: 'import', text: design, write: true })
  assert.equal((await host.agent({ action: 'drafts' })).data.drafts.cards[0].damage, 9)
  const preview = await host.agent({ action: 'preview' })
  const card = preview.data.files.find(file => file.path.endsWith('CodexStrike.cs'))
  assert.ok(card, JSON.stringify(preview.data.diagnostics))
  assert.match(card.content, library === 'base' ? /CustomCardModel/ : /ModCardTemplate/)
  assert.equal((await host.agent({ action: 'sync' })).data.dryRun, true)
  const synced = await host.agent({ action: 'sync', write: true })
  assert.equal(synced.data.dryRun, false)
  const target = path.join(project, card.path)
  assert.match(await readFile(target, 'utf8'), /class CodexStrike/)
  const restored = await createHost(config, load)
  assert.equal((await restored.agent({ action: 'drafts' })).data.drafts.cards[0].damage, 9)
  await writeFile(target, (await readFile(target, 'utf8')) + '\n// user edit\n')
  const conflicted = await restored.agent({ action: 'sync', write: true })
  assert.ok(conflicted.data.report.conflicts.length > 0)
  assert.match(await readFile(target, 'utf8'), /user edit/)
  const stale = await restored.dispatch('save-drafts', { projectRoot: project + '-old', drafts: {} })
  assert.equal(stale.status, 409)
})

test('external project documents and images work without allowing sibling paths or junction escapes', async () => {
  const { host, home, project } = await workflowFixture('ritsu', true)
  const design = '## 卡牌\n### ExternalCard\n- 类型：攻击\n- 费用：1\n- 效果：造成 6 点伤害。'
  await writeFile(path.join(project, 'Design.md'), design)
  const doc = await host.dispatch('read-doc', { projectRoot: project, path: 'Design.md' })
  assert.equal(doc.body.text, design)
  assert.equal((await host.agent({ action: 'parse', path: 'Design.md' })).data.stats.cards, 1)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  await writeFile(path.join(project, 'preview.png'), png)
  assert.match((await host.image('asset', 'preview.png', project)).url, /^data:image\/png;base64,/)
  const outside = path.join(home, 'Outside')
  await mkdir(outside)
  const sibling = path.join(outside, 'Sibling.md')
  await writeFile(sibling, design)
  // 1.1.2 external references are explicit user picks: an absolute document path
  // outside the project is readable, while project-relative reads stay confined.
  const external = await host.dispatch('read-external-doc', { path: sibling })
  assert.equal(external.body.text, design)
  await writeFile(path.join(outside, 'binary.exe'), 'not a document')
  await assert.rejects(host.dispatch('read-external-doc', { path: path.join(outside, 'binary.exe') }), /Markdown|DOCX|文本/)
  await symlink(outside, path.join(project, 'Linked'), process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(host.dispatch('read-doc', { projectRoot: project, path: 'Linked/Sibling.md' }), /workspace|selected project/i)
  await assert.rejects(host.image('asset', '../Outside/Sibling.md', project), /workspace|project/i)
})

test('external document reading requires an explicit absolute path', async () => {
  const { home, project, config, load } = await workflowFixture('ritsu', true)
  const excluded = path.join(home, 'ExcludedCwd')
  await mkdir(excluded)
  await writeFile(path.join(project, 'Design.md'), 'Selected project document')
  await writeFile(path.join(excluded, 'Design.md'), 'Excluded cwd document')
  const guarded = await createHost({ ...config, excludedRoots: [excluded] }, load)
  for (const target of [path.join(excluded,'Design.md'),path.join(config.data,'source-area.json')]) {
    await assert.rejects(guarded.dispatch('read-external-doc',{path:target}),/excluded|studio data/i)
    await assert.rejects(guarded.dispatch('save-concept',{kind:'logic',projectRoot:project,path:target,external:true}),/excluded|studio data/i)
  }
  const previousCwd = process.cwd()
  try {
    process.chdir(excluded)
    const reply = await guarded.dispatch('read-external-doc', { path: path.join(project, 'Design.md') })
    assert.equal(reply.body.text, 'Selected project document')
    await assert.rejects(guarded.dispatch('read-external-doc', { path: 'Design.md' }), /绝对路径/)
  } finally { process.chdir(previousCwd) }
})

test('upstream mechanism skeleton is scoped, previewed, explicitly confirmed, and never overwrites', async () => {
  const { host, project } = await workflowFixture('ritsu', true)
  const input = {
    projectRoot: project,
    mechanism: {
      name: '计时器',
      fields: [{ name: 'Ticks', type: 'int' }],
      methods: [{ name: 'Advance', parameters: 'int elapsed', returnType: 'void' }],
    },
    className: 'TimerMechanism',
    directory: 'Scripts/Mechanisms',
  }

  const stale = await host.dispatch('mechanism-plan', { ...input, projectRoot: project + '-stale' })
  assert.equal(stale.status, 409)

  const plan = await host.dispatch('mechanism-plan', input)
  assert.equal(plan.status, 200, JSON.stringify(plan.body.error))
  assert.equal(plan.body.exists, false)
  assert.match(plan.body.content, /NotImplementedException/)
  const target = path.join(project, plan.body.path)

  const unconfirmed = await host.dispatch('mechanism-write', input)
  assert.equal(unconfirmed.status, 400)
  await assert.rejects(readFile(target), { code: 'ENOENT' })

  const written = await host.dispatch('mechanism-write', { ...input, confirm: true })
  assert.equal(written.status, 200, JSON.stringify(written.body.error))
  const content = await readFile(target, 'utf8')
  assert.match(content, /class TimerMechanism/)
  assert.match(content, /NotImplementedException/)

  const duplicate = await host.dispatch('mechanism-write', { ...input, confirm: true })
  assert.equal(duplicate.status, 400)
  assert.equal(await readFile(target, 'utf8'), content)
})

test('settings require the rendered project identity and cannot alter a switched project', async () => {
  const { host, project, workspace } = await workflowFixture('ritsu')
  const other = path.join(workspace, 'OtherMod')
  await mkdir(other)
  await writeFile(path.join(other, 'project.godot'), 'config_version=5\n')
  await writeFile(path.join(other, 'OtherMod.csproj'), '<Project><PropertyGroup><RootNamespace>OtherMod</RootNamespace></PropertyGroup></Project>')
  await writeFile(path.join(other, 'OtherMod.json'), '{"id":"OtherMod","dependencies":[{"id":"STS2-RitsuLib"}]}')
  await host.agent({ action: 'open', project: other })
  const missing = await host.dispatch('project-settings', { library: 'base' })
  assert.equal(missing.status, 409)
  const stale = await host.dispatch('project-settings', { projectRoot: project, library: 'base' })
  assert.equal(stale.status, 409)
  assert.equal((await host.agent({ action: 'status' })).data.project.library, 'ritsu')
})

test('relocate offline external project checks identity and replaces only the matching recent record',async()=>{
  const {host,project,home,config,load}=await workflowFixture('base',true)
  const {rename}=await import('node:fs/promises')
  const root=path.join(home,'Moved')
  await rename(project,root)
  const reopened=await createHost(config,load)
  const recent=async()=>(await reopened.dispatch('recent-list')).body.recent
  assert.equal((await recent())[0].available,false)
  const move=()=>reopened.dispatch('set-project',{root,relocateFrom:project})
  const manifest=path.join(root,'ExampleMod.json')
  const bytes=await readFile(manifest)
  await writeFile(manifest,'{"id":"OtherMod","name":"Other"}')
  await assert.rejects(move(),/Mod ID/)
  assert.equal((await recent())[0].root,project)
  await writeFile(manifest,bytes)
  await writeFile(path.join(root,'Second.csproj'),'<Project/>')
  await assert.rejects(move(),/多个候选/)
  await rename(path.join(root,'Second.csproj'),path.join(home,'Second.csproj'))
  assert.equal((await move()).body.root,root)
  assert.deepEqual((await recent()).map(x=>x.root),[root])
  assert.equal((await (await createHost(config,load)).dispatch('state')).body.root,root)
})

test('external project replacement at a remembered path does not silently take over on restart',async()=>{
  const {project,config,load}=await workflowFixture('base',true)
  await writeFile(path.join(project,'ExampleMod.json'),'{"id":"Replaced","name":"Other"}')
  const host=await createHost(config,load)
  assert.equal((await host.dispatch('state')).body.root,null)
  const [old]=(await host.dispatch('recent-list')).body.recent
  assert.equal(old.available,false)
  assert.equal(old.modId,'ExampleMod')
  await assert.rejects(host.dispatch('set-project',{root:project}),/Mod ID/)
  await assert.rejects(host.agent({action:'open',project}),/Mod ID/)
})

test('create-only projects cannot evict the active identity',async()=>{
  const {host,input,project}=await createFixture()
  for(let i=0;i<6;i++){
    const result=await host.dispatch('create-project',{...input,modId:'Extra'+i,folderName:'Extra'+i,openAfterCreate:false})
    assert.equal(result.body.opened,false)
  }
  const recent=(await host.dispatch('recent-list')).body.recent
  assert.equal(recent.length,5)
  assert.ok(recent.some(x=>x.root===project&&x.modId==='ExampleMod'))
})
