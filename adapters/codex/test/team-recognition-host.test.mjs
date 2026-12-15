import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,readFile,readdir} from 'node:fs/promises'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from './fixtures.mjs'
import {docs,answer} from './public-rule-fixture.mjs'
import {createHost} from '../src/host.mjs'
import {createDesktopTasks} from '../src/desktop-tasks.mjs'
import {designDigest} from '../src/shell/design-model.mjs'

const modId='ExampleMod',settings={model:'gpt-6.3-astra',effort:'max'}
const workers=['mechanics','cards','other']
const output=number=>({documents:answer.documents.map(d=>d.number===number?d:{number:d.number,items:[]})})
const results={mechanics:output(1),cards:output(2),other:output(0)}
const group=(job,role)=>job.tasks.find(t=>t.role===role)
const running=role=>job=>group(job,role)?.status==='running'

// Real host, private storage and desktop task transport. Only the handoff
// observation and model outputs are simulated, all under a temporary fixture.
async function startTeam(t,panelOnly=false){
  const f=await workflowFixture()
  const config={...f.config,recognitionArea:path.join(f.workspace,'识别区'),recognitionProjectId:crypto.randomUUID()}
  await mkdir(config.recognitionArea)
  let host,tasks
  async function open(){
    tasks=createDesktopTasks(config,{pollMs:10,timeoutMs:30000})
    host=await createHost({...config,desktopTasks:tasks,chatRunner:tasks.runner('recognition'),
      ...(panelOnly?{recognitionCli:{run:assert.fail,login:assert.fail}}:{})},f.load)
    await host.agent({action:'open',project:f.project})
  }
  const dispatch=async(action,args={})=>(await host.dispatch(action,{projectRoot:f.project,modId,...args})).body
  const call=async(action,args)=>{
    const reply=await dispatch(action,args)
    assert.ok(reply.ok,action+' '+reply.error?.message)
    return reply
  }
  await open()
  const value={version:1,docs,items:[]}
  await call('project-design-save',{kind:'design',name:'workspace',value})
  const docIds=docs.map(d=>d.id),instruction='留意原稿的触发时机。'
  const options={mode:'team',docIds,desktop:true,designDigest:await designDigest(value,docIds),transport:'chat',textReceipt:true,
    replaceBusy:true,settings:{...settings,instruction}}
  const plan=await call('review-ai-plan',options)
  assert.deepEqual(plan.stages,[...workers,'audit'])
  const job=await call('review-ai-start',{...options,planId:plan.planId,confirm:true})
  const identity={jobId:job.jobId,planId:plan.planId}
  t.after(()=>dispatch('review-ai-cancel',identity))
  const read=()=>call('review-ai-read',identity)
  async function wait(until){
    let info
    for(let i=0;i<200;i++){
      info=await read()
      if(until(info))return info
      assert.equal(info.status,'running',info.message)
      await delay(15)
    }
    assert.fail('分工进度超时 '+JSON.stringify(info.tasks))
  }
  async function pending(jobId){
    for(let i=0;i<200;i++){
      const {handoff}=await call('desktop-ai-next',{jobId})
      if(handoff)return handoff
      await delay(15)
    }
    assert.fail('未收到分组桌面任务')
  }
  const initial=await wait(info=>workers.every(role=>running(role)(info)))
  const jobs=workers.map(role=>group(initial,role).jobId)
  assert.ok(jobs.every(id=>id&&id!==job.jobId))
  assert.equal(new Set(jobs).size,3)
  assert.ok(!running('audit')(initial))
  const handoffs=new Map()
  for(const role of workers){
    const draft=await pending(group(initial,role).jobId)
    assert.equal(draft.role,role)
    handoffs.set(role,draft)
  }
  assert.equal(new Set([...handoffs.values()].map(d=>d.id)).size,3)
  const files=async()=> (await readdir(path.join(config.data,'codex','desktop-ai-pinned'),{withFileTypes:true}))
    .filter(entry=>entry.isDirectory()).map(entry=>entry.name).sort()
  let priorThread
  async function release(role){
    const info=await wait(running(role))
    const {jobId}=group(info,role)
    const handoff=await pending(jobId)
    assert.equal(handoff.role,role)
    if(role!=='audit')assert.equal(handoff.id,handoffs.get(role).id)
    else assert.ok(jobId!==job.jobId&&!jobs.includes(jobId))
    const draft=new URL(handoff.url).searchParams.get('prompt')
    assert.doesNotMatch(draft,/双印共鸣|潮声|晨钟/)
    const threadId=crypto.randomUUID()
    assert.equal(handoff.singleChat,true)
    assert.doesNotMatch(draft,/create_thread|send_message_to_thread|list_projects/)
    const detail={id:threadId,hostId:'local',cwd:handoff.area,title:'自拟标题',firstLine:draft.split('\n')[0],
      model:settings.model,reasoningEffort:settings.effort}
    const observed={threadId,detail,listed:{...detail,projectId:config.recognitionProjectId}}
    if(role==='audit')observed.listed.title=null
    const {id}=handoff
    if(priorThread){
      const reused={...detail,id:priorThread}
      await assert.rejects(tasks.handoff(id,draft.match(/token=([\w-]+)/)[1],{
        threadId:priorThread,detail:reused,listed:{...reused,projectId:config.recognitionProjectId}}),/已交接/)
    }
    priorThread=threadId
    const {nextRead:{token}}=await tasks.handoff(id,draft.match(/token=([\w-]+)/)[1],observed)
    const read=()=>tasks.read(id,token),complete=raw=>tasks.complete(id,token,raw)
    assert.equal((await read()).status,'waiting')
    const approval={jobId,id,settings,confirm:true,projectId:config.recognitionProjectId,threadId}
    assert.equal((await dispatch('desktop-ai-release',{...approval,jobId:job.jobId})).ok,false)
    assert.equal((await call('desktop-ai-release',approval)).released,true)
    const input=await read()
    assert.equal(input.role,role)
    assert.ok(input.prompt.includes(instruction))
    assert.deepEqual(JSON.parse(input.prompt.split('\n').at(-1)).documents.map(d=>d.title),docs.map(d=>d.title))
    return {input,read,complete}
  }
  return {open,call,dispatch,read,wait,release,files,initial,options,identity,tasks}
}

