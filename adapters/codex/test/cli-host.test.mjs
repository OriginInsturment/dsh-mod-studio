import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile,access,writeFile,mkdir} from 'node:fs/promises'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from './fixtures.mjs'
import {docs,answer} from './public-rule-fixture.mjs'
import {createLocalData} from '../src/local-data.mjs'
import {createHost} from '../src/host.mjs'
import {designDigest} from '../src/shell/design-model.mjs'
import {cliModels,checkCliChoice} from '../src/cli-models.mjs'
import {AiRunnerError} from '../src/ai-contract.mjs'

const settings={model:'gpt-6.1-sol',effort:'medium',instruction:''}
async function setup(t,recognitionCli,mode='quick',sources=[docs[1]]){
  const f=await workflowFixture()
  const value={version:1,items:[],docs:sources}
  const modId='ExampleMod',docIds=sources.map(d=>d.id)
  const startOpts={mode,docIds,designDigest:await designDigest(value,docIds),transport:'cli',
    force:false,combine:false,settings}
  async function open(){
    const host=await createHost({...f.config,recognitionCli,desktopTasks:{},
      chatRunner:()=>assert.fail('unexpected desktop'),aiRunner:()=>assert.fail('unexpected analysis')},f.load)
    await host.agent({action:'open',project:f.project})
    const call=async(action,args={})=>{
      const reply=(await host.dispatch(action,{projectRoot:f.project,modId,...args})).body
      if(!reply.ok)throw Error(reply.error?.message)
      return reply
    }
    return call
  }
  const call=await open()
  const save=async value=>{
    const {revision}=await call('project-record-read',{kind:'design',name:'workspace'})
    await call('project-design-save',{kind:'design',name:'workspace',value,revision})
  }
  await save(value)
  async function start(opts={}){
    const args={...startOpts,...opts}
    const plan=await call('review-ai-plan',args)
    assert.equal(plan.cli,true)
    const request={...args,planId:plan.planId,confirm:true}
    const job=await call('review-ai-start',request)
    const id={jobId:job.jobId,planId:plan.planId,confirm:true}
    t.after(()=>call('review-ai-cancel',id).catch(()=>{}))
    return {plan,job,id,request}
  }
  async function wait(status,request=call){
    let j
    for(let i=0;i<250;i++){
      j=await request('review-ai-read')
      if(j.status===status)return j
      await delay(20)
    }
    assert.fail(JSON.stringify(j))
  }
  return {call,start,wait,open,save,value,f,docIds,startOpts}
}
const quick={items:answer.documents[1].items.map(({behaviors,...row})=>row)}
test('CLI 服务配置变化后旧计划不得发送，旧批次仍能复核，执行中变更不保留结果',async t=>{
  let calls=0
  const gate=Promise.withResolvers(),running=Promise.withResolvers()
  const {f,call,start,wait,startOpts,docIds}=await setup(t,{
    login:async()=>{},run:async({profile})=>{
      assert.match(profile,/^[a-f0-9]{64}$/)
      if(++calls===2){running.resolve();await gate.promise}
      return {items:quick.items.slice(0,1)}
    }
  })
  const prior=process.env.CODEX_HOME
  t.after(()=>{
    gate.resolve()
    if(prior===undefined)delete process.env.CODEX_HOME
    else process.env.CODEX_HOME=prior
  })
  const home=path.join(f.home,'mock-cli')
  await mkdir(home)
  process.env.CODEX_HOME=home
  const change=name=>writeFile(path.join(home,'config.toml'),'model_provider="'+name+'"')
  await change('one')
  await start()
  const first=await wait('ready')
  const cache=await call('review-ai-plan',startOpts)
  assert.deepEqual(cache.reuseIds,docIds)
  await change('second')
  await assert.rejects(call('review-ai-start',{...startOpts,planId:cache.planId,confirm:true}),/重新核对/)
  assert.equal(calls,1)
  assert.equal((await call('review-inspect',{batchId:first.batchId})).rows.length,1)
  const {plan}=await start()
  assert.deepEqual(plan.sendIds,docIds)
  await Promise.race([running.promise,delay(2500,undefined,{ref:false})])
  assert.equal(calls,2)
  await change('third-service')
  gate.resolve()
  const error=await wait('error')
  assert.equal(error.resumable,false)
  assert.match(error.message,/CLI 配置已变化/)
  assert.equal(error.batchId,undefined)
})
test('CLI 周额度用尽不发送，用户手动恢复后重新检查，命中缓存不走预检',async t=>{
  let checks=0,calls=0
  const {call,start,wait}=await setup(t,{
    login:async()=>{},usage:async()=>({available:true,exhausted:++checks===1,
      windows:[{minutes:10080,usedPercent:checks===1?100:9,resetsAt:Math.floor(Date.now()/1000)+6000}]}),
    run:async()=>{calls++;return {items:quick.items.slice(0,1)}}
  })
  const {id}=await start()
  const failed=await wait('error')
  assert.equal(failed.resumable,true)
  assert.match(failed.message,/额度.*重置/)
  assert.equal(calls,0)
  await call('review-ai-resume',id)
  assert.equal((await wait('ready')).count,1)
  assert.equal((await start()).job.status,'ready')
  assert.equal(checks,2)
  assert.equal(calls,1)
})
test('后续稿件模型失效时，先前完成的清单可独立复核',async t=>{
  let calls=0
  const {call,start,wait}=await setup(t,{login:async()=>{},run:async()=>{
    if(++calls===1)return {items:answer.documents[0].items.map(({behaviors,...x})=>x)}
    throw Object.assign(new AiRunnerError('模型不可用'),{reason:'modelNotFound'})
  }},'quick',docs)
  await start()
  const j=await wait('error')
  assert.equal(j.resumable,false)
  assert.equal(j.count,1)
  assert.equal(j.failures[0].reason,'modelNotFound')
  assert.deepEqual(j.failedIds,[docs[1].id])
  assert.equal((await call('review-state')).batches[0].id,j.batchId)
})
test('模型目录仅列本机可见项和支持的强度，偏好独立，发送前拦截错误选项',async t=>{
  let calls=0
  const {call,start,wait,f}=await setup(t,{login:async()=>{},run:async()=>{calls++},
    verify:s=>checkCliChoice(s,()=>cliModels(f.config.data))})
  await mkdir(f.config.data,{recursive:true})
  const model={slug:settings.model,visibility:'list',supported_reasoning_levels:[{effort:'high'},{effort:'bogus'}]}
  await writeFile(path.join(f.config.data,'models_cache.json'),JSON.stringify({models:[model,{...model,slug:'gpt-hidden',visibility:'hide'},{...model,slug:'--help'}]}))
  assert.deepEqual(await cliModels(f.config.data),[{id:settings.model,label:'GPT-6.1 Sol',efforts:['high']}])
  const old=await call('desktop-ai-settings-read')
  await call('desktop-ai-settings-save',{cli:true,settings})
  assert.equal((await call('desktop-ai-settings-read',{cli:true})).settings.model,settings.model)
  assert.deepEqual(await call('desktop-ai-settings-read'),old)
  await start()
  assert.equal((await wait('error')).failures[0].reason,'unsupportedEffort')
  await start({settings:{...settings,model:'gpt-6.3-astra'}})
  const err=await wait('error')
  assert.equal(err.failures[0].reason,'modelNotFound')
  assert.equal(err.resumable,false)
  assert.equal(calls,0)
})
test('同一批只登录检查一次，不生成 TXT，缓存命中不访问 CLI',async t=>{
  let logins=0,calls=0
  const {call,start,wait,docIds,f}=await setup(t,{login:async()=>{logins++},run:async({prompt})=>{
    calls++
    assert.doesNotMatch(prompt,/creation_studio_ai_task/)
    const d=JSON.parse(prompt.split('\n').at(-1))
    return {items:answer.documents[docs.findIndex(x=>x.title===d.title)].items.slice(0,1).map(({behaviors,...x})=>x)}
  }},'quick',docs)
  const {id,request}=await start()
  assert.equal((await call('review-ai-start',request)).jobId,id.jobId)
  const done=await wait('ready')
  assert.equal(done.receipt,undefined)
  assert.equal(done.count,2)
  await assert.rejects(access(path.join(f.config.data,'codex','recognition-text')),{code:'ENOENT'})
  const again=await start()
  assert.deepEqual(again.plan.reuseIds,docIds)
  assert.equal(again.job.status,'ready')
  assert.equal(again.job.receipt,undefined)
  assert.equal(logins,1)
  assert.equal(calls,2)
})
test('第二个面板不能接管在途请求；暂停后允许明确接续；取消阻止回写',async t=>{
  const pending=[]
  const {start,open,call}=await setup(t,{login:async()=>{},run:({signal})=>new Promise(resolve=>pending.push({resolve,signal}))})
  const {id}=await start()
  for(let i=0;i<100&&!pending.length;i++)await delay(20)
  const other=await open()
  assert.equal((await other('review-ai-read')).recoverable,false)
  await assert.rejects(other('review-ai-resume',id),/仍在运行/)
  assert.equal((await call('review-ai-pause',id)).paused,true)
  assert.equal(pending[0].signal.aborted,true)
  pending[0].resolve(quick)
  await other('review-ai-resume',id)
  for(let i=0;i<100&&pending.length<2;i++)await delay(20)
  assert.equal((await other('review-ai-cancel',id)).status,'cancelled')
  pending[1].resolve(quick)
  await delay(80)
  assert.deepEqual((await call('review-state')).batches,[])
})
test('审查中断后重开只恢复审查，原稿变化则完全停止',async t=>{
  let calls=0
  const {call,open,start,wait,save,value}=await setup(t,{login:async()=>{},run:async({schema})=>{
    calls++
    if(schema.properties.terms)return {terms:[],categories:[],dependencies:[]}
    if(schema.properties.items)return {items:answer.documents[1].items}
    if(calls===3)throw new AiRunnerError('断开')
    return {replace:[],remove:[],add:[]}
  }},'deep')
  const {id}=await start()
  const err=await wait('error')
  assert.ok(err.resumable&&err.progress.draftCount===2&&!err.receipt)
  const other=await open()
  await save({...value,docs:[{...docs[1],content:'修改'}]})
  await assert.rejects(other('review-ai-resume',id))
  assert.equal(calls,3)
  await save(value)
  await other('review-ai-resume',id)
  const ready=await wait('ready',other)
  assert.equal(ready.receipt.status,'saved')
  assert.equal(ready.receipt.files.length,1)
  assert.match(ready.receipt.files[0].name,/\.txt$/)
  assert.ok((await readFile(ready.receipt.files[0].path,'utf8')).includes(docs[1].title))
  const cached=await start()
  assert.deepEqual(cached.plan.sendIds,[])
  assert.equal(cached.job.receipt.status,'saved')
  assert.equal(await readFile(cached.job.receipt.files[0].path,'utf8'),await readFile(ready.receipt.files[0].path,'utf8'))
  assert.equal(calls,4)
  assert.ok((await call('review-state')).batches.length)
})

