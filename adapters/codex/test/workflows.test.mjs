import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHost } from '../src/host.mjs'

export async function workflowFixture(library = 'ritsu') {
  const home = await mkdtemp(path.join(os.tmpdir(), 'studio-workflow-'))
  const workspace = path.join(home, 'workspace')
  const project = path.join(workspace, 'ExampleMod')
  const source = path.join(home, 'GameSource')
  await mkdir(path.join(project, 'Scripts'), { recursive: true })
  await mkdir(source)
  await writeFile(path.join(source, 'project.godot'), 'config_version=5\n')
  await writeFile(path.join(project, 'project.godot'), 'config_version=5\n')
  await writeFile(path.join(project, 'ExampleMod.csproj'), '<Project Sdk="Godot.NET.Sdk/4.5.1"><PropertyGroup><TargetFramework>net9.0</TargetFramework><RootNamespace>ExampleMod.Scripts</RootNamespace></PropertyGroup><ItemGroup><PackageReference Include="' + (library === 'base' ? 'Alchyr.Sts2.BaseLib' : 'STS2.RitsuLib') + '" Version="1.0.0" /></ItemGroup></Project>')
  await writeFile(path.join(project, 'ExampleMod.json'), JSON.stringify({ id: 'ExampleMod', name: 'Example', dependencies: [{ id: library === 'base' ? 'BaseLib' : 'STS2-RitsuLib' }] }))
  const config = { workspace, data: path.join(workspace, 'data') }
  const load = () => import(new URL('../../../index.js?workflow=' + crypto.randomUUID(), import.meta.url))
  const host = await createHost(config, load)
  assert.equal((await host.dispatch('source-configure', { path: source })).body.ok, true)
  await host.agent({ action: 'open', project })
  return { home, workspace, project, source, config, load, host }
}

for (const library of ['base', 'ritsu']) test(library + ': design → draft → preview → explicit sync → restore and conflict', async () => {
  const { host, project, config, load } = await workflowFixture(library)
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
