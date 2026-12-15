import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { stat, link, utimes, cp, mkdtemp, readFile, mkdir, writeFile, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { verifyPin, versions } from '../../../shared/checks.mjs'

test('isolated package build preserves local install output and starts with its declared workspace', async t => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const packageInfo = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
  const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'))
  const branding = await readFile(path.join(root, 'src/branding.mjs'), 'utf8')
  const sourcePlugin = JSON.parse(await readFile(path.join(root, 'plugin.json'), 'utf8'))
  assert.equal(packageInfo.version, versions.codex)
  assert.equal(lock.version, packageInfo.version)
  assert.equal(lock.packages[''].version, packageInfo.version)
  assert.equal(sourcePlugin.version, packageInfo.version)
  const brandingVersion = /^export const studioVersion = '([^']+)'/m.exec(branding)?.[1]
  assert.equal(brandingVersion, packageInfo.version)
  const tempRoot = process.env.STUDIO_TEST_TMP || os.tmpdir()
  await mkdir(tempRoot, { recursive: true })
  const home = await mkdtemp(path.join(tempRoot, 'studio-package-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const outputRoot = path.join(home, 'test-marketplace')
  await mkdir(path.join(outputRoot, 'plugin/assets'), { recursive: true })
  await writeFile(path.join(outputRoot, 'plugin/assets/cards.png'), 'obsolete color icon')
  const localManifest = path.join(root, 'dist/plugin/mcp.json')
  const before = await readFile(localManifest, 'utf8').catch(error => { if (error.code !== 'ENOENT') throw error; return null })
  await promisify(execFile)(process.execPath, ['build.mjs', '--out-dir', outputRoot, '--workspace', home], { cwd: root })
  const after = await readFile(localManifest, 'utf8').catch(error => { if (error.code !== 'ENOENT') throw error; return null })
  assert.equal(after, before, 'Tests must not overwrite the local installation candidate')
  const installed = path.join(home, 'installed')
  await cp(path.join(outputRoot, 'plugin'), installed, { recursive: true })
  const desktopServer=await readFile(path.join(installed,'server.mjs'),'utf8')
  assert.ok(desktopServer.includes('creation_studio_ai_task'))
  assert.ok(desktopServer.includes('--ephemeral')&&desktopServer.includes('--output-schema'))
  assert.ok(desktopServer.includes('account/rateLimits/read'))
  assert.doesNotMatch(desktopServer,/thread\/(?:resume|start)|turn\/start/,'CLI usage checks must not launch or attach to chats')
  const manifest = JSON.parse(await readFile(path.join(installed, 'mcp.json'), 'utf8'))
  // Codex's portable plugin loader rejects the whole file without this schema.
  assert.equal(manifest.$schema, 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json')
  assert.equal(manifest.mcpServers['creation-studio'].command, 'node')
  const source = JSON.parse(await readFile(path.join(installed, 'upstream.json'), 'utf8'))
  assert.deepEqual(source, verifyPin())
  assert.deepEqual(Object.keys(source.files).sort(), ['client.js', 'design.js', 'docx.js', 'index.js', 'scaffold.js', 'semantic.js'])
  const upstreamRoot = path.resolve(root, '../..')
  for (const [file, expected] of Object.entries(source.files)) {
    const content = (await readFile(path.join(upstreamRoot, file), 'utf8')).replace(/\r\n/g, '\n')
    assert.equal(createHash('sha256').update(content).digest('hex'), expected, `Incorrect upstream pin for ${file}`)
  }
  const plugin = JSON.parse(await readFile(path.join(installed, 'plugin.json'), 'utf8'))
  assert.equal(plugin.version, versions.codex)
  const iconPath = plugin.extensions['com.openai'].interface.composerIcon
  assert.match(iconPath, /\.svg$/, 'Keep a single lightweight icon for the monochrome sidebar')
  assert.match(await readFile(path.join(installed, iconPath), 'utf8'), /<svg\b/)
  await assert.rejects(readFile(path.join(installed, 'assets/cards.png')), { code: 'ENOENT' })
  const client = new Client({ name: 'packaged-studio-test', version: '1.0.0' })
  const declaration = manifest.mcpServers['creation-studio']
  const expand = value => value.replaceAll('${PLUGIN_ROOT}', installed)
  const environment = { ...process.env, DSH_HOME: path.join(home, 'unused-dsh') }
  delete environment.STUDIO_WORKSPACE
  delete environment.STUDIO_DATA
  delete environment.STUDIO_CODEX_CONFIG
  const transport = new StdioClientTransport({ command: process.execPath, args: declaration.args.map(expand), cwd: expand(declaration.cwd), env: environment, stderr: 'pipe' })
  try {
    await client.connect(transport)
    assert.equal(client.getServerVersion().version, versions.codex)
    assert.equal(client.getServerVersion().icons[0].mimeType, 'image/svg+xml')
    assert.match(client.getServerVersion().icons[0].src, /^data:image\/svg\+xml;base64,/)
    const state = await client.callTool({ name: 'mod_studio', arguments: { action: 'status' } })
    assert.equal(state.structuredContent.data.project, null)
    const knowledge = await client.callTool({ name: 'mod_studio', arguments: { action: 'knowledge', topic: 'basics' } })
    assert.ok(knowledge.structuredContent.data.text.length > 100)
    const topicText = async topic => (await client.callTool({ name: 'mod_studio', arguments: { action: 'knowledge', topic } })).structuredContent.data.text
    const catalog = await topicText('sts2-index')
    assert.ok(catalog.includes('STS2 Mod 基本知识库'), 'missing tutorial index')
    const ids = new Set([...catalog.matchAll(/\((sts2-t\d{3})\.md\)/g)].map(match => match[1]))
    assert.equal(ids.size, 83)
    for (const id of ids) {
      const text = await topicText(id)
      assert.ok(text.includes('## 应怎样验证') && text.includes('固定源文档'), id)
      for (const link of text.matchAll(/\]\((?!https?:)([^)]+)\)/g)) {
        assert.ok(ids.has(link[1].replace(/\.md$/, '')) || ['sts2-index.md', 'sts2-guide.md'].includes(link[1]), link[1])
      }
    }
    assert.ok((await topicText('sts2-t072')).includes('CombatId'))
    assert.ok((await topicText('sts2-t073')).includes('TEST_CARD_TEST_CARD'))
    assert.ok((await topicText('sts2-guide')).includes('常用词解释'))
    assert.equal(await topicText('../sts2-t072'), knowledge.structuredContent.data.text)
    const openTool = (await client.listTools()).tools.find(tool => tool.name === 'open_creation_studio')
    assert.equal(openTool._meta.ui.resourceUri, 'ui://dsh-mod-studio/v'+versions.codex+'/panel.html')
    const page = (await client.readResource({ uri: openTool._meta.ui.resourceUri })).contents[0].text
    assert.ok(page.includes('StudioDirectoryPanel'))
    assert.ok(page.includes('sts2-index') && page.includes('sts2-t073'))
    assert.ok(!page.includes('window.__ModuleLoader__'))
    const project = path.join(home, 'DefaultNamespaceProject')
    const gameSource = path.join(home, 'GameSource')
    await mkdir(project)
    await mkdir(gameSource)
    await writeFile(path.join(project,'DefaultNamespaceProject.json'),JSON.stringify({id:'DefaultNamespaceProject',dependencies:[{id:'STS2-RitsuLib'}]}))
    for (const dir of [project, gameSource]) await writeFile(path.join(dir, 'project.godot'), 'config_version=5\n')
    await writeFile(path.join(project, 'DefaultNamespaceProject.csproj'), '<Project><PropertyGroup><TargetFramework>net9.0</TargetFramework></PropertyGroup></Project>')
    await writeFile(path.join(project, 'Entry.cs'), 'namespace DefaultNamespaceProject;\n[ModInitializer(nameof(Initialize))]\npublic static class Entry { public static void Initialize() {} }')
    const opened = await client.callTool({ name: 'mod_studio_write', arguments: { action: 'open', project, source: gameSource } })
    assert.ok(!opened.isError, JSON.stringify(opened.structuredContent))
    assert.equal(opened.structuredContent.data.project.namespace, 'DefaultNamespaceProject')
    const conceptText = '# Test Concept\n## Design philosophy\nReward deliberate card choices.'
    const preview = await client.callTool({ name: 'mod_studio', arguments: { action: 'concept-import', text: conceptText } })
    assert.ok(!preview.isError, JSON.stringify(preview))
    assert.equal(preview.structuredContent.data.write, false)
    const emptyConcept = await client.callTool({ name: 'mod_studio', arguments: { action: 'concept' } })
    assert.equal(emptyConcept.structuredContent.data.concept, null)
    const savedConcept = await client.callTool({ name: 'mod_studio_write', arguments: { action: 'concept-import', text: conceptText, write: true } })
    assert.ok(!savedConcept.isError, JSON.stringify(savedConcept))
    assert.equal(savedConcept.structuredContent.data.write, true)
    const readConcept = await client.callTool({ name: 'mod_studio', arguments: { action: 'concept' } })
    assert.ok(readConcept.structuredContent.data.concept)
    const projectRoot=opened.structuredContent.data.project.root
    const panel=async(action,extra={})=>(await client.callTool({name:'creation_studio_action',arguments:{action,payload:{projectRoot,...extra}}})).structuredContent
    const logicText='# Logic\n## 表现层\n- View：显示当前状态。\n## 逻辑层\n- Status：计算状态。\nView 调用 Status。'
    const logic=(await panel('save-concept',{kind:'logic',text:logicText})).body.concept
    assert.equal(logic.brief.format,'mod-studio/logic-brief')
    assert.equal((await panel('concept-text',{kind:'logic'})).body.conceptText.text,logicText)
    assert.equal((await panel('clear-concept',{kind:'logic'})).body.ok,true)
    assert.equal((await panel('concept',{kind:'logic'})).body.concept,null)
    assert.equal((await panel('concept-text',{kind:'concept'})).body.conceptText.text,conceptText)
    assert.equal((await panel('replace-character',{className:'Other',projectRoot:home,confirm:true})).status,409)
    const tools=(await client.listTools()).tools
    assert.match(tools.find(t=>t.name==='mod_studio').description,/dataflow.*hierarchy/)
    const batch={id:'flow1',designDigest:createHash('sha256').update('[]').digest('hex'),dataflow:{nodes:[{id:'a',label:'A'}]}}
    const graph=await client.callTool({name:'mod_studio',arguments:{action:'ai-result',projectRoot,batch}})
    assert.ok(graph.structuredContent.data.token)
    const savedGraph=await client.callTool({name:'mod_studio_write',arguments:{action:'ai-result',projectRoot,batch,token:graph.structuredContent.data.token,write:true}})
    assert.equal(savedGraph.structuredContent.data.write,true)
    assert.deepEqual((await panel('project-record-read',{kind:'design',name:'ai-history'})).body.value.batches[0].dataflow,batch.dataflow)
    const seed=await client.callTool({name:'mod_studio_write',arguments:{action:'import',text:'## 卡牌\n### CodexStrike\n- 类名：CodexStrike\n- 类型：攻击\n- 费用：1\n- 目标：任意敌人\n- 效果：造成 9 点伤害。',write:true}})
    assert.ok(!seed.isError)
    const plan=await panel('sync-inspect')
    assert.equal(plan.status,200,JSON.stringify(plan.body.error))
    const summary=(await panel('pending-summary')).body
    assert.equal(summary.unwritten,plan.body.changes.length)
    assert.ok(summary.changedItems.some(x=>x.kind==='cards'&&x.className==='CodexStrike'&&x.type==='create'))
    assert.equal(summary.writeCounts.cards,plan.body.changes.filter(x=>/Scripts\/Cards\/|\/cards\.json$/.test(x.path)).length)
    const output=plan.body.changes.find(x=>x.path.endsWith('CodexStrike.cs'))
    assert.ok(output,JSON.stringify(plan.body).slice(0,850))
    assert.equal(output.type,'create')
    assert.ok(output.behavior?.status)
    assert.ok(plan.body.changes.filter(c=>c.section==='localization').every(c=>c.behavior.status==='无需实现'))
    assert.equal(output.behavior.compiled,false)
    assert.equal('previewCode' in output,false)
    const target=path.join(project,output.path)
    await assert.rejects(readFile(target),{code:'ENOENT'})
    await mkdir(path.dirname(target),{recursive:true})
    await writeFile(target,'// handwritten')
    const edited=(await panel('pending-summary')).body
    assert.ok(edited.conflicts.includes(output.path))
    assert.ok(!edited.changedItems.some(x=>x.className==='CodexStrike'))
    assert.notEqual((await panel('sync-apply',{token:plan.body.token})).status,200)
    const next=(await panel('sync-inspect')).body
    assert.ok(next.conflicts.some(x=>x.path===output.path))
    assert.equal((await panel('sync-apply',{token:next.token})).body.ok,true)
    assert.equal(await readFile(target,'utf8'),'// handwritten')
    const drafts=(await panel('state')).body.drafts
    drafts.relics=[{uid:'relic',className:'WelcomeBadge',title:'签到徽记',rarity:'Common',timing:'pickup',effect:'draw',value:1,enabled:true}]
    drafts.potions=[{uid:'example',className:'DemoPotion',name:'测试',pool:'SpecificPotionPool',enabled:true}]
    assert.equal((await panel('save-drafts',{drafts})).body.ok,true)
    const generated=(await panel('preview-generation',{includeContent:true})).body.files
    assert.match(generated.find(x=>x.path.endsWith('DemoPotion.cs'))?.content||'',/SpecificPotionPool/)
    const apply=async()=>panel('sync-apply',{token:(await panel('sync-inspect')).body.token})
    await apply()
    const relicSource=generated.find(x=>x.path.endsWith('WelcomeBadge.cs')).content
    assert.match(relicSource,/override async Task AfterObtained\(/)
    assert.doesNotMatch(relicSource,/override async Task AfterPlayerTurnStart\(/)
    const localized=JSON.parse(await readFile(path.join(project,'DefaultNamespaceProject','localization','zhs','relics.json'),'utf8'))
    assert.ok(Object.values(localized).some(x=>x.startsWith('拾取时，抽')))
    const potion=path.join(project,generated.find(x=>x.path.endsWith('DemoPotion.cs')).path)
    await utimes(potion,1234567890,1234567890)
    const unchanged=(await apply()).body.report
    assert.deepEqual((await panel('pending-summary')).body.changedItems,[])
    assert.equal((await stat(potion)).mtimeMs,1234567890000)
    assert.deepEqual([...unchanged.written,...unchanged.updated,...unchanged.removed],[])
    const zhs=path.join(project,'DefaultNamespaceProject','localization','zhs')
    const outside=path.join(home,'external.txt')
    await writeFile(outside,'outside')
    await link(outside,path.join(zhs,'000.txt'))
    assert.match((await panel('translate-localization')).body.error.message,/确认/)
    assert.notEqual((await panel('translate-localization',{confirmOnline:true,localeRevision:(await panel('locale-coverage')).body.localeRevision})).status,200)
    await assert.rejects(readFile(path.join(zhs,'..','en','000.txt')),{code:'ENOENT'})
  } finally { await client.close() }
})
