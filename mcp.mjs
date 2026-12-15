import {pathToFileURL} from 'node:url'
import {createInterface} from 'node:readline'
import {callBridge} from './client.mjs'

const alias = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/
const taskId = /^[A-Za-z0-9_-]{8,80}$/
const properties = {
  action: {type: 'string', enum: ['status', 'submit', 'get', 'wait', 'cancel']},
  id: {type: 'string', pattern: taskId.source, description: '除 status 外必填。每项新任务使用独立编号。'},
  project: {type: 'string', pattern: alias.source, description: '工程别名，默认 default。'},
  layer: {type: 'string', enum: ['chat', 'skill', 'tool']},
  mode: {type: 'string', enum: ['text', 'agent']},
  display: {type: 'string', enum: ['background', 'visible', 'direct']},
  target: {type: 'string', pattern: alias.source, description: '聊天使用 default，其他目标从接收端 status 中选取。'},
  request: {type: 'string', minLength: 1, maxLength: 100000, description: '提交的正文。直接工具调用使用 JSON 对象字符串。'}
}
export const inputSchema = {type: 'object', properties, required: ['action'], additionalProperties: false}

const tool = {
  name: 'bridge_to_dsh', inputSchema,
  description: '按用户要求向本机 DSH 委派一次任务。先查 status。submit 需要 id 和 request，默认使用 chat/text/background。' +
    '用相同工程及编号 get、wait（最长 15 秒）或 cancel。禁止再次委派。'
}
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const isObject = value => value && typeof value === 'object' && !Array.isArray(value)

function validate(input) {
  if (!isObject(input)) throw Error('缺少操作参数')
  const {action, id, project = 'default', layer = 'chat', mode = layer === 'tool' ? 'agent' : 'text',
    display = layer === 'tool' ? 'direct' : 'background', target, request} = input
  if (!properties.action.enum.includes(action)) throw Error('未知操作')
  for (const [name, value] of Object.entries(input)) {
    if (!Object.hasOwn(properties, name) || typeof value !== 'string' ||
        (action !== 'submit' && !['action', 'project', 'id'].includes(name)))
      throw Error('存在多余参数或参数类型错误')
  }
  if (!alias.test(project)) throw Error('工程别名无效')
  if (action === 'status') {
    if (id !== undefined) throw Error('status 不使用任务编号')
    return input
  }
  if (!id || !taskId.test(id)) throw Error('请使用 8 至 80 位 ASCII 字母、数字、下划线或连字符作为任务编号')
  if (action !== 'submit') return {action, id, project}
  if (!properties.layer.enum.includes(layer) || !properties.mode.enum.includes(mode) ||
      !properties.display.enum.includes(display) || !request?.trim() ||
      request.length > properties.request.maxLength) throw Error('缺少有效的路由或正文，或正文超长')
  if (layer === 'tool' ? mode !== 'agent' || display !== 'direct' : display === 'direct')
    throw Error('仅工具调用使用 agent 和 direct 的组合')
  if (layer === 'chat' ? (target ?? 'default') !== 'default' : !target || !alias.test(target))
    throw Error('目标无效')
  if (layer === 'tool' && ['bridge_to_dsh', 'bridge_to_codex'].includes(target))
    throw Error('不允许递归委派')
  return {action, id, project, layer, mode, display, target: target ?? 'default', request}
}

function toolResult(value, isError = false) {
  return {content: [{type: 'text', text: JSON.stringify(value)}], isError}
}

// Each STDIO connection owns its handshake and request IDs. Keep wait calls
// independent so cancellation of a bridge job does not wait for a poll.
export async function serveMcp(input, output, call = callBridge) {
  let initialized = false
  const pending = new Map()
  const write = reply => output.write(JSON.stringify({jsonrpc: '2.0', ...reply}) + '\n')
  const error = (id, code, message) => write({id, error: {code, message}})
  async function dispatch(line) {
    let rpc
    try { rpc = JSON.parse(line) } catch { return error(null, -32700, 'Parse error') }
    if (!isObject(rpc) || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string')
      return error(null, -32600, 'Invalid Request')
    const {method, id, params} = rpc
    if (id === undefined) return
    if (typeof id !== 'string' && !Number.isSafeInteger(id)) return error(null, -32600, 'Invalid id')
    if (pending.has(id)) return error(id, -32600, 'Duplicate request id')
    const send = result => write({id, result})
    if (method === 'initialize') {
      if (initialized || typeof params?.protocolVersion !== 'string') return error(id, -32602, 'Invalid initialize')
      initialized = true
      return send({protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
        capabilities: {tools: {}}, serverInfo: {name: 'ai-bridge', version: '0.2.0'}})
    }
    if (method === 'ping') return send({})
    if (!initialized) return error(id, -32002, 'Not initialized')
    if (method === 'tools/list') return send({tools: [tool]})
    // Desktop also queries empty resource catalogs for tool-only plugins.
    if (method === 'resources/list') return send({resources: []})
    if (method === 'resources/templates/list') return send({resourceTemplates: []})
    if (method !== 'tools/call') return error(id, -32601, 'Method not found')
    if (params?.name !== tool.name) return error(id, -32602, 'Unknown tool')
    if (pending.size >= 64) return error(id, -32000, 'Too many pending requests')
    try {
      if (process.env.AI_BRIDGE_DEPTH) throw Error('不允许递归委派')
      const request = validate(params.arguments)
      const task = Promise.resolve().then(() => call(request))
      pending.set(id, task)
      send(toolResult(await task))
    } catch (e) {
      send(toolResult({error: e?.message || '委派服务不可用'}, true))
    } finally {
      pending.delete(id)
    }
  }
  const lines = createInterface({input, crlfDelay: Infinity})
  for await (const line of lines) {
    if (line.trim()) void dispatch(line)
  }
  await Promise.allSettled(pending.values())
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await serveMcp(process.stdin, process.stdout)
}
