import {mcpOverrides,cliProfile} from './cli-profile.mjs'
import childProcess from 'node:child_process'
import {existsSync} from 'node:fs'
import {lstat, mkdtemp, readFile, realpath, rmdir, stat} from 'node:fs/promises'
import {homedir, tmpdir} from 'node:os'
import {delimiter, isAbsolute, join, parse} from 'node:path'

// Resolve before changing cwd. Never run a .cmd shim or search the delegated
// workspace for an executable. Only the host controls the installation path.
function executable() {
  const {AI_BRIDGE_CODEX_BIN, APPDATA, PATH} = process.env
  const win = process.platform === 'win32'
  const candidates = []
  if (win && APPDATA) {
    const scope = join(APPDATA, 'npm/node_modules/@openai')
    const cpu = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
    for (const root of [join(scope, 'codex/node_modules/@openai'), scope]) {
      const vendor = join(root, 'codex-win32-' + process.arch, 'vendor', cpu + '-pc-windows-msvc')
      for (const folder of ['bin', 'codex']) candidates.push(join(vendor, folder, 'codex.exe'))
    }
  }
  for (const dir of (PATH || '').split(delimiter)) {
    if (isAbsolute(dir)) candidates.push(join(dir, win ? 'codex.exe' : 'codex'))
  }
  const path = AI_BRIDGE_CODEX_BIN || candidates.find(p => isAbsolute(p) && existsSync(p))
  if (!path || !isAbsolute(path)) throw Error('未找到 Codex CLI，可用 AI_BRIDGE_CODEX_BIN 指定绝对路径')
  return path
}

function environment() {
  const keys = ['PATH', 'SystemRoot', 'WINDIR', 'PATHEXT', 'USERPROFILE', 'HOME', 'APPDATA',
    'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'CODEX_HOME', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY']
  const env = {AI_BRIDGE_DEPTH: '1'}
  for (const key of keys) if (process.env[key]) env[key] = process.env[key]
  return env
}

const modelName = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/
const validModel = value => typeof value === 'string' && modelName.test(value)
const efforts = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']

// Local suggestions only. A cached model may no longer be available.
// The catalog's default_reasoning_level does not identify the user's settings.
async function catalogOptions() {
  try {
    const home = process.env.CODEX_HOME || join(homedir(), '.codex')
    if (!isAbsolute(home)) return []
    const file = join(home, 'models_cache.json')
    const info = await lstat(file)
    if (!info.isFile() || info.nlink !== 1 || info.size > 16 * 1024 * 1024) return []
    const {models} = JSON.parse(await readFile(file, 'utf8'))
    const options = new Map()
    for (const entry of models) {
      const id = entry?.slug
      if (entry?.visibility !== 'list' || entry.hidden === true || !validModel(id) || options.has(id)) continue
      const name = entry.display_name
      const label = typeof name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9 ._()-]{0,127}$/.test(name) ? name : id
      const levels = entry.supported_reasoning_levels
      const supported = Array.isArray(levels) ? efforts.filter(e => levels.some(level => level?.effort === e)) : []
      options.set(id, {id, label, efforts: supported})
    }
    return [...options.values()]
  } catch { return [] }
}

export async function codexStatus() {
  const unavailable = {available: false, models: []}
  try {
    const loggedIn = await new Promise(resolve => {
      const cli = childProcess.spawn(executable(), ['login', 'status'], {
        cwd: tmpdir(), env: environment(), windowsHide: true, stdio: 'ignore', timeout: 5000, killSignal: 'SIGKILL'
      })
      cli.once('error', () => resolve(false))
      cli.once('close', code => resolve(code === 0))
    })
    if (!loggedIn) return unavailable
  } catch { return unavailable }

  const modelOptions = await catalogOptions()
  const status = {available: true, models: modelOptions.map(row => row.id)}
  // Preserve the legacy response for caches with only model slugs.
  if (modelOptions.some(row => row.efforts.length || row.label !== row.id)) status.modelOptions = modelOptions
  return status
}

