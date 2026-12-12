import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { isDeepStrictEqual, promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { adapter, json, versions } from '../../shared/checks.mjs'
import { smokeStudio } from '../../shared/smoke.mjs'

const pluginRoot = '${PLUGIN_ROOT}'
const toolNames = ['creation_studio_action', 'creation_studio_image', 'mod_studio', 'mod_studio_write', 'open_creation_studio']

function declaration(file, workspace) {
  const args = [pluginRoot + '/server.mjs']
  if (workspace) args.push('--workspace', workspace)
  const expected = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
    mcpServers: { 'creation-studio': { type: 'stdio', command: 'node', args, cwd: pluginRoot } },
  }
  const manifest = json(file)
  // Do not echo unexpected local arguments or credentials in error logs.
  assert.ok(isDeepStrictEqual(manifest, expected), 'Unexpected MCP settings or personal configuration')
  return manifest.mcpServers['creation-studio']
}

async function inspect(client, workspace) {
  const version = versions.codex
  assert.equal(client.getServerVersion().version, version)
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(tool => tool.name).sort(), toolNames)
  const uri = tools.find(tool => tool.name === 'open_creation_studio')._meta.ui.resourceUri
  assert.equal(uri, `ui://dsh-mod-studio/v${version}/panel.html`)
  const page = (await client.readResource({ uri })).contents[0]
  assert.equal(page.uri, uri)
  assert.ok(page.text.includes('杀戮尖塔2创作台') && page.text.includes(version), 'Unexpected Codex panel')

  async function read(action, params = {}) {
    const reply = await client.callTool({ name: 'mod_studio', arguments: { action, ...params } })
    assert.ok(!reply.isError, action + ': ' + reply.content[0]?.text)
    return reply.structuredContent.data
  }
  assert.equal((await read('status')).project, null)
  const chapter = async topic => (await read('knowledge', { topic })).text
  const index = await chapter('sts2-index')
  const topics = Array.from(index.matchAll(/\((sts2-t\d{3})\.md\)/g), m => m[1])
  assert.deepEqual(topics.sort(), Array.from({ length: 83 }, (_, i) => 'sts2-t' + String(i).padStart(3, '0')))
  for (const topic of topics) {
    const text = await chapter(topic)
    assert.ok(text.includes('## 应怎样验证') && text.includes('固定源文档'), topic)
  }
  const smoke = await smokeStudio(workspace, async (action, payload) => {
    const reply = await client.callTool({ name: 'creation_studio_action', arguments: { action, payload } })
    const result = reply.structuredContent
    if (result?.status === 200) assert.ok(!reply.isError, action + ': ' + reply.content[0]?.text)
    return result
  }, async args => {
    const reply = await client.callTool({ name:args.write?'mod_studio_write':'mod_studio', arguments:args })
    assert.ok(!reply.isError,reply.content[0]?.text)
    return reply.structuredContent.data
  })
  assert.equal(json(path.join(workspace, 'studio-data/mod-studio/state.json')).root, path.join(workspace, 'SmokeA'))
  return { version, tools: tools.length, uri, topics: topics.length, empty: true, smoke }
}

// Accept an extracted build, not an installed plugin or an existing user workspace.
export async function verifyCodex(marketplaceDir) {
  const scratch = await mkdtemp(path.join(os.tmpdir(), 'studio-codex-'))
  try {
    const copy = path.join(scratch, 'marketplace')
    await cp(marketplaceDir, copy, { recursive: true, async filter(file) {
      const info = await lstat(file)
      assert.ok(info.isDirectory() || info.isFile(), 'Unexpected link or special file in Codex package')
      assert.doesNotMatch(path.basename(file), /^(?:\.git|\.codex|\.modstudio|studio-data|node_modules|\.env(?:\..*)?)$/i)
      return true
    } })
    const plugin = path.join(copy, 'plugin')
    const marketplace = json(path.join(copy, '.agents/plugins/marketplace.json'))
    const manifest = json(path.join(plugin, 'plugin.json'))
    assert.deepEqual(marketplace, json(path.join(adapter, 'marketplace.json')))
    assert.deepEqual(marketplace.plugins[0].source, { source: 'local', path: './plugin' })
    assert.equal(marketplace.plugins[0].name, manifest.name)
    assert.deepEqual(manifest, json(path.join(adapter, 'plugin.json')))
    assert.equal(manifest.version, versions.codex)
    for (const file of ['README-zh.md', 'THIRD-PARTY-NOTICES.txt']) {
      assert.ok((await readFile(path.join(copy, file), 'utf8')).trim().length, file)
    }
    const mcp = path.join(plugin, 'mcp.json')
    declaration(mcp)
    const configure = await readFile(path.join(copy, 'configure.mjs'))
    assert.ok(configure.equals(await readFile(path.join(adapter, 'release/configure.mjs'))), 'Unexpected configuration script')
    const workspace = path.join(await realpath(scratch), 'Mod 工作区')
    await mkdir(workspace)
    // The SDK inherits profile directories by default. Isolate the child without
    // injecting any STUDIO_* overrides that could conceal a broken configure.mjs.
    const env = { HOME: scratch, USERPROFILE: scratch, APPDATA: scratch, LOCALAPPDATA: scratch, DSH_HOME: scratch }
    await promisify(execFile)(process.execPath, ['configure.mjs', workspace], {
      cwd: copy, env, timeout: 15000, windowsHide: true,
    })
    const server = declaration(mcp, workspace)
    const expand = value => value.replaceAll(pluginRoot, () => plugin)
    const client = new Client({ name: 'portable-studio-check', version: '1.0.0' })
    const transport = new StdioClientTransport({
      command: process.execPath, args: server.args.map(expand), cwd: expand(server.cwd), env, stderr: 'pipe',
    })
    try {
      await client.connect(transport)
      return await inspect(client, workspace)
    } finally {
      await client.close()
    }
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 })
  }
}
