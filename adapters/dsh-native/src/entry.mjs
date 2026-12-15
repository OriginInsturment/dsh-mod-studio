/**
 * 杀戮尖塔2创作台 · 原生 DSH 宿主入口。
 *
 * 与 Codex 适配器的区别：这里直接是 DSH 原生插件，不经过 MCP AppBridge 或 Codex 进程。
 * 面板通过 DSH 的 connection.fetch 路由与宿主通信；工程与草稿落盘到本机，
 * 源码只读挂载、编译与编辑器均在 DSH 宿主进程里执行。
 */
import path from 'node:path'
import os from 'node:os'
import { mkdir } from 'node:fs/promises'
import { implementationProvider, feedbackProvider, recognitionProviders, cliModels, cliUsage, createHost, READ_ACTIONS, WRITE_ACTIONS as COMMON_WRITES } from './host.js'
import { setStudioDataRoot } from './data-root.mjs'

import z from '@deepseek-ai/schemastery'

export const Config = z.object({
  workspace: z.string(),
  data: z.string(),
  excludedRoots: z.array(z.string()).default([]),
})

export const inject = ['connection']

const VERSION = '__DSH_VERSION__'
const ROUTE = '/api/mod-studio'
const json = (value, status = value?.status || 200) => Response.json(value, { status, headers: { 'cache-control': 'no-store' } })
const failure = (message, status = 403) => ({ status, body: { ok: false, error: { code: 'studio-native/denied', message } } })

const DESIGN_KINDS = ['character', 'cards', 'relics', 'powers', 'potions', 'events', 'enchantments']
const WRITE_ACTIONS = [...COMMON_WRITES, 'clear']
const SHARED_PROPERTIES = {
  project: { type: 'string', description: 'Absolute mod project folder for open.' },
  source: { type: 'string', description: 'Absolute read-only game source folder for open.' },
  projectRoot: { type: 'string', description: 'Absolute root of the selected project; must match the studio selection.' },
  parentDir: { type: 'string', description: 'Parent folder for create; the new project is created in a child folder inside the studio workspace.' },
  folderName: { type: 'string', description: 'Folder name for create; defaults to the mod ID.' },
  modId: { type: 'string', description: 'C# identifier and mod ID for create, for example MyMod.' },
  name: { type: 'string', description: 'Display name of the new project.' },
  author: { type: 'string', description: 'Author written to the mod manifest.' },
  description: { type: 'string', description: 'Description written to the mod manifest.' },
  version: { type: 'string', description: 'Mod version for create; defaults to 0.1.0.' },
  namespace: { type: 'string', description: 'Root namespace for create; defaults to the mod ID.' },
  gameInstall: { type: 'string', description: 'Slay the Spire 2 install folder for create; detected automatically when omitted.' },
  gameVersion: { type: 'string', description: 'Target game API version for create. Only RitsuLib projects may choose.' },
  library: { type: 'string', enum: ['none', 'base', 'ritsu'], description: 'Base library for create: none, BaseLib, or RitsuLib.' },
  createSolution: { type: 'boolean', description: 'Create a Visual Studio .sln; defaults to true.' },
  createGitIgnore: { type: 'boolean', description: 'Create a .gitignore; defaults to true.' },
  openAfterCreate: { type: 'boolean', description: 'Open the new project in Creation Studio; defaults to true.' },
  path: { type: 'string', description: 'Markdown/text design path for parse/import, relative to the project or absolute.' },
  text: { type: 'string', description: 'Pasted Markdown design content for parse/import.' },
  docUid: { type: 'string', description: 'Saved design document uid for parse/import.' },
  kinds: { type: 'array', items: { type: 'string', enum: DESIGN_KINDS }, description: 'Limit parse/import to these content kinds.' },
  write: { type: 'boolean', description: 'Persist drafts for import, or write files for sync. Read tools never accept true.' },
  replaceCharacter: { type: 'boolean', description: 'Allow import to replace the single character preset.' },
  includeContent: { type: 'boolean', description: 'Include generated file contents in preview. Defaults to true.' },
  topic: { type: 'string', description: 'Knowledge topic for knowledge.' },
  batch: { type: 'object', additionalProperties: true, description: 'AI result batch {id, issueId, analysis} or {id, designDigest, items|flow}. For extracted items echo requestId from the panel and use only the selected documents. Preview returns a token; write with that token.' },
  token: { type: 'string', description: 'Token returned by the ai-result preview of the same batch.' },
}
const parameters = actions => ({
  type: 'object',
  additionalProperties: false,
  properties: { ...SHARED_PROPERTIES, action: { type: 'string', enum: actions, description: 'Operation to perform.' } },
  required: ['action'],
})

const TOOL_OUTPUT = {
  schema: {
    type: 'object',
    additionalProperties: true,
    properties: { text: { type: 'string' }, action: { type: 'string' }, data: { type: 'object', additionalProperties: true } },
    required: ['text', 'action'],
  },
  render: (_args, value) => {
    const content = [{ type: 'text', text: value.text }]
    if (['preview', 'drafts', 'ai-result', 'git-status', 'commit-draft'].includes(value.action)) {
      const detail = JSON.stringify(value.data, null, 2)
      const limit = 100000
      content.push({ type: 'text', text: detail.length <= limit ? detail : `${detail.slice(0, limit)}\n[Creation Studio output truncated at ${limit} characters.]` })
    }
    return content
  },
}

