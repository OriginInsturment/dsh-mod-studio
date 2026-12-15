import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { dshStatus, runDsh } from '../dsh.mjs'

const route = { provider: 'fixture', model: 'sample', reasoningEffort: 'high' }
const task = { mode: 'text', display: 'background', prompt: 'sample text' }
const delta = { type: 'text-delta', index: 1, text: 'hello' }
const stop = { type: 'finish', reason: { kind: 'stop' } }
function backend(chunks) {
  const calls = []
  const ctx = {
    agentDefaultModel: { currentSelection: () => route },
    llm: { async prepareCall(config, signal) {
      assert.deepEqual(config, route)
      return { config, async *stream(options) {
        assert.equal(options.signal, signal)
        calls.push(options)
        yield* chunks
      } }
    } },
    sessionController: { create: assert.fail }
  }
  return { ctx, calls }
}

test('Studio rejects a changed provider before starting the approved call',async()=>{
  const {ctx,calls}=backend([delta,stop])
  await assert.rejects(runDsh(ctx,{...task,expectedModel:'other/sample'}),/模型已变化/)
  assert.equal(calls.length,0)
})
test('background uses only the selected route and one message, omits reasoning and duplicate deltas', async () => {
  const { ctx, calls } = backend([
    { type: 'reasoning-delta', index: 0, text: 'private' },
    { type: 'block-start', blockType: 'text', index: 1 },
    delta, { type: 'block-end', index: 1, block: { type: 'text', text: 'hello!' } },
    { type: 'usage' }, stop
  ])
  assert.deepEqual(await dshStatus(ctx), { available: false, background: true, models: ['fixture/sample'] })
  assert.equal(await runDsh(ctx, { ...task, onSession: assert.fail }), 'hello!')
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].tools, [])
  assert.equal(calls[0].sessionId, undefined)
  assert.equal(calls[0].messages.length, 1)
  assert.equal(calls[0].messages[0].content[0].text, task.prompt)
})

test('incomplete, tool, failed and mixed streams are rejected', async () => {
  for (const chunks of [[delta], [stop], [delta, stop, delta], [delta, { type: 'tool-call-delta' }, stop],
    [delta, { type: 'finish', reason: { kind: 'max-tokens' } }]]) {
    const { ctx, calls } = backend(chunks)
    await assert.rejects(runDsh(ctx, task))
    assert.equal(calls.length, 1)
  }
})

test('no fallback or work after cancellation, route mismatch or unsupported mode', async () => {
  const { ctx, calls } = backend([delta, stop])
  await assert.rejects(runDsh(ctx, { ...task, signal: AbortSignal.abort() }), { name: 'AbortError' })
  for (const display of ['visible', 'background'])
    await assert.rejects(runDsh(ctx, { ...task, mode: 'agent', display }), /隔离/)
  ctx.llm.prepareCall = () => ({ config: { ...route, model: 'other' }, stream: assert.fail })
  await assert.rejects(runDsh(ctx, task), /选择/)
  assert.equal(calls.length, 0)
})

async function chat(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'bridge-test-'))
  t.after(() => rmdir(cwd))
  const trace = [], history = []
  const sessionId = 'sample'
  const options = { ...task, cwd, display: 'visible', onSession: id => trace.push(id) }
  const tools = {
    guard(fn) {
      assert.ok(fn())
      trace.push('guard')
      return () => trace.push('unguard')
    },
    restrict(mask) {
      assert.deepEqual(mask, { allow: [] })
      trace.push('restrict')
      return () => trace.push('restore')
    },
    getAll: () => []
  }
  const agent = {
    id: sessionId, status: 'idle', inbox: { hasPending: false }, ctx: { tools },
    session: { snapshotEvents: () => history.slice() },
    cancel(_reason, options) {
      assert.equal(options.keepInbox, false)
      trace.push('cancel')
    },
    async whenIdle() { trace.push('settled') }
  }
  const api = {
    async create(req) {
      assert.deepEqual(req, { cwd })
      trace.push('create')
      return { sessionId }
    },
    async prompt(req) {
      assert.equal(req.sessionId, sessionId)
      assert.equal(req.mode, 'queue')
      assert.ok(req.requestId)
      trace.push('prompt')
      const input = { source: { kind: 'user', rpcId: req.requestId } }
      history.push(
        { seq: 0, type: 'agent/inbox/spliced', data: { inserted: [input] } },
        { seq: 1, type: 'turn/start', data: { turn: 1 } },
        { seq: 2, type: 'user/message', data: input },
        { seq: 3, type: 'assistant/message', surfaceOp: 'append', data: {
          turn: 1, message: { content: [{ type: 'reasoning', text: 'private' }, { type: 'text', text: 'ok' }] }
        } },
        { seq: 4, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } }
      )
      return { accepted: true }
    },
    async wait() { return { reason: 'idle', state: { cursor: 5 } } },
    async events(req) {
      assert.equal(req.address.sessionId, sessionId)
      assert.equal(req.throughSeq, 5)
      return { cursor: 5, records: history.map(event => ({ event })), hasMore: false }
    }
  }
  const services = { sessionController: api, agents: new Map([[sessionId, agent]]) }
  return { ctx: { get: key => services[key] }, options, api, agent, history, tools, trace }
}

