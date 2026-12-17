import test from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {existsSync, readdirSync} from 'node:fs'
import {mkdtemp, realpath, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {codexStatus, runCodex} from '../codex.mjs'

const task = {prompt: '处理测试材料 $() & --help', mode: 'text', display: 'background'}
const id = '00000000-1234-4321-abcd-0123456789ab'
const thread = {type: 'thread.started', thread_id: id}
const start = {type: 'turn.started'}
const message = {type: 'item.completed', item: {type: 'agent_message', text: '测试结果'}}
const end = {type: 'turn.completed'}
const success = [thread, start, message, end]

test('0.174 只接受已知的启动提示，禁止吞掉轮次内或未知错误',async t=>{
  const notices=[
    'Model metadata for `gpt-6.3-astra` not found. Defaulting to fallback metadata; this can degrade performance and cause issues.',
    'Under-development features enabled: skip_host_skill_discovery. Under-development features are incomplete and may behave unpredictably.',
    'Code Mode is unavailable because code-mode host is disabled. Code mode will fail closed; enable `features.code_mode_host` and install `codex-code-mode-host`.'
  ].map(message=>({type:'item.completed',item:{type:'error',message}}))
  simulate(t,[thread,...notices,start,message,end])
  assert.equal(await runCodex(task),'测试结果')
  for(const events of [[thread,start,...notices,message,end],[thread,{type:'item.completed',item:{type:'error',message:'unknown'}},start,message,end]]){
    simulate(t,events)
    await assert.rejects(runCodex(task))
  }
})

function configure(t, name, value) {
  const initial = process.env[name]
  process.env[name] = value
  t.after(() => {
    if (initial === undefined) delete process.env[name]
    else process.env[name] = initial
  })
}

function simulate(t, events = success, code = 0) {
  configure(t, 'AI_BRIDGE_CODEX_BIN', process.execPath)
  const calls = []
  t.mock.method(childProcess, 'spawn', (file, args, options) => {
    const cli = new EventEmitter()
    const call = {file, args, options, input: '', entries: readdirSync(options.cwd)}
    if (args.includes('list')) {
      cli.stdout=new PassThrough()
      cli.kill=()=>{}
      queueMicrotask(()=>{
        const status=args.includes('mcp_servers.example.enabled=false')?'disabled':'enabled'
        cli.stdout.end('Name     Command  Args  Env  Cwd  Status  Auth\nexample  mock     -     -    -    '+status+'  Unsupported\n')
        cli.emit('close',0)
      })
      return cli
    }
    calls.push(call)
    cli.stdin = new PassThrough()
    cli.stdout = new PassThrough()
    cli.stdin.setEncoding('utf8').on('data', s => { call.input += s })
    cli.kill = signal => { call.killed = signal }
    queueMicrotask(() => {
      const bytes = Buffer.from(events.map(e => JSON.stringify(e)).join('\r\n'))
      for (let i = 0; i < bytes.length; i += 7) cli.stdout.write(bytes.subarray(i, i + 7))
      cli.stdout.end()
      cli.emit('close', code)
    })
    return cli
  })
  return calls
}

async function scratch(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bridge-test-')))
  t.after(() => rm(dir, {recursive: true, force: true}))
  return dir
}

test('通过预检后才确认投递，确认失败不可写入 stdin',async t=>{
  const calls=simulate(t)
  let checked=0
  await assert.rejects(runCodex({...task,profile:'invalid',onAdmission:()=>{checked++}}))
  assert.equal(checked,0)
  await assert.rejects(runCodex({...task,onAdmission:()=>{
    checked++
    assert.equal(calls.length,1)
    assert.equal(calls[0].input,'')
    throw Error('阻止投递')
  }}),/阻止投递/)
  assert.equal(checked,1)
  assert.equal(calls[0].input,'')
  assert.equal(calls[0].killed,'SIGKILL')
})

test('后台只读任务使用独立空目录，仅从 stdin 发送正文', async t => {
  const calls = simulate(t, [thread, start, {...message, item: {...message.item, text: '进度'}}, message, end])
  const sessions = []
  const reply = await runCodex({...task, cwd: process.cwd(), onSession: s => sessions.push(s)})
  assert.equal(reply, '测试结果')
  assert.deepEqual(sessions, [])
  const [{args, input, options, entries}] = calls
  assert.deepEqual(entries, [])
  assert.equal(existsSync(options.cwd), false)
  assert.equal(options.shell, false)
  assert.ok(!args.includes('--ignore-user-config'))
  assert.ok(!args.some(x=>x.startsWith('model_provider=')))
  assert.equal(input, task.prompt)
  assert.ok(!args.join(' ').includes(task.prompt))
  for (const value of ['--ephemeral', '--json', 'mcp_servers.example.enabled=false', 'read-only', 'mcp_servers={}',
    'web_search="disabled"', 'notify=[]', 'otel.log_user_prompt=false', 'shell_tool', 'plugins', 'multi_agent_v2', 'view_image']) assert.ok(args.includes(value))
})

test('可见任务仅上报本次 CLI 线程，等待线程保存完成', async t => {
  const calls = simulate(t)
  const dir=await scratch(t)
  configure(t,'CODEX_HOME',dir)
  await writeFile(join(dir,'models_cache.json'),JSON.stringify({models:[{slug:'model-1',visibility:'list'}]}))
  const sessions = []
  const onSession = async s => {
    await new Promise(resolve => setImmediate(resolve))
    sessions.push(s)
  }
  assert.equal(await runCodex({...task, display: 'visible', onSession, model: 'model-1'}), '测试结果')
  assert.deepEqual(sessions, [id])
  assert.ok(!calls[0].args.includes('--ephemeral'))
  assert.ok(calls[0].args.includes('model-1'))
})

test('代理任务绑定主机指定的独立目录并限制网络和额外可写目录', async t => {
  const cwd = await scratch(t)
  const calls = simulate(t)
  await runCodex({...task, mode: 'agent', cwd})
  const [{args, options}] = calls
  assert.equal(options.cwd, cwd)
  for (const value of ['workspace-write', 'sandbox_workspace_write.network_access=false',
    'sandbox_workspace_write.exclude_slash_tmp=true', 'sandbox_workspace_write.exclude_tmpdir_env_var=true',
    'multi_agent', 'mcp_servers={}', 'never']) assert.ok(args.includes(value))
  assert.equal(options.env.AI_BRIDGE_DEPTH, '1')
  assert.ok(existsSync(cwd))
})

test('拒绝无授权目录、错误参数、递归和已取消的任务', async t => {
  const calls = simulate(t)
  for (const change of [{mode: 'agent'}, {mode: 'agent', cwd: '.'}, {display: 'direct'},
    {mode: 'read'}, {model: '--bad'}, {prompt: '  '}, {signal: AbortSignal.abort()}])
    await assert.rejects(runCodex({...task, ...change}))
  configure(t, 'AI_BRIDGE_DEPTH', '1')
  await assert.rejects(runCodex(task), /递归/)
  assert.equal(calls.length, 0)
})

test('拒收不完整、串单、失败和越权事件', async t => {
  for (const [events, code] of [
    [success, 1], [[thread, start, message]], [[thread, start, end]], [[thread, start, message, {type: 'turn.failed'}]],
    [[thread, ...success]], [[thread, start, message, {...end, thread_id: 'different'}]],
    [[...success, start]], [[thread, start, {...message, item: {...message.item, phase: 'commentary'}}, end]],
    [[thread, start, {type: 'item.started', item: {type: 'command_execution'}}, message, end]]
  ]) {
    simulate(t, events, code)
    await assert.rejects(runCodex(task))
    t.mock.restoreAll()
  }
})

test('取消后终止本次进程并丢弃迟到回复', async t => {
  const calls = simulate(t)
  const controller = new AbortController()
  await assert.rejects(runCodex({...task, display: 'visible', signal: controller.signal,
    onSession: () => controller.abort()}), {name: 'AbortError'})
  assert.equal(calls[0].killed, 'SIGKILL')
})

test('状态仅读取登录退出码及缓存的可见模型名', async t => {
  const dir = await scratch(t)
  configure(t, 'CODEX_HOME', dir)
  const calls = simulate(t, [])
  await writeFile(join(dir, 'models_cache.json'), JSON.stringify({models: [
    {slug: 'a', visibility: 'list'}, {slug: 'b', visibility: 'hide'}, {slug: 'a', visibility: 'list'}]}))
  assert.deepEqual(await codexStatus(), {available: true, models: ['a']})
  assert.deepEqual(calls[0].args, ['login', 'status'])
  assert.equal(calls[0].options.stdio, 'ignore')
  t.mock.restoreAll()
  simulate(t, [], 1)
  assert.deepEqual(await codexStatus(), {available: false, models: []})
})