// Joint protocol. DSH and CLI enter through the same checkpoints, each with its own provider.
function modelReply({prompt,schema}) {
  const body=JSON.parse(prompt.split('\n').at(-1))
  const index=docs.findIndex(d=>d.title===body.title)
  assert.ok(index>=0)
  assert.equal(body.lines.length,docs[index].content.split('\n').length)
  assert.ok(!prompt.includes(docs[1-index].title))
  if(schema.properties.terms)return {terms:[],categories:[],dependencies:[],themes:[]}
  if(schema.properties.add)return {remove:[],replace:[],add:[]}
  const {kind,behaviors:deep}=schema.properties.items.items.properties
  return {items:answer.documents[index].items.filter(x=>kind.enum.includes(x.kind))
    .map(({behaviors,...rest})=>deep?{...rest,behaviors}:rest)}
}
for(const mode of ['quick','deep'])for(const parallel of ['off','category','document']){
  test('联合识别 '+mode+' '+parallel+' 独立稿件、请求计数、并发、缓存和本地 TXT',async t=>{
    let peak=0,current=0,calls=0
    // Wait for the first set of concurrent handlers, including per-document jobs.
    // A fixed 75 ms overlap depends on filesystem speed under concurrent test runs.
    const group=Promise.withResolvers()
    const provider={login:async()=>{},run:async args=>{
      calls++
      peak=Math.max(peak,++current)
      if(parallel==='document'||parallel==='category'&&args.schema.properties.items){
        const expected=parallel==='document'?2:3
        if(current===expected)group.resolve()
        const timeout=setTimeout(()=>group.reject(new Error(parallel+' 未达到 '+expected+' 路并行')),4000)
        try{await group.promise}finally{clearTimeout(timeout)}
      }else await delay(75)
      current--
      if(parallel==='category'&&args.schema.properties.items){
        assert.equal(!!args.schema.properties.items.items.properties.behaviors,mode==='deep')
        assert.equal(args.prompt.includes('全文索引'),mode==='deep')
      }
      return modelReply(args)
    }}
    const {start,wait,call,startOpts,docIds}=await setup(t,{...provider,native:{...provider,selection:()=>({provider:'local',model:'fixture',reasoningEffort:'high'})}},mode,docs)
    const config={parallel,settings:mode==='deep'?{...settings,model:'dsh-native'}:settings}
    const {plan}=await start(config)
    const done=await wait('ready')
    assert.equal(done.parallel,parallel)
    const expected=2*((mode==='deep'?3:1)+(parallel==='category'?2:0))
    assert.equal(calls,expected)
    assert.equal(plan.requestCount,expected)
    assert.equal(peak,parallel==='off'?1:parallel==='document'?2:3)
    assert.equal(plan.concurrency,peak)
    assert.equal(done.receipt.files.length,2)
    assert.equal(done.count,3)
    assert.deepEqual(done.receipt.files.map(x=>x.docId),docIds)
    const cached=await start(config)
    assert.deepEqual(cached.plan.reuseIds,docIds)
    assert.equal(cached.job.status,'ready')
    assert.equal(cached.plan.requestCount,0)
    assert.equal(calls,expected)
    const switched=await call('review-ai-plan',{...startOpts,...config,parallel:parallel==='off'?'category':'off'})
    assert.deepEqual(switched.sendIds,docIds)
  })
}
test('联合识别按类别只补失败组，深度复核等待三组齐全',async t=>{
  const called=[]
  const {start,wait,call}=await setup(t,{login:async()=>{},run:async args=>{
    const props=args.schema.properties
    const key=props.terms?'understand':props.add?'audit':props.items.items.properties.kind.enum[0]
    called.push(key)
    if(key==='cards'&&called.filter(k=>k===key).length===1)throw new AiRunnerError('模拟中断')
    return modelReply(args)
  }},'deep')
  const {id}=await start({parallel:'category'})
  const err=await wait('error')
  assert.equal(err.resumable,true)
  assert.equal(err.progress.completedSteps,3)
  assert.ok(!called.includes('audit'))
  await call('review-ai-resume',id)
  assert.equal((await wait('ready')).count,2)
  assert.equal(called.length,6)
  assert.deepEqual(called.slice(-2),['cards','audit'])
})
test('联合识别单篇不得按文档并行，确认后变更方式不发送',async t=>{
  const {startOpts,call}=await setup(t,{run:()=>assert.fail(),login:()=>assert.fail()})
  await assert.rejects(call('review-ai-plan',{...startOpts,parallel:'document'}),/两篇/)
  const {planId}=await call('review-ai-plan',{...startOpts,parallel:'category'})
  await assert.rejects(call('review-ai-start',{...startOpts,planId,confirm:true,parallel:'off'}),/重新核对/)
})


