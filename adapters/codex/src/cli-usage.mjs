import {spawn} from 'node:child_process'
import {mkdtemp, rmdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {cliPath, cliEnvironment} from './ai-runner.mjs'
import {cliProfile,checkProfile,mcpOverrides} from './cli-profile.mjs'

const unavailable = () => ({available:false, exhausted:false, windows:[]})
const maxBytes = 256 * 1024

function usageSummary(result) {
  const byId = result?.rateLimitsByLimitId
  const bucket = byId == null && result?.rateLimits?.limitId === 'codex'
    ? result.rateLimits : byId?.codex
  if (!bucket || (bucket.limitId != null && bucket.limitId !== 'codex')) return unavailable()
  const windows = []
  for (const entry of [bucket.primary, bucket.secondary]) {
    if (!entry) continue
    const {windowDurationMins:minutes, usedPercent, resetsAt} = entry
    if (Number.isSafeInteger(minutes) && minutes > 0 && Number.isFinite(usedPercent) && usedPercent >= 0 &&
        Number.isSafeInteger(resetsAt) && resetsAt > 0 && resetsAt <= 253402300799) {
      windows.push({minutes, usedPercent, resetsAt})
    }
  }
  if (!windows.length) return unavailable()
  // Unknown or inconsistent credit information must never prevent a send.
  const credits = bucket.credits
  const empty = credits?.hasCredits === false && credits.unlimited === false &&
    (credits.balance == null || credits.balance === 0 ||
     (typeof credits.balance === 'string' && /^0(?:\.0+)?$/.test(credits.balance)))
  const exhausted = empty && windows.some(w => w.usedPercent >= 100 && w.resetsAt > Date.now()/1000)
  return {available:true, exhausted, windows}
}

function readLimits(child, signal, timeoutMs) {
  return new Promise(resolve => {
    let done = false, expected = 1, bytes = 0, pending = ''
    const fail = () => finish(unavailable())
    const timer = setTimeout(fail, timeoutMs)
    function finish(value, closed = false) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', fail)
      if (closed) return resolve(value)
      // Windows can retain the cwd lock until the process has actually exited.
      const fallback = setTimeout(() => resolve(value), 500)
      child.once('close', () => {
        clearTimeout(fallback)
        resolve(value)
      })
      child.stdin.end()
      if (child.exitCode == null && !child.killed) {
        try { child.kill('SIGKILL') } catch { /* Already exiting. */ }
      }
    }
    function send(message) {
      if (done) return
      try { child.stdin.write(JSON.stringify(message)+'\n') } catch { fail() }
    }
    child.on('error', fail)
    child.once('close', () => finish(unavailable(), true))
    child.stdin.on('error', fail)
    child.stdout.on('error', fail)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      if (done) return
      bytes += Buffer.byteLength(chunk)
      if (bytes > maxBytes) return fail()
      const lines = (pending + chunk).split('\n')
      pending = lines.pop()
      for (const line of lines) {
        if (!line.trim()) continue
        let reply
        try { reply = JSON.parse(line) } catch { return fail() }
        if (reply?.method || reply?.id !== expected) continue
        if (reply.error || !reply.result || typeof reply.result !== 'object' || Array.isArray(reply.result)) return fail()
        if (expected === 2) return finish(usageSummary(reply.result))
        expected = 2
        send({method:'initialized'})
        send({id:2, method:'account/rateLimits/read'})
      }
    })
    signal?.addEventListener('abort', fail, {once:true})
    if (signal?.aborted) return fail()
    send({id:1, method:'initialize', params:{
      clientInfo:{name:'studio_usage', version:'1.0.0'}, capabilities:{experimentalApi:true}
    }})
  })
}

// One isolated, uncached check. No account data or CLI diagnostics leave this module.
export async function cliUsage({signal} = {}, {launch = spawn, executable = cliPath, timeoutMs = 8000} = {}) {
  let cwd
  try {
    if (signal?.aborted) return unavailable()
    const binary = executable()
    cwd = await mkdtemp(path.join(tmpdir(), 'studio-usage-'))
    if (signal?.aborted) return unavailable()
    const profile=cliProfile(),env=cliEnvironment()
    const mcp=await mcpOverrides({binary,launch,cwd,env,signal,profile})
    checkProfile(profile)
    if(signal?.aborted)return unavailable()
    const args = [...mcp,'--disable','plugins','--disable','apps','--disable','hooks',
      'app-server','--listen','stdio://']
    const child = launch(binary, args, {
      cwd, env, windowsHide:true, shell:false, stdio:['pipe','pipe','ignore']
    })
    return await readLimits(child, signal, timeoutMs)
  } catch {
    return unavailable()
  } finally {
    if (cwd) await rmdir(cwd).catch(()=>{})
  }
}
