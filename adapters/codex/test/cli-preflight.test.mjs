import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, readdirSync } from 'node:fs'
import { PassThrough } from 'node:stream'
import { AiRunnerError, checkCliLogin, createAiRunner } from '../src/ai-runner.mjs'
import {mcpList} from './cli-profile-fixture.mjs'

const request = {prompt:'模拟隐私内容', schema:{type:'object'}}
function mock(finish) {
  const calls = []
  const options = {
    executable: () => 'mock-cli',
    launch(file, args, opts) {
      if(args.at(-1)==='list')return mcpList()
      const child = new EventEmitter()
      child.kill = signal => {
        child.stopped = signal
        setImmediate(() => child.emit('close', null))
      }
      if (opts.stdio !== 'ignore') {
        for (const key of ['stdin','stdout','stderr']) child[key] = new PassThrough()
      }
      calls.push({file, args, opts, child, contents:readdirSync(opts.cwd)})
      setImmediate(() => finish(child))
      return child
    }
  }
  return {calls, options}
}

test('login preflight runs only hidden login status and discards both output streams', async () => {
  for (const code of [0, 1, 2]) {
    const {calls, options} = mock(child => child.emit('close', code))
    if (code === 0) assert.equal(await checkCliLogin(options), undefined)
    else await assert.rejects(checkCliLogin(options), error =>
      error instanceof AiRunnerError && (code === 1 ? /未登录/ : /版本/).test(error.message))
    assert.equal(calls.length, 1)
    const [{file, args, opts, contents}] = calls
    assert.equal(file, 'mock-cli')
    assert.deepEqual(args, ['login', 'status'])
    assert.equal(opts.windowsHide, true)
    assert.equal(opts.shell, false)
    assert.equal(opts.stdio, 'ignore')
    assert.equal('OPENAI_API_KEY' in opts.env, false)
    assert.deepEqual(contents, [])
    assert.equal(existsSync(opts.cwd), false)
  }
})

test('preflight and extraction cancel or time out without retaining temporary files', async () => {
  for (const login of [true,false]) for (const cancel of [true,false]) {
    const controller = new AbortController()
    const {calls, options} = mock(() => { if (cancel) controller.abort(request.prompt) })
    options.timeoutMs = cancel ? 2000 : 25
    const {signal} = controller
    const promise = login ? checkCliLogin({...options,signal}) : createAiRunner(options)({...request,signal})
    await assert.rejects(promise, cancel ? /已取消/ : /超时/)
    assert.equal(calls[0].child.stopped, 'SIGKILL')
    assert.equal(existsSync(calls[0].opts.cwd), false)
  }
  const {calls, options} = mock(() => {})
  await assert.rejects(checkCliLogin({...options,signal:AbortSignal.abort()}), /已取消/)
  assert.equal(calls.length, 0)
})

test('CLI messages are fixed, even with split errors, retries and early stdin closure', async () => {
  for (const [diagnostic, expected, reason] of [
    ['usage_limit_reached', /额度/],
    ['usageLimitExceeded', /额度/],
    ["You've hit your usage limit. Try again later.", /额度/],
    ['Usage limit has been reached', /额度/],
    ['You exceeded your current quota', /额度/],
    ['project_spend_limit_exceeded', /支出/],
    ['organizationSpendLimitExceeded', /支出/],
    ['You have reached your spend limit', /支出/],
    ['rate_limit_exceeded', /频繁/],
    ['rateLimitExceeded', /频繁/],
    ['model_not_found', /所选模型/, 'modelNotFound'],
    ['The model is not supported when using Codex', /所选模型/, 'modelNotFound'],
    ['Unsupported value for reasoning.effort', /推理强度/, 'unsupportedEffort'],
    ['Not logged in', /未登录/],
    ['Unknown feature flag: old', /版本/],
    ['unexpected argument --strict-config', /版本/],
    ['stream disconnected', /网络/]
  ]) {
    const {calls, options} = mock(child => {
      child.stdin.emit('error', Object.assign(Error(request.prompt), {code:'EPIPE'}))
      child.stderr.write('Reconnecting...\n'+request.prompt+'\n'+diagnostic.slice(0, 3))
      child.stderr.write(diagnostic.slice(3))
      child.emit('close', 1)
    })
    await assert.rejects(createAiRunner(options)(request), error => {
      assert.ok(error instanceof AiRunnerError)
      assert.match(error.message, expected)
      assert.equal(error.reason, reason)
      assert.ok(!error.message.includes(request.prompt))
      return true
    })
    assert.equal(calls.length, 1)
  }
})

test('limit mentions and earlier retry errors do not mask final CLI errors', async () => {
  for (const [chunks,expected] of [
    [['check your usage limit; rate limit remaining: 70%'], /识别失败/],
    [['usage li','mit information unavailable\nstream disconnected'], /网络/],
    [['usage_limit_reached\nmodel_not_found'], /所选模型/],
    [['usage_limit_reached\nmodel_n','ot_found'], /所选模型/],
    [['usage_limit_reached\nrate_limit_exceeded'], /频繁/],
    [['usage_limit_reached\nproject_spend_limit_exceeded'], /支出/],
    [['429 Too Many Requests: {"code":"usage_limit_reached"}'], /额度/],
    [['rate_limit_exceeded\nYou have hi','t your usage limit.'], /额度/]
  ]) {
    const {options} = mock(child=>{
      for (const chunk of chunks) child.stderr.write(chunk)
      child.emit('close',1)
    })
    await assert.rejects(createAiRunner(options)(request), expected)
  }
})

test('isolated exec accepts only a JSON object, with no prompt in arguments', async () => {
  for (const text of ['{"items":[]}', '[]', request.prompt]) {
    const {calls, options} = mock(child => {
      child.stdout.write(text)
      child.emit('close', 0)
    })
    const promise = createAiRunner(options)(request)
    if (text.startsWith('{')) assert.deepEqual(await promise, {items:[]})
    else await assert.rejects(promise, /格式无效/)
    const [{args, opts, child}] = calls
    assert.equal(child.stdin.read().toString(), request.prompt)
    assert.ok(!args.join(' ').includes(request.prompt))
    assert.equal(opts.windowsHide, true)
    assert.equal(opts.shell, false)
    assert.equal(args[args.indexOf('--sandbox')+1], 'read-only')
    assert.ok(!args.includes('--ignore-user-config')&&!args.some(a=>a.startsWith('model_provider=')))
    for (const flag of ['--strict-config','--ephemeral','--output-schema'])
      assert.ok(args.includes(flag))
  }
})
