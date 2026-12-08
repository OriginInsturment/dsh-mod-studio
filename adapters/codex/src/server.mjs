import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server'
import { z } from 'zod'
import { studioName, studioVersion, studioIcons } from './branding.mjs'

export const UI_URI = 'ui://dsh-mod-studio/panel.html'
const READ_ACTIONS = ['status', 'defaults', 'docs', 'parse', 'import', 'preview', 'sync', 'drafts', 'knowledge']
const WRITE_ACTIONS = ['open', 'create', 'import', 'sync', 'localize']

function result(data, text = '', isError = false) {
  return { structuredContent: data, content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) }
}
export function createServer({ studio, html }) {
  const server = new McpServer({ name: 'dsh-mod-studio-codex', version: studioVersion, icons: studioIcons })
  const failure = error => result({ ok: false, error: { code: error.code || 'studio-codex/request', message: error.message } }, error.message, true)
  registerAppResource(server, studioName, UI_URI, {
    mimeType: RESOURCE_MIME_TYPE,
    _meta: { ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] } } },
  }, async () => ({ contents: [{ uri: UI_URI, mimeType: RESOURCE_MIME_TYPE, text: html,
    _meta: { ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] } } } }] }))
  registerAppTool(server, 'open_creation_studio', {
    title: studioName,
    description: 'Open the original Creation Studio UI in Codex. Edit designs and drafts, preview generated code and explicitly synchronize new Mod projects.',
    inputSchema: z.object({}).strict(),
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: UI_URI }, 'openai/outputTemplate': UI_URI, 'openai/ui': { entrypoints: [{ type: 'thread' }, { type: 'global' }] } },
  }, async () => result({ ready: true }, '创作台已准备。'))
  const upstreamSchema = z.fromJSONSchema(studio.parameters).passthrough()
  for (const write of [false, true]) {
    const name = write ? 'mod_studio_write' : 'mod_studio'
    server.registerTool(name, {
      title: write ? '修改创作台内容' : '读取与预览创作台',
      description: write
        ? 'Use upstream Creation Studio actions open/create/import/sync/localize. import and sync write only with write=true. Always preview intended code changes first.'
        : 'Read status, docs, drafts or knowledge; parse designs, preview generation, dry-run import or sync. This tool never accepts write=true.',
      inputSchema: upstreamSchema.extend({ action: z.enum(write ? WRITE_ACTIONS : READ_ACTIONS), ...(!write ? { write: z.literal(false).optional() } : {}) }).strict(),
      annotations: { readOnlyHint: !write, destructiveHint: write, openWorldHint: false },
    }, async args => {
      try {
        const data = await studio.agent(args)
        const conflicts = data.data?.report?.conflicts?.length || 0
        return result(data, conflicts ? 'Synchronization has ' + conflicts + ' conflict(s). Review the retained report and partial results.' : data.text || '完成。', conflicts > 0)
      } catch (error) { return failure(error) }
    })
  }
  server.registerTool('creation_studio_action', {
    title: '创作台界面请求',
    description: 'UI-only bridge to the original Host, including explicit saves and synchronization.',
    inputSchema: z.object({ action: z.string().min(1), payload: z.record(z.string(), z.unknown()).optional() }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: true },
    _meta: { ui: { visibility: ['app'] } },
  }, async ({ action, payload }) => {
    try {
      const reply = await studio.dispatch(action, payload)
      const conflicts = reply.body?.report?.conflicts?.length || 0
      return result(reply, conflicts ? 'Synchronization has ' + conflicts + ' conflict(s).' : reply.body?.error?.message || '', reply.status >= 400 || reply.body?.ok === false || conflicts > 0)
    } catch (error) { return result({ status: 400, body: { ok: false, error: { code: error.code || 'studio-codex/request', message: error.message } } }, error.message, true) }
  })
  server.registerTool('creation_studio_image', {
    title: '读取创作台预览图',
    description: 'Read an image from the selected project or bundled preview frames.',
    inputSchema: z.object({ kind: z.enum(['asset', 'frame']), value: z.string(), projectRoot: z.string().optional() }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { visibility: ['app'] } },
  }, async args => {
    try { return result(await studio.image(args.kind, args.value, args.projectRoot)) }
    catch (error) { return failure(error) }
  })
  return server
}
