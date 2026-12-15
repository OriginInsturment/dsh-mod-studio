import { randomUUID } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

const service = (ctx, key) => typeof ctx?.get==='function'
  ? ctx.get(key) ?? Object.getOwnPropertyDescriptor(ctx,key)?.value
  : ctx?.[key]
const has = (obj, ...names) => names.every(name => typeof obj?.[name] === 'function')
const nonempty = value => typeof value === 'string' && value.trim().length > 0
const instruction = '仅分析本次提供的文本。禁止使用工具、访问文件、执行命令或再次委派。'

function visibleServices(ctx) {
  const api = service(ctx, 'sessionController')
  const agents = service(ctx, 'agents')
  if (has(api, 'create', 'prompt', 'events', 'wait') && has(agents, 'get')) return { api, agents }
}

function modelSelection(ctx) {
  const value = service(ctx, 'agentDefaultModel')?.currentSelection?.()
  if (!nonempty(value?.provider) || !nonempty(value.model)) return
  const { provider, model, reasoningEffort } = value
  return { provider, model, ...(reasoningEffort === undefined ? {} : { reasoningEffort }) }
}

export async function dshStatus(ctx) {
  const selection = modelSelection(ctx)
  return {
    available: Boolean(visibleServices(ctx)),
    models: selection ? [selection.provider + '/' + selection.model] : [],
    background: Boolean(selection && has(service(ctx, 'llm'), 'prepareCall'))
  }
}

function requireText(text) {
  if (!nonempty(text)) throw Error('DSH 未返回正文。')
  return text
}