function options(text, background, model, effort) {
  const args = ['--ask-for-approval', 'never', 'exec', '--json', '--skip-git-repo-check',
    '--strict-config', '--sandbox', text ? 'read-only' : 'workspace-write',
    '--enable', 'skip_host_skill_discovery']
  if (background) args.push('--ephemeral', '-c', 'history.persistence="none"')
  if (model) args.push('--model', model)
  if (effort) args.push('-c', 'model_reasoning_effort="' + effort + '"')
  const disable = ['plugins', 'apps', 'hooks', 'memories', 'browser_use', 'browser_use_external',
    'computer_use', 'in_app_browser', 'multi_agent', 'multi_agent_v2', 'image_generation',
    'shell_snapshot', 'workspace_dependencies', 'code_mode', 'code_mode_host', 'daemon_auto_start']
  if (text) disable.push('shell_tool', 'view_image', 'unified_exec', 'sleep_tool')
  for (const feature of disable) args.push('--disable', feature)
  const settings = ['web_search="disabled"', 'project_doc_max_bytes=0',
    'shell_environment_policy.inherit="none"']
  if (text) {
    settings.push('developer_instructions="Respond only to the supplied text. Never use tools or delegate."')
  } else {
    settings.push('sandbox_workspace_write.network_access=false',
      'sandbox_workspace_write.exclude_slash_tmp=true', 'sandbox_workspace_write.exclude_tmpdir_env_var=true',
      'shell_environment_policy.set.AI_BRIDGE_DEPTH="1"',
      'developer_instructions="Work only inside the authorized workspace. Never delegate or use the network."')
    if (process.platform === 'win32') settings.push('windows.sandbox="elevated"')
  }
  for (const setting of settings) args.push('-c', setting)
  return [...args, '-']
}

function reportedUsage(usage) {
  const count = n => Number.isSafeInteger(n) && n >= 0
  if (!count(usage?.input_tokens) || !count(usage.output_tokens)) return
  const result = {inputTokens: usage.input_tokens, outputTokens: usage.output_tokens}
  if (count(usage.cached_input_tokens) && usage.cached_input_tokens <= usage.input_tokens)
    result.cachedInputTokens = usage.cached_input_tokens
  return result
}

function execute(args, cwd, prompt, signal, onSession, text, onAdmission) {
  return new Promise((resolve, reject) => {
    const cli = childProcess.spawn(executable(), args, {
      cwd, env: environment(), windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'ignore']
    })
    let failure, session, notified, stopTimer, closed = false
    const receipt = {}
    let started = false, completed = false, answer = '', buffer = '', bytes = 0
    const stop = error => {
      if (failure) return
      failure = error || Error('Codex 任务中断')
      if (closed) return reject(failure)
      stopTimer = setTimeout(() => {
        signal.removeEventListener('abort', abort)
        reject(Error('Codex 停止未确认，请核对本次任务及已写入的文件'))
      }, 3000)
      cli.kill('SIGKILL')
    }
    const abort = () => stop(signal.reason)
    const invalid = Error('Codex 未返回匹配的单轮完成事件和最终正文')
    const line = raw => {
      if (!raw.trim() || failure) return
      let event
      try { event = JSON.parse(raw) } catch { return stop(invalid) }
      if (!event?.type || completed || (session && event.thread_id && session !== event.thread_id))
        return stop(invalid)
      // Never infer the actual model from a request, a warning or generated prose.
      if (['thread.started', 'turn.started', 'turn.completed'].includes(event.type)) {
        const model = event.model ?? event.model_slug
        if (validModel(model)) receipt.reportedModel = model
      }
      switch (event.type) {
        case 'thread.started':
          if (session || typeof event.thread_id !== 'string' ||
              !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(event.thread_id)) return stop(invalid)
          session = event.thread_id
          if (onSession) {
            try { notified = Promise.resolve(onSession(session)).catch(stop) } catch (error) { stop(error) }
          }
          break
        case 'turn.started':
          if (!session || started) return stop(invalid)
          started = true
          break
        case 'item.started':
        case 'item.updated':
        case 'item.completed': {
          const item = event.item
          // CLI 0.174 emits these configuration notices as error items before
          // the turn. Never exempt errors during generation or enable tools.
          if (session && !started && event.type === 'item.completed' && item?.type === 'error' &&
              typeof item.message === 'string' && (
                item.message.startsWith('Under-development features enabled: skip_host_skill_discovery. Under-development features are incomplete') ||
                /^Model metadata for `[A-Za-z0-9._-]{1,128}` not found\. Defaulting to fallback metadata; this can degrade performance and cause issues\.$/.test(item.message) ||
                item.message === 'Code Mode is unavailable because code-mode host is disabled. Code mode will fail closed; enable `features.code_mode_host` and install `codex-code-mode-host`.'
              )) break
          if (!started || !item?.type) return stop(invalid)
          if (['mcp_tool_call', 'collab_tool_call', 'web_search'].includes(item.type) ||
              (text && !['agent_message', 'reasoning'].includes(item.type)))
            return stop(Error('Codex 报告未授权工具调用，已请求停止，请检查本次任务'))
          if (event.type === 'item.completed' && item.type === 'agent_message')
            answer = item.phase === 'commentary' || typeof item.text !== 'string' ? '' : item.text
          break
        }
        case 'turn.completed': {
          if (!started || !answer.trim()) return stop(invalid)
          const usage = reportedUsage(event.usage)
          if (usage) receipt.usage = usage
          completed = true
          break
        }
        case 'turn.failed':
        case 'error':
          stop(Error('Codex 执行失败，未自动重试'))
          break
      }
    }
    cli.once('error', () => { failure ??= Error('无法启动或控制 Codex CLI') })
    cli.stdin.once('error', () => stop(Error('未能写入 Codex 任务')))
    cli.stdout.once('error', () => stop(invalid))
    cli.stdout.setEncoding('utf8')
    cli.stdout.on('data', chunk => {
      if (failure) return
      bytes += Buffer.byteLength(chunk)
      if (bytes > 16 * 1024 * 1024) return stop(Error('Codex 输出超限'))
      const lines = (buffer + chunk).split('\n')
      buffer = lines.pop()
      for (const raw of lines) line(raw)
    })
    cli.once('close', async code => {
      closed = true
      clearTimeout(stopTimer)
      line(buffer)
      if (notified && !failure) await notified
      signal.removeEventListener('abort', abort)
      if (failure || code !== 0 || !completed) reject(failure || invalid)
      else resolve(receipt.reportedModel || receipt.usage ? {text: answer, ...receipt} : answer)
    })
    signal.addEventListener('abort', abort, {once: true})
    try {
      signal.throwIfAborted()
      onAdmission?.()
      signal.throwIfAborted()
      cli.stdin.end(prompt)
    } catch(error) { stop(error) }
  })
}