test('visible chat binds the reply to a fresh isolated request', async t => {
  const { ctx, options, trace } = await chat(t)
  assert.deepEqual(await dshStatus(ctx), { available: true, background: false, models: [] })
  await assert.rejects(runDsh(ctx, task), /后台/)
  assert.equal(await runDsh(ctx, options), 'ok')
  assert.deepEqual(trace, ['create', 'sample', 'restrict', 'guard', 'prompt', 'settled', 'unguard', 'restore'])
})

test('remaining root tools block delivery', async t => {
  const { ctx, options, tools, trace } = await chat(t)
  tools.getAll = () => [{ name: 'run_code' }]
  await assert.rejects(runDsh(ctx, options), /关闭全部工具/)
  assert.ok(!trace.includes('prompt'))
})

test('rejects wrong request, additional turn, tool, interruption and truncated page', async t => {
  for (const change of [
    events => { events[2].data.source.rpcId = 'other' },
    events => events.push(events[1]),
    events => events.push({ type: 'tool/call' }),
    events => { events[3].data.interrupted = true },
    (_events, page) => { page.hasMore = true }
  ]) {
    const { ctx, options, api, history } = await chat(t)
    const read = api.events
    api.events = async req => {
      const page = await read(req)
      change(history, page)
      page.records = history.map(event => ({ event }))
      return page
    }
    await assert.rejects(runDsh(ctx, options))
  }
})

test('cancels the owned queue and drops late replies', async t => {
  const { ctx, options, api, trace } = await chat(t)
  const controller = new AbortController()
  api.wait = async () => { controller.abort(); return { reason: 'idle', state: { cursor: 5 } } }
  await assert.rejects(runDsh(ctx, { ...options, signal: controller.signal }), { name: 'AbortError' })
  assert.deepEqual(trace.slice(-4), ['cancel', 'settled', 'unguard', 'restore'])
})

test('a blocked stream or wait cannot hold the caller after cancellation', async t => {
  for (const display of ['visible', 'background']) {
    const { ctx, options, api } = await chat(t)
    const controller = new AbortController()
    const hang = () => {
      queueMicrotask(() => controller.abort())
      return new Promise(() => {})
    }
    api.wait = hang
    ctx.agentDefaultModel = { currentSelection: () => route }
    ctx.llm = { prepareCall: config => ({ config, async *stream() { await hang() } }) }
    await assert.rejects(runDsh(ctx, { ...options, display, signal: controller.signal }), { name: 'AbortError' })
  }
})

test('takeover prevents clearing another request', async t => {
  const { ctx, options, history, api, trace } = await chat(t)
  api.wait = async () => {
    history.push({ type: 'user/message', data: { source: { kind: 'user', rpcId: 'other' } } })
    return { reason: 'input-required' }
  }
  await assert.rejects(runDsh(ctx, options), /额外输入/)
  assert.ok(!trace.includes('cancel'))
})

test('bounded cleanup leaves restrictions active if idle cannot be confirmed', async t => {
  const { ctx, options, agent, api, trace } = await chat(t)
  api.wait = async () => ({ reason: 'input-required' })
  agent.whenIdle = () => new Promise(() => {})
  await assert.rejects(runDsh(ctx, options), /停止未确认/)
  assert.equal(trace.at(-1), 'cancel')
})