// A cancelled operation may still resolve in a provider that ignores its signal.
// Use this only for reads and the tool-free stream, never for prompt admission.
async function abortable(operation, signal) {
  let abort
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(signal.reason)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
  })
  try {
    const result = await Promise.race([operation, cancelled])
    signal.throwIfAborted()
    return result
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

// A model call has no Session, agent loop, history, tool registry or tool dispatcher.
async function background(ctx, prompt, signal, expectedModel) {
  const llm = service(ctx, 'llm')
  const selection = modelSelection(ctx)
  if (!selection || !has(llm, 'prepareCall')) throw Error('DSH 后台模型接口不可用，未发送。')
  if (expectedModel && selection.provider+'/'+selection.model!==expectedModel) throw Error('DSH 模型已变化，未发送。')
  const call = await llm.prepareCall(selection, signal)
  signal.throwIfAborted()
  if (call?.config?.provider !== selection.provider || call.config.model !== selection.model)
    throw Error('DSH 模型与默认选择不符，未发送。')
  const stream = call.stream({
    ...call.config, signal, system: instruction, tools: [],
    messages: [{ id: randomUUID(), role: 'user', source: { kind: 'ai-bridge' },
      content: [{ type: 'text', text: prompt }] }]
  })
  // Some adapters send both deltas and an authoritative block-end.
  const blocks = new Map()
  let finished = false
  for await (const chunk of stream) {
    signal.throwIfAborted()
    if (finished) throw Error('DSH 后台结束后仍有数据。')
    if (chunk.type === 'usage') continue
    if (chunk.type === 'finish') {
      if (chunk.reason?.kind !== 'stop') throw Error('DSH 后台任务未正常完成。')
      finished = true
      continue
    }
    const { type, index } = chunk
    const kind = type === 'block-start' ? chunk.blockType : type === 'block-end' ? chunk.block?.type
      : type === 'text-delta' ? 'text' : type === 'reasoning-delta' ? 'reasoning' : undefined
    if (!['text', 'reasoning'].includes(kind)) throw Error('DSH 后台返回工具调用或未知数据。')
    const block = blocks.get(index) ?? { kind, text: '' }
    if (!Number.isSafeInteger(index) || index < 0 || block.done || block.kind !== kind)
      throw Error('DSH 后台数据块异常。')
    if (kind === 'text' && type !== 'block-start') {
      const text = type === 'block-end' ? chunk.block.text : chunk.text
      if (typeof text !== 'string') throw Error('DSH 文本块异常。')
      block.text = type === 'block-end' ? text : block.text + text
    }
    block.done = type === 'block-end'
    blocks.set(index, block)
  }
  signal.throwIfAborted()
  if (!finished) throw Error('DSH 后台回复中断。')
  return requireText(Array.from(blocks.values(), block => block.text).join(''))
}

function userInputs(events) {
  return events.flatMap(event => {
    if (event.type === 'agent/inbox/spliced') return event.data.inserted
    if (event.type === 'user/message') return [event.data]
    return []
  }).filter(message => ['user', 'retry'].includes(message.source?.kind))
}

function readReply(page, cursor, requestId) {
  if (page?.cursor !== cursor || page.hasMore !== false || !Array.isArray(page.records))
    throw Error('DSH 会话记录不完整。')
  const events = page.records.map(row => row.event)
  const only = type => {
    const found = events.filter(e => e.type === type)
    if (found.length !== 1) throw Error('DSH 会话不是单轮回复。')
    return found[0]
  }
  const start = only('turn/start')
  const input = onlyUserMessage(events)
  const reply = only('assistant/message')
  const end = only('turn/end')
  if (input.data.source.rpcId !== requestId || userInputs(events).some(m => m.source.rpcId !== requestId) ||
      !Number.isSafeInteger(start.data.turn) ||
      !(start.seq < input.seq && input.seq < reply.seq && reply.seq < end.seq) ||
      start.data.turn !== end.data.turn || reply.data.turn !== end.data.turn ||
      end.data.reason?.kind !== 'completed' || reply.surfaceOp !== 'append' || reply.data.interrupted)
    throw Error('DSH 会话与本次请求不符或未正常结束。')
  const parts = reply.data.message.content
  if (events.some(e => e.type === 'tool/call') ||
      parts.some(p => p.type !== 'reasoning' && (p.type !== 'text' || typeof p.text !== 'string')))
    throw Error('DSH 文本任务出现工具或非文本结果。')
  return requireText(parts.filter(p => p.type === 'text').map(p => p.text).join(''))
}

function onlyUserMessage(events) {
  const inputs = events.filter(e => e.type === 'user/message' && ['user', 'retry'].includes(e.data.source?.kind))
  if (inputs.length !== 1 || inputs[0].data.source.kind !== 'user') throw Error('DSH 会话输入不唯一。')
  return inputs[0]
}

async function settle(agent, requestId, cancel) {
  let timer
  try {
    // Never clear another user's queue if they took over the visible session.
    const inputs = userInputs(agent.session.snapshotEvents())
    if (cancel && inputs.length && inputs.every(m => m.source.rpcId === requestId))
      agent.cancel({ kind: 'user' }, { keepInbox: false })
    await Promise.race([agent.whenIdle(), new Promise((_, reject) => {
      timer = setTimeout(reject, 3000)
    })])
    if (agent.status !== 'idle' || agent.inbox.hasPending) throw Error()
  } catch {
    throw Error('DSH 停止未确认，保留会话工具限制。')
  } finally {
    clearTimeout(timer)
  }
}

async function visible(ctx, prompt, cwd, signal, onSession) {
  const services = visibleServices(ctx)
  if (!services) throw Error('DSH 独立聊天接口不可用，未发送。')
  const { api, agents } = services
  if (!nonempty(cwd) || !isAbsolute(cwd) || (await readdir(cwd)).length)
    throw Error('DSH 文本任务需要独立空目录，未发送。')
  signal.throwIfAborted()
  const { sessionId } = await api.create({ cwd })
  if (!nonempty(sessionId)) throw Error('DSH 没有返回新会话编号。')
  await onSession?.(sessionId)
  signal.throwIfAborted()
  const agent = agents.get(sessionId)
  const tools = agent?.ctx?.tools
  if (agent?.id !== sessionId || !has(agent, 'cancel', 'whenIdle') ||
      !has(agent.session, 'snapshotEvents') || !has(tools, 'restrict', 'guard', 'getAll') ||
      agent.status !== 'idle' || !agent.inbox || agent.inbox.hasPending ||
      agent.session.snapshotEvents().some(e => ['turn/start', 'user/message'].includes(e.type)))
    throw Error('DSH 无法确认新会话及工具隔离，未发送。')
  const requestId = randomUUID()
  const restore = tools.restrict({ allow: [] })
  let unguard, sent = false, idle = false
  try {
    unguard = tools.guard(() => instruction)
    if (typeof restore !== 'function' || typeof unguard !== 'function' || tools.getAll(agent).length !== 0)
      throw Error('DSH 不能关闭全部工具，未发送。')
    signal.throwIfAborted()
    sent = true
    const receipt = await api.prompt({ sessionId, requestId, mode: 'queue',
      content: [{ type: 'text', text: instruction + '\n\n' + prompt }] }, signal)
    if (receipt?.accepted !== true) throw Error('DSH 未确认接收请求。')
    for (;;) {
      signal.throwIfAborted()
      const wait = api.wait({ sessionId, timeoutMs: 30000, maxMessages: 1 }, signal)
      const { reason, state } = await abortable(wait, signal)
      if (reason === 'timeout') continue
      if (reason !== 'idle' || !Number.isSafeInteger(state?.cursor)) throw Error('DSH 需要额外输入或状态异常。')
      idle = true
      const read = api.events({ address: { kind: 'session', sessionId },
        throughSeq: state.cursor, maxMessages: 64 }, signal)
      return readReply(await abortable(read, signal), state.cursor, requestId)
    }
  } finally {
    if (sent) await settle(agent, requestId, !idle)
    try { unguard?.() } finally { restore?.() }
  }
}

export async function runDsh(ctx, { prompt, mode, display, cwd, signal, onSession, expectedModel }) {
  if (mode !== 'text') throw Error('DSH 无法按任务隔离代理的工程、命令和工具，未发送。')
  if (!nonempty(prompt)) throw Error('任务正文不能为空。')
  const timeout = AbortSignal.timeout(15 * 60_000)
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout
  stop.throwIfAborted()
  if (display === 'background') return abortable(background(ctx, prompt, stop, expectedModel), stop)
  if (display !== 'visible') throw Error('未知的 DSH 展示方式，未发送。')
  const result = await visible(ctx, prompt, cwd, stop, onSession)
  stop.throwIfAborted()
  return result
}
