import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {dshStatus,runDsh} from '../dsh.mjs'
import {connectWorker,workerHub} from '../worker.mjs'
import {startDaemon} from '../daemon.mjs'
import {fixture} from './native.fixture.mjs'

const target='other/family/model'
const model='demo/demo1'
const task={prompt:'one',mode:'text',display:'background',expectedModel:target,explicitModel:true}
const usage={inputTokens:15,outputTokens:5,cachedInputTokens:10}
function models(t){
  const env=fixture(t)
  const {ctx}=env
  const selected=Object.freeze({provider:'demo',model:'demo1',reasoningEffort:'high'})
  ctx.agentDefaultModel.currentSelection=()=>selected
  const prepared=[],sent=[],parents=[]
  const create=ctx.agents.create
  ctx.agents.create=options=>{parents.push(options.agentOptions);return create(options)}
  ctx.llm={
    listProviders:()=>[{id:'other'},{id:'lost'},{id:'demo'}],
    async listModels(provider){
      if(provider==='lost')throw Error('private diagnostic')
      return provider==='other'
        ?[{id:'family/model',provider,name:'Alt',description:'private metadata'},
          {id:'vision',provider,name:'Images',inputModalities:['image']}]
        :[{id:'demo1',provider,name:'Default'}]
    },
    async resolveModelInfo(provider,id){
      const levels=provider==='other'?['off','low']:['low','high','max']
      return {id,provider,reasoning:{efforts:levels.map(id=>({id})),defaultEffort:levels[0]}}
    },
    async prepareCall(input){
      prepared.push(input)
      const config={reasoningEffort:'off',...input}
      return {config,async *stream(options){
        assert.deepEqual(options.tools,[])
        sent.push(config)
        yield {type:'usage',usage:{inputTokens:1,outputTokens:0}}
        yield {type:'text-delta',index:0,text:'result'}
        yield {type:'usage',usage:{inputTokens:3,outputTokens:5,cacheReadTokens:10,cacheWriteTokens:2,
          totalTokens:20,extra:'private diagnostic'}}
        yield {type:'finish',reason:{kind:'stop'}}
      }}
    }
  }
  return {...env,selected,prepared,sent,parents}
}

test('DSH discovery puts current route first, exposes only text models and safe per-model fields',async t=>{
  const {ctx,prepared}=models(t)
  const status=await dshStatus(ctx)
  assert.deepEqual(status.models,[model,target])
  assert.deepEqual(status.modelOptions,[
    {id:model,label:'Default',efforts:['low','high','max'],defaultEffort:'low'},
    {id:target,label:'Alt',efforts:['off','low'],defaultEffort:'off'}
  ])
  assert.equal(status.defaultEffort,'high')
  assert.doesNotMatch(JSON.stringify(status),/private/)
  assert.equal(prepared.length,0)
})

test('DSH explicit and implicit routes preserve host selection, apply model defaults and report final usage',async t=>{
  const {ctx,prepared,selected,sent}=models(t)
  const totals=[]
  await runDsh(ctx,{...task,onUsage:value=>totals.push(value)})
  await runDsh(ctx,{...task,expectedModel:model,explicitModel:false})
  await runDsh(ctx,{...task,effort:'low'})
  await runDsh(ctx,{...task,expectedModel:model,explicitModel:false,effort:'max'})
  assert.deepEqual(prepared,[{provider:'other',model:'family/model'},selected,
    {provider:'other',model:'family/model',reasoningEffort:'low'},{...selected,reasoningEffort:'max'}])
  assert.equal(sent[0].reasoningEffort,'off')
  assert.deepEqual(totals,[usage])
  assert.equal(ctx.agentDefaultModel.currentSelection(),selected)
})

test('DSH fails closed on unknown or removed routes, incompatible effort and altered prepared config',async t=>{
  const {ctx,prepared,sent}=models(t)
  for(const change of [{explicitModel:false},{effort:'high'},{expectedModel:'other/missing'},
    {expectedModel:'other/vision'},{display:'visible'}])await assert.rejects(runDsh(ctx,{...task,...change}))
  await dshStatus(ctx,{cached:true})
  const list=ctx.llm.listModels
  ctx.llm.listModels=async()=>[]
  await assert.rejects(runDsh(ctx,task),/模型/)
  assert.equal(prepared.length,0)
  ctx.llm.listModels=list
  ctx.llm.prepareCall=async config=>({config:{...config,reasoningEffort:'off'},stream:assert.fail})
  await assert.rejects(runDsh(ctx,{...task,effort:'low'}),/强度/)
  assert.equal(sent.length,0)
})

