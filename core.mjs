import {createHash} from 'node:crypto'
// Offline protocol prototype. The host supplies trusted scoped adapters and a
// per-task grant. Never deserialize adapters or grants from model messages.
export function createBridge(hosts) {
  const records = new Map()
  function submit(grant, request) {
    const g = structuredClone(grant)
    const { id, from, project, layer, mode, display, target, depth } = g
    const to = { codex: 'dsh', dsh: 'codex' }[from]
    if (!['codex','dsh'].includes(from) || depth !== 0 ||
        ![id,project,target].every(x => typeof x === 'string' && x.trim()) ||
        !['chat','tool','skill'].includes(layer) || !['text','agent'].includes(mode) ||
        !(layer === 'tool' ? display === 'direct' && mode === 'agent' : ['background','visible'].includes(display)))
      throw Error('任务授权不完整或不允许再次委派')
    if (typeof request !== 'string' || !request.trim()) throw Error('任务正文不能为空')
    const key = JSON.stringify([from,project,id])
    const fingerprint = createHash('sha256').update(JSON.stringify([g,request])).digest('hex')
    const existing = records.get(key)
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw Error('原任务编号不能改换请求或权限')
      return existing.handle
    }
    const adapter = hosts[to]
    const route = [layer,target,mode,display]
    const matches = adapter.catalog.filter(item => JSON.stringify(item.route) === JSON.stringify(route))
    if (matches.length !== 1) throw Error('能力不可用或存在歧义，未发送')
    const endpoint = matches[0]
    const delegated = {...g,depth:1}
    const controller = new AbortController()
    let status = 'queued'
    const result = Promise.resolve().then(async () => {
      try {
        controller.signal.throwIfAborted()
        if (await endpoint.canEnforce(structuredClone(delegated)) !== true)
          throw Error('接收端无法落实权限，未发送')
        controller.signal.throwIfAborted()
        status = 'running'
        const reply = await endpoint.run({grant:delegated,request,signal:controller.signal})
        controller.signal.throwIfAborted()
        if (reply?.id !== id || reply.project !== project || reply.host !== to ||
            reply.status !== 'completed' || typeof reply.text !== 'string' || !reply.text.trim())
          throw Error('缺少匹配的本轮完成回执')
        status = 'completed'
        return reply.text
      } catch (err) {
        status = status === 'queued' ? 'not-sent' : 'unknown'
        throw err
      }
    })
    const handle = Object.freeze({ result, status:()=>status, cancel() {
      if (['queued','running'].includes(status)) {
        status = 'cancelling'
        controller.abort()
      }
    } })
    records.set(key,{fingerprint,handle})
    return handle
  }
  return {submit}
}

// Only use host-provided agent lookup options, never a path from the task.
export async function loadDshSkill(skills, lookup, {name,provider,source}, usable) {
  const allowed = row => row?.name === name && row.provider === provider &&
    row.source === source && row.invocation?.modelInvocable === true && usable(row) === true
  if ((await skills.list(lookup)).filter(allowed).length !== 1) throw Error('Skill 不可用')
  const selected = await skills.get(name,lookup)
  if (!allowed(selected) || !selected.content?.trim()) throw Error('Skill 已变化或不允许模型调用')
  return selected.content
}