test('联合识别按文档部分命中，只把变化的一篇送到原通道',async t=>{
  const seen=[]
  const {start,wait,save,value,docIds}=await setup(t,{login:async()=>{},run:async args=>{
    seen.push(JSON.parse(args.prompt.split('\n').at(-1)).title)
    return modelReply(args)
  }},'deep',docs)
  const parallel='document'
  await start({parallel})
  await wait('ready')
  const updated={...value,docs:[{...docs[0],status:'已修订'},docs[1]]}
  await save(updated)
  const {plan}=await start({parallel,designDigest:await designDigest(updated,docIds)})
  assert.deepEqual(plan.sendIds,[docIds[0]])
  assert.deepEqual(plan.reuseIds,[docIds[1]])
  assert.equal(plan.concurrency,1)
  assert.equal(plan.requestCount,3)
  const result=await wait('ready')
  assert.equal(result.count,3)
  assert.equal(result.receipt.files.length,2)
  assert.deepEqual(seen.slice(6),Array(3).fill(docs[0].title))
})
test('联合识别按文档中断后重开只补失败的阶段，不能接受被改动的阶段输入摘要',async t=>{
  const visits=[]
  const {start,wait,open,f}=await setup(t,{login:async()=>{},run:async args=>{
    const title=JSON.parse(args.prompt.split('\n').at(-1)).title
    visits.push(title)
    if(title===docs[1].title&&args.schema.properties.items&&visits.filter(t=>t===title).length===2)throw new AiRunnerError('模拟未交回')
    return modelReply(args)
  }},'deep',docs)
  const {id}=await start({parallel:'document'})
  const err=await wait('error')
  assert.deepEqual(err.completedIds,[docs[0].id])
  assert.equal(err.progress.completedSteps,4)
  const other=await open()
  const {review}=createLocalData(f.config.data,async file=>file)
  const memo=await review.checkpoint(f.project)
  assert.ok(memo.steps.every(s=>s.inputHash?.length===64))
  const bad=structuredClone(memo)
  bad.steps[0].inputHash='0'.repeat(64)
  await review.remember(f.project,bad)
  await assert.rejects(other('review-ai-resume',id),/断点/)
  assert.equal(visits.length,5)
  await review.remember(f.project,memo)
  await other('review-ai-resume',id)
  assert.equal((await wait('ready',other)).count,3)
  assert.deepEqual(visits.slice(5),[docs[1].title,docs[1].title])
})
test('联合识别双篇在途暂停后只能显式续跑，取消后不接收两代迟到回复',async t=>{
  const pending=[]
  const {start,call,open}=await setup(t,{login:async()=>{},run:args=>new Promise(resolve=>pending.push({args,resolve}))},'quick',docs)
  const {id}=await start({parallel:'document'})
  for(let i=0;i<100&&pending.length<2;i++)await delay(15)
  assert.equal(pending.length,2)
  assert.equal((await call('review-ai-pause',id)).paused,true)
  const other=await open()
  assert.equal((await other('review-ai-read')).paused,true)
  await other('review-ai-resume',id)
  for(let i=0;i<100&&pending.length<4;i++)await delay(15)
  assert.equal(pending.length,4)
  assert.equal((await other('review-ai-cancel',id)).status,'cancelled')
  for(const {args,resolve} of pending){
    assert.ok(args.signal.aborted)
    resolve(modelReply(args))
  }
  await delay(90)
  assert.equal((await call('review-ai-read')).status,'cancelled')
  assert.deepEqual((await call('review-state')).batches,[])
})