function registerTool(ctx, studio) {
  ctx.inject(['tools'], scoped => {
    if (!scoped.tools || typeof scoped.tools.register !== 'function') return
    const register = (name, canWrite, description) => scoped.effect(() => scoped.tools.register({
      name,
      description,
      parameters: parameters(canWrite ? WRITE_ACTIONS : READ_ACTIONS),
      isConcurrencySafe: () => false,
      output: TOOL_OUTPUT,
      presentCall: args => ({
        card: 'generic',
        title: `Creation Studio: ${String(args?.action || 'status')}`,
        kind: canWrite ? 'other' : 'read',
        rawInput: args?.path || args?.project || args?.topic || args?.projectRoot || undefined,
      }),
      async execute(args, exec) {
        exec?.signal?.throwIfAborted()
        if (!(canWrite ? WRITE_ACTIONS : READ_ACTIONS).includes(args?.action)) throw new Error(name + ' 不支持该操作。')
        if (!canWrite && args?.write === true) throw new Error('mod_studio 是只读工具；请先用它预览，再用 mod_studio_write 写入。')
        const host = await studio()
        let result
        if (args?.action === 'clear') {
          // The host answers a refused clear with a 409 envelope instead of throwing.
          const reply = await host.dispatch('clear-project', { projectRoot: args.projectRoot })
          if (reply?.status >= 400 || reply?.body?.ok === false) throw new Error(reply?.body?.error?.message || '未能卸载当前工程。')
          result = { text: '已卸载当前工程。', action: 'clear', data: reply?.body ?? {} }
        } else result = await host.agent(args)
        exec?.signal?.throwIfAborted()
        // Tool results must be lossless JSON; drop undefined/cycle-prone fields from engine objects.
        return JSON.parse(JSON.stringify({
          text: String(result?.text ?? ''),
          action: String(result?.action ?? args?.action ?? ''),
          data: result?.data ?? {},
        }))
      },
    }))
    register('mod_studio', false, [
      `Read and preview the Slay the Spire 2 Creation Studio (native DSH ${VERSION}). This tool never writes files.`,
      'Actions: status, defaults, docs, drafts, knowledge, parse, preview, import (dry run unless write=true), sync (dry run), git-status, commit-draft, ai-result (preview), concept, concept-import.',
      'Read a design or draft state before changing anything; preview generated C# before asking for a write. Unrecognised prose is reported, never turned into invented gameplay code.',
    ].join('\n'))
    register('mod_studio_write', true, [
      `Change the Slay the Spire 2 Creation Studio (native DSH ${VERSION}). The studio panel is the visual surface for the same host.`,
      'Actions: open (source is read-only), create, import (write=true), sync (write=true), localize, ai-result (write=true with the preview token), concept-import, clear.',
      'Always preview with mod_studio first. Sync skips conflicts and never overwrites hand-edited files; source areas are read only.',
    ].join('\n'))
  })
}

function resolvePaths(config = {}) {
  const home = process.env.DSH_HOME?.trim() || path.join(os.homedir(), '.dsh')
  const workspace = path.resolve(config.workspace?.trim() || path.join(home, 'studio-workspace'))
  const data = path.resolve(config.data?.trim() || path.join(workspace, '.studio'))
  const excludedRoots = Array.isArray(config.excludedRoots) ? config.excludedRoots.filter(value => typeof value === 'string' && value.trim()) : []
  return { workspace, data, excludedRoots }
}

export function apply(ctx, config = {}) {
  let ready
  async function start() {
    const { workspace, data, excludedRoots } = resolvePaths(config)
    await mkdir(workspace, { recursive: true })
    const recognitionCli = recognitionProviders(ctx)
    return createHost({ workspace, data, excludedRoots, recognitionCli,
      implementationRunner: implementationProvider(recognitionCli), feedbackRunner: feedbackProvider(recognitionCli),
      setDataRoot: setStudioDataRoot }, () => import('./vendor/index.js'))
  }
  const studio = () => (ready ??= start().catch(error => { ready = null; throw error }))

  async function fetch(request) {
    try {
      const type = request.headers.get('content-type') || ''
      if (request.method !== 'POST' || !/^application\/json(?:;|$)/i.test(type) || request.headers.get('sec-fetch-site') === 'cross-site') {
        return json(failure('仅接受 DSH 创作台面板的请求。', 403))
      }
      const { name, arguments: args = {} } = await request.json()
      const host = await studio()
      if (name === 'creation_studio_image') return json(await host.image(args.kind, args.value, args.projectRoot))
      if (name !== 'creation_studio_action') return json(failure('未知请求。', 400))
      if (typeof args.action !== 'string') return json(failure('缺少创作台操作。', 400))
      if (args.action === 'recognition-models') return json({status:200,body:{ok:true,models:await cliModels()}})
      if (args.action === 'recognition-usage') return json({status:200,body:{ok:true,usage:await cliUsage()}})
      return json(await host.dispatch(args.action, args.payload ?? {}))
    } catch (error) {
      return json(failure(error?.message || String(error), 400))
    }
  }

  registerTool(ctx, studio)

  ctx.inject(['connection'], scoped => scoped.effect(() => scoped.connection.fetch.register({
    path: ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch,
  })))
}
