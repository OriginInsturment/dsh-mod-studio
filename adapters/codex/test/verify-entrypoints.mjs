import assert from 'node:assert/strict'
import { studioName } from '../src/branding.mjs'

// Exercise the same contract against source, the portable bundle and the installed server.
export async function verifyEntrypoints(client, version) {
  assert.equal(client.getServerVersion().version, version)
  const { tools } = await client.listTools()
  const thread = 'open_creation_studio'
  const sidebar = 'open_creation_studio_v' + version.replace(/[.-]/g, '_')
  const uri = `ui://dsh-mod-studio/v${version}/panel.html`
  const names = tools.map(tool => tool.name).sort()
  assert.deepEqual(names, ['creation_studio_action', 'creation_studio_ai_task', 'creation_studio_image', 'mod_studio', 'mod_studio_write', thread, sidebar])
  for (const [type, name] of [['thread', thread], ['global', sidebar]]) {
    const entries = tools.filter(tool => tool._meta?.['openai/ui']?.entrypoints?.some(entry => entry.type === type))
    assert.deepEqual(entries.map(tool => tool.name), [name])
    const [tool] = entries
    assert.deepEqual(tool._meta['openai/ui'].entrypoints, [{ type }])
    assert.equal(tool.title, studioName)
    assert.equal(tool.annotations.readOnlyHint, true)
    assert.ok(tool._meta.ui.visibility?.includes('model') ?? true)
    assert.equal(tool._meta.ui.resourceUri, uri)
    assert.equal(tool._meta['openai/outputTemplate'], uri)
    const opened = await client.callTool({ name, arguments: {} })
    assert.ok(!opened.isError)
    assert.deepEqual(opened.structuredContent, { ready: true, version, uiResource: uri })
  }
  return { tools, uri }
}