// cwd is a trusted host grant to the entire scratch workspace. Codex's
// workspace-write restricts writes, not reads or the set of shell commands.
// Do not use agent mode for untrusted jobs requiring stronger isolation.
export async function runCodex({prompt, mode, display, cwd, signal, onSession, onAdmission, model='', effort='', profile=cliProfile()}) {
  const timeout = AbortSignal.timeout(15 * 60_000)
  const cancellation = signal ? AbortSignal.any([signal, timeout]) : timeout
  cancellation.throwIfAborted()
  if (process.env.AI_BRIDGE_DEPTH) throw Error('不允许递归委派')
  if (typeof prompt !== 'string' || !prompt.trim() || !['text', 'agent'].includes(mode) ||
      !['background', 'visible'].includes(display) ||
      (model !== '' && !validModel(model)) || (effort !== '' && !efforts.includes(effort)))
    throw Error('无效的 Codex 任务参数')
  if (model) {
    const rows = await catalogOptions()
    if (!rows.some(row => row.id === model && (!effort || row.efforts.includes(effort))))
      throw Error('当前 Codex 模型列表不支持所选模型与推理强度，请刷新并重新选择。')
  }
  const text = mode === 'text', background = display === 'background'
  if (!text) {
    if (!cwd || !isAbsolute(cwd) || await realpath(cwd) !== cwd || cwd === parse(cwd).root ||
        !(await stat(cwd)).isDirectory()) throw Error('完整代理需要已授权的独立工作区绝对路径')
  }
  const dir = text ? await mkdtemp(join(tmpdir(), 'ai-bridge-')) : cwd
  try {
    cancellation.throwIfAborted()
    const flags=await mcpOverrides({launch:childProcess.spawn,binary:executable(),cwd:dir,env:environment(),signal:cancellation,profile})
    cancellation.throwIfAborted()
    const args=options(text,background,model,effort)
    args.splice(-1,0,...flags)
    return await execute(args, dir, prompt, cancellation, background ? null : onSession, text, onAdmission)
  } finally {
    if (text && background) await rmdir(dir).catch(() => {})
  }
}
