import test from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

test('self-contained package starts from an unrelated directory without DSH', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  await promisify(execFile)(process.execPath, ['build.mjs'], { cwd: root })
  const home = await mkdtemp(path.join(os.tmpdir(), 'studio-package-'))
  const installed = path.join(home, 'installed')
  await cp(path.join(root, 'dist/plugin'), installed, { recursive: true })
  const manifest = JSON.parse(await readFile(path.join(installed, 'mcp.json'), 'utf8'))
  assert.equal(manifest.mcpServers['creation-studio'].command, 'node')
  const source = JSON.parse(await readFile(path.join(installed, 'upstream.json'), 'utf8'))
  assert.equal(source.version, '1.0.21')
  assert.equal(source.commit.length, 40)
  const client = new Client({ name: 'packaged-studio-test', version: '1.0.0' })
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(installed, 'server.mjs'), '--workspace', home], cwd: installed, env: { ...process.env, DSH_HOME: path.join(home, 'unused-dsh') }, stderr: 'pipe' })
  try {
    await client.connect(transport)
    const state = await client.callTool({ name: 'mod_studio', arguments: { action: 'status' } })
    assert.equal(state.structuredContent.data.project, null)
    const knowledge = await client.callTool({ name: 'mod_studio', arguments: { action: 'knowledge', topic: 'basics' } })
    assert.ok(knowledge.structuredContent.data.text.length > 100)
    const page = (await client.readResource({ uri: 'ui://dsh-mod-studio/panel.html' })).contents[0].text
    assert.ok(page.includes('StudioDirectoryPanel'))
    assert.ok(!page.includes('window.__ModuleLoader__'))
  } finally { await client.close() }
})
