import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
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
    const opened = await client.callTool({ name: 'open_creation_studio', arguments: {} })
    assert.equal(opened.structuredContent.ready, true)
    const status = await client.callTool({ name: 'mod_studio', arguments: { action: 'status' } })
    assert.equal(status.structuredContent.data.project, null)
    const invalid = await client.callTool({ name: 'creation_studio_action', arguments: { action: 'unknown' } })
    assert.equal(invalid.isError, true)
    const resource = await client.readResource({ uri: 'ui://dsh-mod-studio/panel.html' })
    assert.match(resource.contents[0].text, /Studio test/)
    assert.equal(stderr, '')
  } finally { await client.close() }
})
