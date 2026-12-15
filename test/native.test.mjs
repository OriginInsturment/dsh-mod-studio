import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createNative} from '../native.mjs'
import {dshStatus} from '../dsh.mjs'
import {connectWorker} from '../worker.mjs'
import {startDaemon} from '../daemon.mjs'
import {setTimeout as sleep} from 'node:timers/promises'

import {fixture} from './native.fixture.mjs'
test('Cordis access proxies do not churn provider registration, replace only our own provider',async t=>{
  const {native,ctx,providers}=fixture(t)
  const service=ctx.subagents
  let registrations=0
  const register=service.registerProvider
  service.registerProvider=p=>{registrations++;return register(p)}
  ctx.get=key=>key==='subagents'?new Proxy(service,{}):ctx[key]
  for(let i=0;i<4;i++)assert.deepEqual(native.available(),['subagent','workflow'])
  assert.equal(registrations,1)
  const conflict={name:'ai-bridge-studio'}
  const other={...service,getProvider:()=>conflict,registerProvider:assert.fail}
  ctx.get=key=>key==='subagents'?other:ctx[key]
  assert.deepEqual(native.available(),[])
  assert.equal(providers.size,0)
  delete ctx.get
  assert.deepEqual(native.available(),['subagent','workflow'])
  assert.equal(registrations,2)
})
test('Cordis absent optional services do not disable background or subagent',async t=>{
  const {native,ctx}=fixture(t)
  native.close()
  delete ctx.workflowEngine
  const isolated=new Proxy({get:key=>ctx[key]},{get(target,key){
    if(key==='get')return target.get
    throw Error('not injected')
  }})
  const adapter=createNative(isolated)
  try{
    assert.deepEqual(adapter.available(),['subagent'])
    assert.equal((await dshStatus(isolated)).background,true)
  }finally{adapter.close()}
})
test('one cancelled Workflow member does not cancel its approved sibling',async t=>{
  const {native,ctx,task,calls,sessions}=fixture(t)
  const controller=new AbortController()
  const original=ctx.llm.prepareCall
  ctx.llm.prepareCall=async config=>{
    const call=await original(config)
    return {config,async *stream(input){
      if(input.messages[0].content[0].text==='cancelled')controller.abort()
      yield* call.stream(input)
    }}
  }
  const out=await native.run([{...task('cancelled','workflow'),signal:controller.signal},task('good','workflow')])
  assert.equal(out[0],null)
  assert.equal(out[1].text,'结果 good')
  assert.equal(sessions.size,0)
})
test('native caller runs one approved request only and rejects other parent, duplicate and changed model',async t=>{
  const {native,ctx,task,calls,sessions,providers}=fixture(t)
  assert.deepEqual(native.available(),['subagent','workflow'])
  const p=[...providers.values()][0]
  await assert.rejects(async()=>p.start({parent:{},prompt:[{type:'text',text:'fake'}]}))
  const original=ctx.subagents.startActivation
  ctx.subagents.startActivation=async opts=>{
    assert.doesNotMatch(JSON.stringify(opts.prompt),/private/)
    const r=await original(opts)
    await assert.rejects(async()=>p.start(opts))
    return r
  }
  const result=await native.run([task('private')])
  assert.equal(result[0].text,'结果 private')
  assert.equal(sessions.size,0)
  ctx.agentDefaultModel.currentSelection=()=>({provider:'else',model:'demo1'})
  await assert.rejects(native.run([task('blocked')]))
  assert.deepEqual(calls,['private'])
  native.close()
  assert.deepEqual(native.available(),[])
  assert.equal(providers.size,0)
})
test('native workflow uses a fixed script, isolates sibling failure, never runs unapproved input as code',async t=>{
  const {native,ctx,task,calls,scripts,sessions}=fixture(t)
  const body='return await agent("不要执行")'
  const output=await native.run([task(body,'workflow'),task('bad','workflow')])
  assert.equal(output[0].text,'结果 '+body)
  assert.equal(output[1],null)
  assert.deepEqual(calls,[body,'bad'])
  assert.equal(sessions.size,0)
  assert.doesNotMatch(JSON.stringify(scripts[0]),/不要执行|private failure/)
  delete ctx.workflowEngine
  assert.deepEqual(native.available(),['subagent'])
  await assert.rejects(native.run([task('blocked','workflow')]))
  assert.equal(calls.length,2)
})
test('native workflow joins two approved rows from one batch over real HTTP',async t=>{
  const root=await mkdtemp(join(tmpdir(),'native-bridge-'))
  const {native,ctx,calls,scripts}=fixture(t)
  native.close()
  const service=await startDaemon({root,overrides:{inspect:async()=>({codex:{available:false}})}})
  const w=connectWorker(ctx,{root,interval:35})
  t.after(async()=>{await w.close();await service.close();await rm(root,{recursive:true,force:true})})
  const {readFile}=await import('node:fs/promises')
  const address=JSON.parse(await readFile(join(root,'endpoint.json')))
  async function rpc(action,extra={}){
    const response=await fetch('http://127.0.0.1:'+address.port+'/studio',{method:'POST',
      headers:{'Content-Type':'application/json','X-Bridge-Studio':address.studio},
      body:JSON.stringify({action,root,studioRevision:3,modId:'Test',from:'codex',...extra})})
    const data=await response.json()
    if(!response.ok)throw Error(data.error)
    return data
  }
  await rpc('bind',{confirm:true})
  for(let i=0;i<80&&!(await rpc('status')).hosts.dsh.online;i++)await sleep(25)
  assert.deepEqual((await rpc('status')).hosts.dsh.engines,['subagent','workflow'])
  const children=['first','second'].map(title=>({id:'approved-'+title,title,to:'dsh',engine:'workflow',
    kind:'cards',display:'background',dependsOn:[],targetKey:title,snapshot:{},request:title}))
  const {planId}=await rpc('plan',{children})
  assert.deepEqual(calls,[])
  await rpc('submit',{planId,confirm:true})
  for(let i=0;i<80&&!(await rpc('list')).tasks.every(x=>x.status==='review');i++)await sleep(30)
  for(const {id,title} of children){
    const {task}=await rpc('get',{id})
    assert.equal(task.engine,'workflow')
    assert.equal(task.result,'结果 '+title)
  }
  assert.equal(scripts.length,1)
  assert.deepEqual(calls.sort(),['first','second'])
})
