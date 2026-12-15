import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,access} from 'node:fs/promises'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from './fixtures.mjs'
import {createDesktopTasks} from '../src/desktop-tasks.mjs'
import {createHost} from '../src/host.mjs'
import {docs,answer} from './public-rule-fixture.mjs'
import {designDigest} from '../src/shell/design-model.mjs'
import {createLocalData} from '../src/local-data.mjs'

test('手动聊天与后台批次隔离，不能切换已确认通道、自动发起或生成 TXT',async t=>{
  const f=await workflowFixture()
  const config={...f.config,recognitionArea:path.join(f.workspace,'识别区'),recognitionProjectId:crypto.randomUUID()}
  await mkdir(config.recognitionArea)
  const desktopTasks=createDesktopTasks(config,{pollMs:10})
  let checks=0
  const host=await createHost({...config,desktopTasks,chatRunner:desktopTasks.runner('recognition'),
    recognitionCli:{login:async()=>{checks++},usage:async()=>{checks++},run:async()=>{checks++}}},f.load)
  await host.agent({action:'open',project:f.project})
  const modId='ExampleMod'
  const call=async(action,args={})=>{
    const reply=(await host.dispatch(action,{projectRoot:f.project,modId,...args})).body
    if(!reply.ok)throw Error(reply.error?.message)
    return reply
  }
  const value={version:1,docs:[docs[1]],items:[]}
  const {revision}=await call('project-record-read',{kind:'design',name:'workspace'})
  await call('project-design-save',{kind:'design',name:'workspace',value,revision})
  const docIds=[docs[1].id],opts={mode:'quick',docIds,designDigest:await designDigest(value,docIds),combine:false,
    force:false,settings:{model:'gpt-6.2-astra',effort:'medium',instruction:''}}
  const chat={...opts,desktop:true,transport:'chat',replaceBusy:true,textReceipt:true}
  const cli={...opts,transport:'cli'}
  const before=await call('desktop-ai-settings-read',{cli:true})
  await call('desktop-ai-settings-save',{settings:chat.settings})
  assert.deepEqual(await call('desktop-ai-settings-read',{cli:true}),before)
  assert.equal((await call('desktop-ai-settings-read')).settings.model,chat.settings.model)
  const initial=await call('review-ai-plan',cli)
  const store=createLocalData(f.config.data,async file=>file).review
  const ledger=await store.get(f.project)??{version:1,seq:0,root:f.project,requests:[],bindings:[],pending:[],processed:[],links:[],history:[]}
  ledger.requests.push({source:'model',modId,seq:++ledger.seq,requestId:crypto.randomUUID(),docIds,
    transport:'cli',jobStatus:'running',cli:{resumable:false},expiresAt:Date.now()+10000,
    inputs:[],sendIds:[],startedIds:[],pages:[],failures:[]})
  await store.save(f.project,ledger)
  const beforeExpiry=await call('review-ai-plan',chat)
  assert.ok(!beforeExpiry.replacesCheckpoint)
  ledger.requests.at(-1).expiresAt=Date.now()-1000
  await store.save(f.project,ledger)
  await assert.rejects(call('review-ai-start',{...chat,planId:beforeExpiry.planId,confirm:true}),/断点状态/)
  assert.ok((await call('review-ai-plan',chat)).replacesCheckpoint)
  await assert.rejects(call('review-ai-start',{...chat,planId:initial.planId,confirm:true}))
  await assert.rejects(call('review-ai-plan',{...chat,automatic:true}))
  const plan=await call('review-ai-plan',chat)
  assert.equal(plan.panelOnly,true)
  assert.equal(plan.automaticAvailable,false)
  await assert.rejects(call('review-ai-start',{...cli,planId:plan.planId,confirm:true}))
  const job=await call('review-ai-start',{...chat,planId:plan.planId,confirm:true})
  t.after(async()=>{
    const current=await call('review-ai-read')
    if(current.status==='running')await call('review-ai-cancel',{jobId:current.jobId})
  })
  assert.equal(job.panelOnly,true)
  assert.equal(job.dispatchPrompt,undefined)
  const jobId=job.jobId
  let handoff
  for(let i=0;i<100&&!handoff;i++){
    handoff=(await call('desktop-ai-next',{jobId})).handoff
    if(!handoff)await delay(20)
  }
  assert.equal(handoff.singleChat,true)
  const prompt=new URL(handoff.url).searchParams.get('prompt')
  assert.doesNotMatch(prompt,/TXT|create_thread|send_message_to_thread|潮声|晨钟/)
  const threadId=crypto.randomUUID(),projectId=config.recognitionProjectId
  const detail={id:threadId,hostId:'local',title:null,firstLine:prompt.split('\n')[0],cwd:handoff.area,
    model:opts.settings.model,reasoningEffort:opts.settings.effort}
  const {id}=handoff
  const {nextRead:{token},prompt:worker}=await desktopTasks.handoff(id,prompt.match(/token=([\w-]+)/)[1],
    {threadId,detail,listed:{...detail,projectId}})
  assert.doesNotMatch(worker,/TXT|潮声|晨钟/)
  assert.equal((await desktopTasks.read(id,token)).status,'waiting')
  await call('desktop-ai-release',{jobId,id,threadId,projectId,settings:opts.settings,confirm:true})
  assert.doesNotMatch((await desktopTasks.read(id,token)).finalReply,/TXT/)
  const {behaviors,...item}=answer.documents[1].items[0]
  const reply=await desktopTasks.complete(id,token,{items:[item]})
  assert.equal(reply.finalReply,'已交回创作台，请查看复核结果。')
  assert.equal(reply.links,undefined)
  for(let i=0;i<100;i++){
    if((await call('review-ai-read',{jobId})).status!=='running')break
    await delay(20)
  }
  const ready=await call('review-ai-read',{jobId})
  assert.equal(ready.status,'ready')
  assert.equal(ready.count,1)
  assert.equal(ready.receipt,undefined)
  assert.deepEqual((await call('review-ai-plan',chat)).reuseIds,docIds)
  assert.deepEqual((await call('review-ai-plan',cli)).reuseIds,[])
  assert.equal(checks,0)
  await assert.rejects(access(path.join(f.config.data,'codex','recognition-text')),{code:'ENOENT'})

  const repeat={...chat,force:true,settings:{...chat.settings,effort:'high'}}
  const again=await call('review-ai-plan',repeat)
  assert.equal(again.priorChats.quick.threadId,threadId)
  assert.equal(again.priorChats.quick.firstLine,detail.firstLine)
  const next=await call('review-ai-start',{...repeat,planId:again.planId,confirm:true})
  let follow
  for(let i=0;i<100&&!follow;i++){
    follow=(await call('desktop-ai-next',{jobId:next.jobId})).handoff
    if(!follow)await delay(10)
  }
  assert.equal(follow.priorChat.threadId,threadId)
  assert.notEqual(follow.id,id)
  assert.equal(follow.url,undefined)
  assert.doesNotMatch(follow.command,/潮声|晨钟|threads\/new|create_thread/)
  assert.ok(!follow.command.includes(token))
  const dispatchKey=follow.command.match(/token=([\w-]+)/)[1]
  const current={...detail,reasoningEffort:'high'}
  const attach=(meta,project=projectId)=>desktopTasks.handoff(follow.id,dispatchKey,{
    threadId:meta.id,detail:meta,listed:{...meta,projectId:project}})
  await assert.rejects(attach(detail))
  await assert.rejects(attach({...current,id:crypto.randomUUID()}))
  await assert.rejects(attach({...current,firstLine:'其他任务'}))
  await assert.rejects(attach(current,crypto.randomUUID()))
  await assert.rejects(attach({...current,model:'other'}))
  await assert.rejects(attach({...current,cwd:'elsewhere'}))
  const linked=await attach(current)
  await assert.rejects(attach(current))
  assert.equal(linked.threadId,threadId)
  const fresh=linked.nextRead.token
  assert.notEqual(fresh,token)
  await assert.rejects(desktopTasks.read(follow.id,token))
  const waiting=await desktopTasks.read(follow.id,fresh)
  assert.equal(waiting.status,'waiting')
  assert.equal(waiting.prompt,undefined)
  const approval={jobId:next.jobId,id:follow.id,threadId,projectId,settings:repeat.settings,confirm:true}
  await assert.rejects(call('desktop-ai-release',{...approval,threadId:crypto.randomUUID()}))
  await call('desktop-ai-release',approval)
  assert.match((await desktopTasks.read(follow.id,fresh)).prompt,/潮声/)
  await desktopTasks.complete(follow.id,fresh,{items:[item]})
  for(let i=0;i<120;i++){
    if((await call('review-ai-read',{jobId:next.jobId})).status!=='running')break
    await delay(15)
  }
  const third=await call('review-ai-plan',{...repeat,mode:'deep'})
  assert.equal(third.priorChats.deep.threadId,threadId)
  assert.equal(third.priorChats.deep.firstLine,detail.firstLine)
  const prior=await store.get(f.project)
  const snapshot=structuredClone(prior.requests.at(-1))
  snapshot.jobStatus='error'
  delete snapshot.batchId
  const history={root:f.project,requests:[snapshot]}
  assert.equal((await desktopTasks.priorChats(f.project,modId,'quick',history)).quick.threadId,threadId)
  assert.equal(await desktopTasks.priorChats('other',modId,'quick',history),undefined)
  assert.equal(await desktopTasks.priorChats(f.project,'OtherMod','quick',history),undefined)
  snapshot.jobStatus='cancelled'
  assert.equal(await desktopTasks.priorChats(f.project,modId,'quick',history),undefined)
  const team=await call('review-ai-plan',{...repeat,mode:'team'})
  assert.equal(team.priorChats,undefined)
  const cached=await call('review-ai-plan',{...repeat,force:false})
  assert.equal(cached.priorChats,undefined)
  const separate=await call('review-ai-start',{...repeat,mode:'deep',planId:third.planId,confirm:true,newChat:true})
  let draft
  for(let i=0;i<100&&!draft;i++){
    draft=(await call('desktop-ai-next',{jobId:separate.jobId})).handoff
    if(!draft)await delay(10)
  }
  assert.equal(draft.priorChat,undefined)
  assert.equal(new URL(draft.url).pathname,'/new')
  await call('review-ai-cancel',{jobId:separate.jobId})
})
