import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

test('real stdio MCP exposes panel and model operations with honest errors', async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'studio-protocol-'))
  const transport = new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('./protocol-runner.mjs', import.meta.url))], env: { ...process.env, STUDIO_WORKSPACE: workspace }, stderr: 'pipe' })
  let stderr = ''
  transport.stderr?.on('data', data => { stderr += data })
  const client = new Client({ name: 'studio-test', version: '1.0.0' })
  try {
    await client.connect(transport)
    const tools = (await client.listTools()).tools
    assert.ok(tools.some(tool => tool.name === 'mod_studio'))
    assert.ok(tools.some(tool => tool.name === 'mod_studio_write'))
    const uiResource = tools.find(tool => tool.name === 'open_creation_studio')._meta.ui.resourceUri
    assert.equal(uiResource, `ui://dsh-mod-studio/v${client.getServerVersion().version}/panel.html`)
    const opened = await client.callTool({ name: 'open_creation_studio', arguments: {} })
    assert.equal(opened.structuredContent.ready, true)
    assert.equal(opened.structuredContent.version, client.getServerVersion().version)
    assert.equal(opened.structuredContent.uiResource, uiResource)
    const status = await client.callTool({ name: 'mod_studio', arguments: { action: 'status' } })
    assert.equal(status.structuredContent.data.project, null)
    const invalid = await client.callTool({ name: 'creation_studio_action', arguments: { action: 'unknown' } })
    assert.equal(invalid.isError, true)
    const resource = await client.readResource({ uri: uiResource })
    assert.match(resource.contents[0].text, /Studio test/)
    for (const previousUri of ['ui://dsh-mod-studio/v0.1.6/panel.html', 'ui://dsh-mod-studio/v1.0.21-t1/panel.html', 'ui://dsh-mod-studio/panel.html']) {
      const previous = await client.readResource({ uri: previousUri })
      assert.equal(previous.contents[0].uri, previousUri)
      assert.equal(previous.contents[0].text, resource.contents[0].text)
    }
    const project = path.join(workspace, 'ExampleMod')
    const source = path.join(workspace, 'GameSource')
    await mkdir(project)
    await mkdir(source)
    for (const folder of [project, source]) await writeFile(path.join(folder, 'project.godot'), 'config_version=5\n')
    await writeFile(path.join(project, 'ExampleMod.csproj'), '<Project><PropertyGroup><RootNamespace>ExampleMod</RootNamespace></PropertyGroup></Project>')
    await writeFile(path.join(project, 'ExampleMod.json'), '{"id":"ExampleMod","dependencies":[{"id":"STS2-RitsuLib"}]}')
    const writeTool = args => client.callTool({ name: 'mod_studio_write', arguments: args })
    await writeTool({ action: 'open', project, source })
    await writeTool({ action: 'import', write: true, text: '## 卡牌\n### SyncCard\n- 类名：SyncCard\n- 类型：攻击\n- 费用：1\n- 效果：造成 6 点伤害。' })
    const generated = await client.callTool({ name: 'mod_studio', arguments: { action: 'preview' } })
    const file = generated.structuredContent.data.files.find(file => file.path.endsWith('SyncCard.cs'))
    await writeTool({ action: 'sync', write: true })
    const target = path.join(project, file.path)
    await writeFile(target, (await readFile(target, 'utf8')) + '\n// user edit\n')
    const modelConflict = await writeTool({ action: 'sync', write: true })
    assert.equal(modelConflict.isError, true)
    assert.ok(modelConflict.structuredContent.data.report.conflicts.length > 0)
    const uiConflict = await client.callTool({ name: 'creation_studio_action', arguments: { action: 'sync', payload: { projectRoot: project } } })
    assert.equal(uiConflict.isError, true)
    assert.ok(uiConflict.structuredContent.body.report.conflicts.length > 0)
    assert.equal(stderr, '')
  } finally { await client.close() }
})