for(const failure of ['空回执','落盘中断'])test('子组取消'+failure+'不能提前标记整批完成，重开可再次取消并拒绝迟到写入',async t=>{
  const {open,call,dispatch,read,release,identity,tasks}=await startTeam(t)
  const cards=await release('cards')
  const control=tasks.recognitionControl
  const id=group(await read(),'cards').jobId
  tasks.recognitionControl=async(target,action)=>{
    if(action==='cancel'&&target.jobId===id){
      if(failure==='空回执')return null
      throw Error('模拟落盘中断')
    }
    return control(target,action)
  }
  assert.equal((await dispatch('review-ai-cancel',identity)).ok,false)
  await open()
  assert.equal((await read()).paused,true)
  assert.equal((await call('review-ai-cancel',identity)).status,'cancelled')
  await assert.rejects(cards.read())
  await assert.rejects(cards.complete(results.cards))
})

for(const panelOnly of [true,false])test('分工暂停并重开宿主，复用已交回组，'+(panelOnly?'仅在面板复核':'兼容旧版逐篇 TXT'),async t=>{
  const {open,call,dispatch,read,wait,release,files,initial,options,identity}=await startTeam(t,panelOnly)
  const cards=await release('cards')
  const mechanics=await release('mechanics')
  const early=await cards.complete(results.cards)
  assert.equal(early.status,'accepted')
  assert.equal(early.links,undefined)
  await wait(info=>group(info,'cards').status==='complete')
  const transitions={...identity,confirm:true}
  const paused=await call('review-ai-pause',transitions)
  assert.equal(paused.status,'running')
  assert.equal(paused.paused,true)
  assert.equal((await mechanics.read()).status,'paused')
  const prior=await files()
  assert.equal(prior.length,3)
  await open()
  const restored=await call('review-ai-read')
  assert.equal(restored.jobId,identity.jobId)
  assert.equal(restored.planId,identity.planId)
  assert.equal(restored.status,'running')
  assert.ok(restored.paused||restored.recoverable)
  assert.equal(group(restored,'cards').status,'complete')
  for(const role of workers)assert.equal(group(restored,role).jobId,group(initial,role).jobId)
  for(const change of [{confirm:false},{planId:crypto.randomUUID()},{jobId:crypto.randomUUID()}])
    assert.equal((await dispatch('review-ai-resume',{...transitions,...change})).ok,false)
  assert.equal((await mechanics.read()).status,'paused')
  assert.deepEqual(await files(),prior)
  const resumed=await call('review-ai-resume',transitions)
  assert.equal(resumed.status,'running')
  assert.equal(resumed.paused,false)
  assert.equal(resumed.recoverable,false)
  assert.equal((await mechanics.read()).prompt,mechanics.input.prompt)
  const other=await release('other')
  assert.equal((await other.complete(results.other)).status,'accepted')
  const partial=await wait(info=>group(info,'other').status==='complete')
  assert.ok(!running('audit')(partial))
  assert.deepEqual(await files(),prior)
  assert.deepEqual((await call('review-state')).batches,[])
  assert.equal((await mechanics.complete(results.mechanics)).status,'accepted')
  const audit=await release('audit')
  for(const raw of Object.values(results))assert.ok(audit.input.prompt.includes(JSON.stringify(raw)))
  const receipt=await audit.complete(answer)
  assert.equal(receipt.status,'accepted')
  if(panelOnly){
    assert.equal(receipt.links,undefined)
    assert.equal(receipt.finalReply,'已交回创作台，请查看复核结果。')
  }else{
    assert.equal(receipt.links.length,2)
    assert.equal(receipt.finalReply,receipt.links.join('\n\n'))
  }
  const done=await wait(info=>info.status==='ready')
  assert.equal(done.count,3)
  assert.equal((await files()).length,4)
  assert.equal((await read()).batchId,done.batchId)
  if(panelOnly)assert.equal(done.receipt,undefined)
  else{
    const texts=await Promise.all(done.receipt.files.map(f=>readFile(f.path,'utf8')))
    assert.match(texts[0],/双印共鸣/)
    assert.doesNotMatch(texts[0],/潮声|晨钟/)
    assert.match(texts[1],/潮声/)
    assert.match(texts[1],/晨钟/)
  }
  const {outlines,pending}=await call('review-state')
  assert.deepEqual(pending,[])
  assert.equal(outlines.flatMap(o=>o.items).find(i=>i.name==='晨钟').behaviors.length,2)
  assert.deepEqual((await call('review-ai-plan',options)).reuseIds,options.docIds)
  assert.deepEqual((await call('review-ai-plan',{...options,mode:'deep'})).reuseIds,[])
})

test('分工拒绝错组、漏稿和重复编号，取消后拒收原聊天迟到结果且不创建复核任务',async t=>{
  const {call,dispatch,read,release,files,identity}=await startTeam(t)
  const cards=await release('cards')
  for(const raw of [results.mechanics,{documents:results.cards.documents.slice(1)},
    {documents:[results.cards.documents[1],results.cards.documents[1]]}])
    await assert.rejects(cards.complete(raw),/格式|编号|归属/)
  assert.ok(running('cards')(await read()))
  const cancelled=await call('review-ai-cancel',identity)
  assert.equal(cancelled.status,'cancelled')
  await assert.rejects(cards.complete(results.cards))
  assert.equal((await dispatch('review-ai-resume',{...identity,confirm:true})).ok,false)
  assert.equal((await read()).status,'cancelled')
  assert.equal((await files()).length,3)
  assert.deepEqual((await call('review-state')).batches,[])
})