test('native subagent and Workflow use the approved alternate selection and reject mixed groups',async t=>{
  const {native,task:job,sent,parents}=models(t)
  const row=engine=>({...job('one',engine),model:target,explicitModel:true,effort:'low'})
  const options={provider:'other',model:'family/model',reasoningEffort:'low'}
  for(const engine of ['subagent','workflow']){
    const totals=[]
    const [reply]=await native.run([{...row(engine),onUsage:value=>totals.push(value)}])
    assert.equal(reply.text,'result')
    assert.deepEqual(totals,[usage])
  }
  const first=row('workflow')
  for(const change of [{effort:'off'},{model},{explicitModel:false}]){
    await assert.rejects(native.run([first,{...first,...change}]))
  }
  assert.deepEqual(parents,[options,options])
  assert.deepEqual(sent,[options,options])
})

test('worker admits only supported Studio choices and rejects stale implicit model before admission',async t=>{
  const {ctx}=models(t)
  const hub=workerHub()
  t.after(()=>hub.close())
  const state=await dshStatus(ctx)
  const poll=()=>hub.rpc({action:'poll',worker:'one',state,active:[]})
  await poll()
  assert.deepEqual(hub.inspect().modelOptions,state.modelOptions)
  assert.equal(hub.inspect().defaultEffort,'high')
  for(const studio of [undefined,{explicitModel:false},{explicitModel:true,effort:'max'}]){
    const pending=assert.rejects(hub.run({model:target,display:'background',signal:AbortSignal.timeout(3000),
      studio,onAdmission:assert.fail}),/模型/)
    assert.deepEqual((await poll()).jobs,[])
    await pending
  }
  const stale=assert.rejects(hub.run({model,display:'background',signal:AbortSignal.timeout(3000),
    studio:{explicitModel:false,defaultEffort:'low'},onAdmission:assert.fail}),/强度/)
  assert.deepEqual((await poll()).jobs,[])
  await stale
  const approved=hub.run({model:target,display:'background',signal:AbortSignal.timeout(3000),
    studio:{explicitModel:true,defaultEffort:'off'}})
  const {jobs}=await poll()
  assert.equal(jobs.length,1)
  await hub.rpc({action:'finish',worker:'one',id:jobs[0].id,text:'ok'})
  assert.equal(await approved,'ok')
})

test('HTTP worker separates Workflow efforts in one batch and saves normalized per-job usage',async t=>{
  const {ctx,native,sent,scripts}=models(t)
  native.close()
  const root=await mkdtemp(join(tmpdir(),'bridge-models-'))
  const service=await startDaemon({root,overrides:{inspect:async()=>({codex:{available:false}})}})
  const worker=connectWorker(ctx,{root,interval:100})
  t.after(async()=>{await worker.close();await service.close();await rm(root,{recursive:true,force:true})})
  for(let i=0;i<100&&!(await service.adapters.inspect()).dsh.online;i++)await sleep(20)
  const status=(await service.adapters.inspect()).dsh
  assert.deepEqual(status.models,[model,target])
  const run=(effort,engine='workflow')=>service.adapters.execute({project:'test',layer:'chat',mode:'text',
    display:'background',target:'default',to:'dsh',id:engine+effort,executionId:engine+effort,batchId:'one',
    digest:'fixed',request:'private prompt',engine,model:target,explicitModel:true,effort},AbortSignal.timeout(4000))
  const pair=await Promise.all([run('off'),run('low')])
  const direct=await run('low','direct')
  for(const reply of [...pair,direct])assert.deepEqual(reply,{text:'result',usage})
  assert.equal(scripts.length,2)
  assert.deepEqual(sent.map(row=>row.reasoningEffort).sort(),['low','low','off'])
  const folder=join(root,'dsh-receipts')
  const files=await readdir(folder)
  assert.ok(files.length)
  for(const file of files){
    const raw=await readFile(join(folder,file),'utf8')
    assert.doesNotMatch(raw,/private/)
    assert.deepEqual(JSON.parse(raw).usage,usage)
  }
})
