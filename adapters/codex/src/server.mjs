import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server'
import { z } from 'zod'
import { studioName, studioVersion } from './branding.mjs'
import { READ_ACTIONS, WRITE_ACTIONS } from '../../../shared/contracts.mjs'

export const UI_URI = `ui://dsh-mod-studio/v${studioVersion}/panel.html`

function result(data, text = '', isError = false) {
  return { structuredContent: data, content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) }
}
export function createServer({ studio, html, icons = [], modelCatalog, desktopTasks, usageProvider }) {
  const server = new McpServer({ name: 'dsh-mod-studio-codex', version: studioVersion, icons })
  const failure = error => result({ ok: false, error: { code: error.code || 'studio-codex/request', message: error.message } }, error.message, true)
  const thread=z.object({id:z.string().uuid(),hostId:z.literal('local'),cwd:z.string(),title:z.string().nullish(),model:z.string(),reasoningEffort:z.string()})
  const observed=z.object({threadId:z.string().uuid(),detail:thread.extend({firstLine:z.string().max(512).optional()}),listed:thread.extend({projectId:z.string().min(1)})})
  if(desktopTasks)server.registerTool('creation_studio_ai_task',{
    title:'创作台桌面 AI 任务',
    description:'For authorized single-chat recognition, inspect only this active local thread via codex_app.list_threads and read_thread(includeTurns:false). If uncertain or ambiguous, stop. For handoff, observed.threadId is this thread ID. Copy id,hostId,cwd,model,reasoningEffort into detail and listed from the two records. Omit both titles. Add listed.projectId and detail.firstLine from the actual first line of the thread preview (original start even for a repeat). Never reuse prior task parameters, create or forward to another chat. Verify the returned message.threadId, follow message.prompt using nextRead here and wait for fresh panel release. All other handoffs require both actual titles. A dispatcher must never use nextRead itself. Only an authorized automatic team dispatcher may poll dispatch for the audit. Complete each stage with its schema. Never write Mod files. For recognition, follow the final tool receipt exactly. Do not create files or post a summary.',
    inputSchema:z.object({operation:z.enum(['dispatch','handoff','read','complete']),id:z.string().uuid(),token:z.string().uuid(),observed:observed.optional(),stage:z.enum(['understand','extract','audit']).optional(),output:z.record(z.string(),z.unknown()).optional()}).strict(),
    annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false}
  },async({operation,id,token,observed,output,stage})=>{
    try{
      // Some desktop clients expose only MCP text to the model. Serialize
      // the same authorized reply once, never re-run a one-shot handoff.
      if(operation==='handoff'){
        const {nextRead,...message}=await desktopTasks.handoff(id,token,observed)
        const data={message,nextRead}
        return result(data,JSON.stringify(data))
      }
      const reply=operation==='dispatch'?await desktopTasks.dispatch(id,token):
        operation==='read'?await desktopTasks.read(id,token):await desktopTasks.complete(id,token,output,stage)
      if(operation==='read'&&reply.kind==='analysis'&&reply.images?.length){
        const {images,...body}=reply
        const data={...body,attachments:images.map(image=>image.name)}
        const answer=result(data,JSON.stringify(data))
        for(const image of images){
          const match=/^data:(image\/(?:png|jpeg|webp));base64,([a-zA-Z0-9+/]+=*)$/.exec(image.data)
          if(!match)throw Error('已核准截图无法读取，请重新核对。')
          answer.content.push({type:'image',mimeType:match[1],data:match[2]})
        }
        return answer
      }
      return result(reply,JSON.stringify(reply))
    }
    catch(e){return failure(e)}
  })
  const panelMetadata = {
    mimeType: RESOURCE_MIME_TYPE,
    _meta: { ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] } } },
  }
  const readPanel = async uri => ({ contents: [{ uri: uri.toString(), ...panelMetadata, text: html }] })
  registerAppResource(server, studioName, UI_URI, panelMetadata, readPanel)
  // Existing sidebar entries may retain a previously advertised URI after upgrade.
  registerAppResource(server, 'Creation Studio previous versions',
    new ResourceTemplate('ui://dsh-mod-studio/v{version}/panel.html', { list: undefined }), panelMetadata, readPanel)
  registerAppResource(server, 'Creation Studio original entry',
    'ui://dsh-mod-studio/panel.html', panelMetadata, readPanel)
  // Codex can restore a mounted sidebar by tool name even when its resource URI
  // changes. Rotate only the global route; chat calls keep their stable name.
  const openPanel = async () => result({ ready: true, version: studioVersion, uiResource: UI_URI }, `${studioName} v${studioVersion} 已准备。`)
  function registerEntry(name, type, description) {
    registerAppTool(server, name, {
      title: studioName,
      description,
      inputSchema: z.object({}).strict(),
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: UI_URI }, 'openai/outputTemplate': UI_URI, 'openai/ui': { entrypoints: [{ type }] } },
    }, openPanel)
  }
  registerEntry('open_creation_studio', 'thread',
    'Open Creation Studio in this chat. Edit designs and drafts, preview generated code and explicitly synchronize new Mod projects.')
  registerEntry('open_creation_studio_v' + studioVersion.replace(/[.-]/g, '_'), 'global',
    'Codex desktop sidebar entry for Creation Studio. In chat, use open_creation_studio instead.')
  const upstreamSchema = z.fromJSONSchema(studio.parameters).passthrough()
  for (const write of [false, true]) {
    const name = write ? 'mod_studio_write' : 'mod_studio'
    server.registerTool(name, {
      title: write ? '修改创作台内容' : '读取与预览创作台',
      description: write
        ? 'After previewing ai-result, save with action=ai-result, projectRoot, same batch, token and write=true. Use upstream Creation Studio actions open/create/import/sync/localize. import and sync write only with write=true. Always preview intended code changes first.'
        : 'Read git-status or commit-draft with projectRoot. Preview ai-result with projectRoot and batch {id,designDigest?,items?,flow?,dataflow?,hierarchy?,issueId?,analysis?}. For extracted items echo requestId from the panel and use only the selected documents. For nonempty items, flows, dataflow and hierarchy graphs echo the designDigest from the panel. Read status, docs, drafts or knowledge; parse designs, preview generation, dry-run import or sync. For STS2 use action=knowledge with topic=sts2-index for the catalog, sts2-guide for troubleshooting or sts2-t000 through sts2-t082 for a chapter. Check target versions before coding. This tool never accepts write=true.',
      inputSchema: upstreamSchema.extend({projectRoot:z.string().optional(),batch:z.record(z.string(),z.unknown()).optional(),token:z.string().optional(), action: z.enum(write ? WRITE_ACTIONS : READ_ACTIONS), ...(!write ? { write: z.literal(false).optional() } : {}) }).strict(),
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
      if(action==='recognition-models'&&modelCatalog)
        return result({status:200,body:{ok:true,models:await modelCatalog()}})
      if(action==='recognition-usage'&&usageProvider)
        return result({status:200,body:{ok:true,usage:await usageProvider()}})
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