test('按文档失败后重新核对原范围并仅发送失败的一篇',async t=>{
  const {retryRecognitionPlan}=await import('../src/shell/recognition.mjs')
  const seen=[]
  const {start,call,wait,startOpts}=await setup(t,{login:async()=>{},run:async args=>{
    const {title}=JSON.parse(args.prompt.split('\n').at(-1))
    seen.push(title)
    if(title===docs[1].title&&seen.filter(x=>x===title).length===1)return {items:[]}
    return modelReply(args)
  }},'quick',docs)
  await start({parallel:'document'})
  const partial=await wait('error')
  assert.deepEqual(partial.failedIds,[docs[1].id])
  const propose=async(rows,parallel)=>call('review-ai-plan',{...startOpts,parallel,docIds:rows.map(d=>d.id)})
  const plan=await retryRecognitionPlan(docs,partial.failedIds,'document',propose)
  assert.equal(plan.parallel,'document')
  assert.deepEqual(plan.sendIds,[docs[1].id])
  assert.deepEqual(plan.reuseIds,[docs[0].id])
  assert.equal(seen.length,2)
  await call('review-ai-start',{...startOpts,parallel:'document',planId:plan.planId,confirm:true})
  assert.equal((await wait('ready')).count,3)
  assert.deepEqual(seen.slice(2),[docs[1].title])
})
