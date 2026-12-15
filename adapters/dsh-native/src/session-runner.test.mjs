import test from 'node:test'
import assert from 'node:assert/strict'
import {createDshRunner} from './session-runner.mjs'

function fixture() {
  const calls = []
  const spec = {prompt:'虚拟稿件',root:process.cwd()}
  let rpcId
  const api = {
    create({cwd}) { assert.equal(cwd,spec.root); calls.push('create'); return {sessionId:'new'} },
    prompt({requestId,sessionId,content,mode}) {
      assert.equal(sessionId,'new')
      assert.equal(mode,'queue')
      assert.ok(content[0].text.endsWith(spec.prompt))
      rpcId=requestId
      calls.push('prompt')
      return {accepted:true}
    },
    wait() {
      calls.push('wait')
      return {reason:calls.length === 3?'timeout':'idle',state:{cursor:4}}
    },
    events({address,throughSeq}) {
      assert.equal(address.sessionId,'new')
      assert.equal(throughSeq,4)
      calls.push('events')
      return {hasMore:false,cursor:4,records:[
        {event:{type:'user/message',seq:1,data:{source:{kind:'user',rpcId}}}},
        {event:{type:'assistant/message',surfaceOp:'append',seq:2,data:{turn:1,message:{content:[
          {type:'thinking',text:'ignore'},{type:'text',text:'{'},{type:'text',text:'}'}
        ]}}}},
        {event:{type:'turn/end',seq:3,data:{turn:1,reason:{kind:'completed'}}}}
      ]}
    },
    cancel({sessionId}) { assert.equal(sessionId,'new'); calls.push('cancel') }
  }
  const tools={
    restrict({allow}){assert.deepEqual(allow,[]); return ()=>{}},
    guard(fn){assert.ok(fn());return ()=>{}}
  }
  const agent={id:'new',ctx:{tools},cancel(cause,options){
    assert.equal(options.keepInbox,false); calls.push('cancel')
  },async whenIdle(){}}
  return {calls,spec,api,agent,run:opts=>createDshRunner({sessionController:api,agents:{get:()=>agent}},opts)(spec)}
}

test('one prompt, wait through timeout and read only confirmed assistant text',async()=>{
  const f=fixture()
  assert.equal(await f.run(),'{}')
  assert.deepEqual(f.calls,['create','prompt','wait','wait','events'])
})
for (const [name,change] of Object.entries({
  unrelated:r=>r[0].event.data.source.rpcId='other',
  interrupted:r=>r[1].event.data.interrupted=true,
  error:r=>r[2].event.data.reason.kind='error',
  tool:r=>r.push({event:{type:'tool/call'}}),
  duplicate:r=>r.push(r[0])
})) test('reject '+name,async()=>{
  const f=fixture(),read=f.api.events
  f.api.events=args=>{const page=read(args);change(page.records);return page}
  await assert.rejects(f.run(),/DSH/)
})
test('missing per-session tool guard prevents sending',async()=>{
  const f=fixture()
  delete f.agent.ctx.tools.guard
  await assert.rejects(f.run(),/未发送/)
  assert.deepEqual(f.calls,['create'])
})
test('cancel only the created session',async()=>{
  const f=fixture(),abort=new AbortController()
  f.spec.signal=abort.signal
  f.api.wait=()=>{abort.abort();return {reason:'timeout'}}
  await assert.rejects(f.run(),{name:'AbortError'})
  assert.deepEqual(f.calls,['create','prompt','cancel'])
})
test('no automatic retry on ambiguous receipts',async()=>{
  const f=fixture()
  f.api.prompt=()=>{f.calls.push('prompt');return {}}
  await assert.rejects(f.run(),/未确认/)
  assert.deepEqual(f.calls,['create','prompt','cancel'])
})
test('cancel failure still waits for idle and releases both guards',async()=>{
  const f=fixture()
  f.agent.ctx.tools.restrict=()=>()=>f.calls.push('release')
  f.agent.ctx.tools.guard=()=>()=>f.calls.push('unguard')
  f.agent.cancel=()=>{throw Error('queue failure')}
  f.agent.whenIdle=async()=>f.calls.push('idle')
  f.api.prompt=()=>({})
  await assert.rejects(f.run(),/queue failure/)
  assert.deepEqual(f.calls,['create','idle','unguard','release'])
})
for(const outcome of ['timeout','reject','throw'])test('idle '+outcome+' refuses the result and retains both guards',
  {timeout:1500},async t=>{
    const f=fixture(),late=Promise.withResolvers()
    const warning=t.mock.method(console,'warn',()=>{})
    f.agent.ctx.tools.restrict=()=>()=>f.calls.push('release')
    f.agent.ctx.tools.guard=()=>()=>f.calls.push('unguard')
    f.agent.whenIdle=()=>{
      f.calls.push('idle')
      if(outcome==='throw')throw Error('host error')
      return outcome==='reject'?Promise.reject(Error('host error')):late.promise
    }
    if(outcome==='timeout'){
      const abort=new AbortController()
      f.spec.signal=abort.signal
      f.api.wait=()=>{abort.abort();return {reason:'timeout'}}
    }
    await assert.rejects(f.run({idleTimeoutMs:10}),/停止状态未确认.*保留工具隔离/)
    late.resolve()
    await Promise.resolve()
    assert.equal(f.calls.at(-1),'idle')
    assert.equal(f.calls.includes('cancel'),outcome==='timeout')
    assert.equal(warning.mock.callCount(),1)
    assert.doesNotMatch(warning.mock.calls[0].arguments.join(' '),/host error|虚拟稿件/)
  })

test('AI 写入在隔离工具后重新核对任务，过期不发送',async()=>{
  const f=fixture()
  f.spec.purpose='implementation'
  f.spec.beforeSend=async()=>{throw Error('材料已过期')}
  await assert.rejects(f.run(),/过期/)
  assert.deepEqual(f.calls,['create'])
})
