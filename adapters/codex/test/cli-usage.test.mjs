import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {existsSync, readdirSync} from 'node:fs'
import {PassThrough} from 'node:stream'
import {cliUsage} from '../src/cli-usage.mjs'
import {cliEnvironment} from '../src/ai-runner.mjs'
import {mcpList} from './cli-profile-fixture.mjs'

const unavailable = {available:false, exhausted:false, windows:[]}
const future = Math.floor(Date.now()/1000)+3600
const primary = {usedPercent:100, windowDurationMins:300, resetsAt:future}
const credits = {hasCredits:false,unlimited:false}
const result = (bucket) => ({rateLimitsByLimitId:{codex:bucket}})

function mock(respond, initialize = send=>send({result:{userAgent:'private'}})) {
  const calls = [], messages = []
  const deps = {
    executable:()=>'mock-cli',
    launch(binary, args, options) {
      if(args.at(-1)==='list')return mcpList()
      const child = new EventEmitter()
      child.stdin = new PassThrough()
      child.stdout = new PassThrough()
      child.kill = signal => {
        child.stopped = signal
        setImmediate(()=>child.emit('close',null))
      }
      calls.push({binary, args, options, child, contents:readdirSync(options.cwd)})
      child.stdin.on('data', chunk => {
        const request = JSON.parse(chunk)
        messages.push(request)
        if (request.id == null) return
        const send = data => child.stdout.write(JSON.stringify({id:request.id, ...data})+'\n')
        setImmediate(()=>{
          if (request.method === 'initialize') initialize(send)
          else respond({child, send, id:request.id})
        })
      })
      return child
    }
  }
  return {deps, calls, messages}
}

test('hidden rate limit check sends only the handshake and read, returning numeric Codex windows', async () => {
  const {deps, calls, messages} = mock(({child,id})=>{
    const secondary = {...primary,windowDurationMins:10080,usedPercent:28.5}
    const data = {id,result:result({primary,secondary,credits,planType:'private'})}
    const wire = JSON.stringify(data)
    child.stdout.write('{"method":"ignored","params":"private"}\n{"id":999,"error":"private"}\n'+wire.slice(0,25))
    child.stdout.write(wire.slice(25)+'\r\n')
  })
  assert.deepEqual(await cliUsage({},deps), {available:true, exhausted:true, windows:[
    {minutes:300,usedPercent:100,resetsAt:future},
    {minutes:10080,usedPercent:28.5,resetsAt:future}
  ]})
  assert.deepEqual(messages.map(m=>m.method), ['initialize','initialized','account/rateLimits/read'])
  assert.equal(messages[1].id,undefined)
  assert.notEqual(messages[0].id,messages[2].id)
  assert.deepEqual(messages[2].params??{}, {})
  assert.equal(calls.length,1)
  const [{binary,args,options,child,contents}] = calls
  assert.equal(binary,'mock-cli')
  assert.deepEqual(args,['-c','notify=[]','-c','otel.log_user_prompt=false','-c','mcp_servers={}',
    '--disable','plugins','--disable','apps','--disable','hooks',
    'app-server','--listen','stdio://'])
  assert.equal(options.windowsHide,true)
  assert.equal(options.shell,false)
  assert.deepEqual(options.env,cliEnvironment())
  assert.deepEqual(options.stdio,['pipe','pipe','ignore'])
  assert.deepEqual(contents,[])
  assert.ok(child.stopped)
  assert.equal(existsSync(options.cwd),false)
})

test('a rejected handshake ends the check before reading usage, and the next attempt starts fresh', async () => {
  let attempts = 0
  const {deps,messages,calls} = mock(({send}) => send({result:result({primary,credits})}), send => {
    if (++attempts === 1) send({error:{message:'private'}})
    else send({result:{}})
  })
  assert.deepEqual(await cliUsage({},deps),unavailable)
  assert.deepEqual(messages.map(m=>m.method),['initialize'])
  assert.equal((await cliUsage({},deps)).exhausted,true)
  assert.equal(calls.length,2)
  assert.notEqual(calls[0].options.cwd,calls[1].options.cwd)
  for (const {options} of calls) assert.equal(existsSync(options.cwd),false)
})

test('only an active, full Codex window with no extra credits blocks recognition', async () => {
  for (const [data,exhausted] of [
    [result({primary:{...primary,usedPercent:99.99},credits}),false],
    [result({primary:{...primary,resetsAt:future-3700},credits}),false],
    [result({primary}),false],
    [result({primary,credits:null}),false],
    [result({primary,credits:{hasCredits:true,unlimited:false}}),false],
    [result({primary,credits:{hasCredits:false,unlimited:true}}),false],
    [result({primary,credits:{hasCredits:false,unlimited:false,balance:'2.50'}}),false],
    [result({primary,credits:{}}),false],
    [result({secondary:{...primary,usedPercent:105},credits:{hasCredits:false,unlimited:false,balance:'0'}}),true],
    [{rateLimits:{limitId:'codex',primary,credits}},true],
    [{...result({primary:{...primary,usedPercent:1}}),rateLimits:{limitId:'other',primary}},false]
  ]) {
    const {deps} = mock(({send})=>send({result:data}))
    const usage = await cliUsage({},deps)
    assert.equal(usage.available,true)
    assert.equal(usage.exhausted,exhausted)
  }
})

test('ambiguous buckets and malformed responses never imply exhaustion or expose raw values', async () => {
  for (const data of [
    {}, {rateLimits:{primary}}, {rateLimitsByLimitId:{other:{primary}}},
    result({limitId:'other',primary}), result({}),
    result({primary:{...primary,usedPercent:'100'}}),
    result({primary:{...primary,resetsAt:future*1000}}),
    result({primary:{...primary,resetsAt:null}}),
    result({primary:{...primary,windowDurationMins:-1}})
  ]) {
    const {deps} = mock(({send})=>send({result:data}))
    assert.deepEqual(await cliUsage({},deps),unavailable)
  }
})

test('errors, oversized output, timeout and abort all degrade to unavailable and clean up', async () => {
  const controller = new AbortController()
  for (const respond of [
    ({send})=>send({error:{message:'private'}}),
    ({child})=>child.stdout.write('private\n'),
    ({child})=>child.stdout.write('x'.repeat(1024*1024)),
    ({child})=>child.stdin.emit('error',Error('private')),
    ({child})=>child.emit('error',Error('private')),
    ({child})=>child.emit('close',1),
    null,
    ()=>controller.abort('private')
  ]) {
    const {deps,calls} = mock(respond||(()=>{}))
    if (!respond) deps.timeoutMs = 25
    assert.deepEqual(await cliUsage({signal:controller.signal},deps),unavailable)
    assert.equal(calls.length,1)
    assert.equal(existsSync(calls[0].options.cwd),false)
    if (!respond || controller.signal.aborted) assert.equal(calls[0].child.stopped,'SIGKILL')
  }
  const {deps,calls} = mock(()=>{})
  assert.deepEqual(await cliUsage({signal:controller.signal},deps),unavailable)
  assert.equal(calls.length,0)
  assert.deepEqual(await cliUsage({},{...deps,launch:()=>{throw Error('private')}}),unavailable)
  assert.deepEqual(await cliUsage({},{...deps,executable:()=>{throw Error('private')}}),unavailable)
})
