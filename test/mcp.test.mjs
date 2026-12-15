import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Readable, PassThrough} from 'node:stream'
import {inputSchema, serveMcp} from '../mcp.mjs'

const rpc = (id, method, params) => ({jsonrpc: '2.0', id, method, params})
const init = rpc(0, 'initialize', {protocolVersion: '2025-06-18', clientInfo: {name: 'mock', version: '1'}, capabilities: {}})
const notify = rpc(undefined, 'notifications/initialized')
const job = 'TASK_0001'
const tool = (id, args) => rpc(id, 'tools/call', {name: 'bridge_to_dsh', arguments: args})
async function exchange(items, call = async args => args) {
  const data = Buffer.from(items.map(i => typeof i === 'string' ? i : JSON.stringify(i)).join('\r\n') + '\n')
  const output = new PassThrough()
  let result = ''
  output.setEncoding('utf8').on('data', chunk => { result += chunk })
  const chunks = []
  for (let i = 0; i < data.length; i += 5) chunks.push(data.subarray(i, i + 5))
  await serveMcp(Readable.from(chunks), output, call)
  return result.trim().split('\n').map(s => JSON.parse(s))
}
const content = row => JSON.parse(row.result.content[0].text)

test('桌面端探测资源目录时返回空清单，不向 DSH 提交任务', async () => {
  const [,list,templates] = await exchange([init,notify,rpc(1,'resources/list'),rpc(2,'resources/templates/list')],assert.fail)
  assert.deepEqual(list.result,{resources:[]})
  assert.deepEqual(templates.result,{resourceTemplates:[]})
})

test('MCP 握手、通知、ping、发现和共享参数定义', async () => {
  const replies = await exchange([init, notify, rpc(1, 'ping'), rpc(2, 'tools/list')])
  assert.deepEqual(replies.map(row => row.id), [0, 1, 2])
  assert.equal(replies[0].result.protocolVersion, '2025-06-18')
  assert.deepEqual(replies[1].result, {})
  assert.equal(replies[2].result.tools[0].name, 'bridge_to_dsh')
  assert.deepEqual(replies[2].result.tools[0].inputSchema, inputSchema)
})

test('五种操作由调用方传递同一编号，默认只读后台，不改写材料', async () => {
  const args = ['status', 'submit', 'get', 'wait', 'cancel'].map(action =>
    ({action, ...(action !== 'status' && {id: job}), ...(action === 'submit' && {request: '换行\n材料✓'})}))
  const replies = await exchange([init, notify, ...args.map((arg, i) => tool(i + 1, arg))])
  assert.equal(replies.length, 6)
  assert.deepEqual(content(replies[1]), {action: 'status'})
  assert.deepEqual(content(replies[2]), {...args[1], project: 'default', layer: 'chat', mode: 'text',
    display: 'background', target: 'default'})
  for (let i = 2; i < args.length; i++) assert.deepEqual(content(replies[i + 1]), {...args[i], project: 'default'})
})

test('开放的技能与直接工具保留路由', async () => {
  const common = {action: 'submit', project: 'demo', request: '{}'}
  const skill = {...common, id: 'skill-123', layer: 'skill', mode: 'text', display: 'visible', target: 'review'}
  const direct = {...common, id: 'tool-123', layer: 'tool', mode: 'agent', display: 'direct', target: 'bridge_status'}
  const [, first, second] = await exchange([init, notify, tool(1, skill), tool(2, direct)])
  assert.deepEqual(content(first), skill)
  assert.deepEqual(content(second), direct)
})

test('无效消息、非法参数和递归请求均不送达客户端', async () => {
  let calls = 0
  const bad = [{id: undefined}, {id: 'too'}, {project: '..'}, {mode: 'admin'}, {display: 'direct'},
    {depth: 0}, {from: 'dsh'}, {layer: 'tool', target: 'bridge_to_codex'}, {layer: 'skill'}, {request: ' '}]
  const replies = await exchange(['{', tool(42, {action: 'status'}), init, notify,
    ...bad.map((fields, i) => tool(i + 1, {action: 'submit', id: job, request: '测试', ...fields}))],
    () => { calls++ })
  assert.equal(replies[0].error.code, -32700)
  assert.equal(replies[1].error.code, -32002)
  assert.ok(replies.slice(3).every(row => row.result.isError))
  assert.equal(calls, 0)
})

test('等待期间可发起独立取消请求，回复按 RPC 编号归属', {timeout: 2000}, async () => {
  let resume
  const wait = new Promise(resolve => { resume = resolve })
  const replies = await exchange([init, tool('a', {action: 'wait', id: job}), tool('b', {action: 'cancel', id: job})],
    async args => {
      if (args.action === 'wait') return wait
      resume({status: 'cancelled'})
      return {status: 'cancelling'}
    })
  assert.equal(content(replies.find(r => r.id === 'a')).status, 'cancelled')
  assert.equal(content(replies.find(r => r.id === 'b')).status, 'cancelling')
})

test('阻止受委派进程调用桥，服务异常返回工具级错误', async () => {
  const request = [init, notify, tool(1, {action: 'status'})]
  let count = 0
  const unavailable = async () => { count++; throw Error('DSH 不可用') }
  const original = process.env.AI_BRIDGE_DEPTH
  try {
    process.env.AI_BRIDGE_DEPTH = '1'
    const [, denied] = await exchange(request, unavailable)
    assert.equal(denied.result.isError, true)
    assert.equal(count, 0)
  } finally {
    if (original === undefined) delete process.env.AI_BRIDGE_DEPTH
    else process.env.AI_BRIDGE_DEPTH = original
  }
  const [, failed] = await exchange(request, unavailable)
  assert.equal(failed.result.isError, true)
  assert.equal(content(failed).error, 'DSH 不可用')
  assert.equal(count, 1)
})

test('插件入口和 Skill 均可从插件根目录解析', async () => {
  const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8')
  const manifest = JSON.parse(await read('.codex-plugin/plugin.json'))
  const config = JSON.parse(await read(manifest.mcpServers))
  assert.equal(config.$schema,'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json')
  const server = config.mcpServers.ai_bridge
  assert.equal(server.type,'stdio')
  assert.equal(server.command, 'node')
  assert.equal(server.args[0], '$' + '{PLUGIN_ROOT}/mcp.mjs')
  assert.match(await read(manifest.skills + 'bridge-to-dsh/SKILL.md'), /^---\r?\nname: bridge-to-dsh\r?\ndescription: [^\r\n]+\r?\n---/)
})
