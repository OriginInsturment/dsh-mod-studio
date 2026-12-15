import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,readFile} from 'node:fs/promises'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {createDesktopTasks} from '../src/desktop-tasks.mjs'
import {createServer} from '../src/server.mjs'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js'
import {designDigest} from '../src/shell/design-model.mjs'

for(const mode of ['quick','deep'])test(mode+' desktop handback preserves per-document evidence and returns exactly two TXT links with no writes to drafts',async t=>{
  const f=await workflowFixture()
  const config={...f.config,recognitionArea:path.join(f.workspace,'识别区'),recognitionProjectId:crypto.randomUUID()}
  await mkdir(config.recognitionArea)
  const tasks=createDesktopTasks(config,{pollMs:10})
  const host=await createHost({...config,desktopTasks:tasks,chatRunner:tasks.runner('recognition')},f.load)
  await host.agent({action:'open',project:f.project})
  const call=async(action,args={})=>{
    const result=await host.dispatch(action,{projectRoot:f.project,...args})
    assert.equal(result.body.ok,true,result.body.error?.message)
    return result.body
  }
  const value={version:1,items:[],docs:[
    {id:'a',title:'公开卡牌',category:'设计',content:'白卡\n星火\n1费 攻击\n造成6点伤害'},
    {id:'b',title:'公开遗物',category:'设计',content:'初始遗物\n灯盏\n回合开始时抽1张牌'}]}
  await call('project-design-save',{kind:'design',name:'workspace',value})
  await call('desktop-ai-settings-save',{modId:'ExampleMod',settings:{model:'gpt-6.3-astra',effort:'max'}})
  assert.deepEqual((await call('desktop-ai-settings-read',{modId:'ExampleMod'})).settings,{model:'gpt-6.3-astra',effort:'max'})
  assert.equal((await host.dispatch('desktop-ai-settings-save',{projectRoot:f.project,modId:'ExampleMod',settings:{model:'gpt-6.3-astra',effort:'persistent'}})).body.ok,false)
  const modId='ExampleMod',docIds=['a','b'],digest=await designDigest(value,docIds)
  const options={modId,docIds,designDigest:digest,transport:'chat',replaceBusy:true,textReceipt:true,settings:{model:'gpt-6.3-astra',effort:'max',instruction:''}}
  options.mode=mode
  const plan=await call('review-ai-plan',options)
  assert.equal(plan.desktop,true)
  const job=await call('review-ai-start',{...options,planId:plan.planId,confirm:true})
  t.after(()=>call('review-ai-cancel',{jobId:job.jobId}))
  let handoff
  for(let i=0;i<150&&!handoff;i++){
    handoff=(await call('desktop-ai-next',{modId,jobId:job.jobId})).handoff
    if(!handoff)await new Promise(r=>setTimeout(r,10))
  }
  assert.ok(handoff)
  const draft=new URL(handoff.url).searchParams.get('prompt')
  assert.match(draft,/gpt-6\.3-astra/)
  assert.match(draft,/max/)
  assert.doesNotMatch(draft,/星火|灯盏/)
  const threadId=crypto.randomUUID()
  assert.equal(handoff.singleChat,true)
  assert.equal(handoff.manualTarget,undefined)
  assert.doesNotMatch(draft,/create_thread|send_message_to_thread|list_projects|set_thread_title/)
  assert.match(draft,/read_thread.*preview.*firstLine.*handoff.*nextRead/s)
  const firstLine=draft.split('\n')[0]
  assert.ok(firstLine.includes(handoff.id.slice(0,8)))
  const meta={id:threadId,hostId:'local',title:'桌面自动生成的标题',cwd:handoff.area,model:options.settings.model,reasoningEffort:options.settings.effort}
  const observed={threadId,detail:{...meta,firstLine},listed:{...meta,projectId:config.recognitionProjectId}}
  const bind=overrides=>tasks.handoff(handoff.id,draft.match(/token=([\w-]+)/)[1],{...observed,...overrides})
  for(const patch of [{firstLine:undefined},{firstLine:'另一篇'},{model:'other'},{reasoningEffort:'low'},
    {cwd:'elsewhere'},{id:crypto.randomUUID()},{title:'另一个标题'}])
    await assert.rejects(bind({detail:{...observed.detail,...patch}}))
  await assert.rejects(bind({listed:{...observed.listed,projectId:crypto.randomUUID()}}))
  const server=createServer({studio:{parameters:{type:'object',properties:{}}},html:'',desktopTasks:tasks})
  const client=new Client({name:'manual-title',version:'1.0.0'})
  const [back,front]=InMemoryTransport.createLinkedPair()
  await server.connect(back)
  await client.connect(front)
  t.after(async()=>{await client.close();await server.close()})
  const {title,...record}=meta
  const detail={...record,firstLine},listed={...record,projectId:config.recognitionProjectId}
  // On first send, the list may already have a title while read_thread returns null.
  if(mode==='deep'){detail.title=null;listed.title=title}
  const send=(d={},l={})=>client.callTool({name:'creation_studio_ai_task',arguments:{
    operation:'handoff',id:handoff.id,token:draft.match(/token=([\w-]+)/)[1],
    observed:{threadId,detail:{...detail,...d},listed:{...listed,...l}}}})
  for(const patch of [{firstLine:undefined},{firstLine:'其他任务'},{title:42},{id:crypto.randomUUID()},
    {cwd:'elsewhere'},{reasoningEffort:'low'},{model:'other'}])
    assert.equal((await send(patch)).isError,true)
  assert.equal((await send({},{projectId:crypto.randomUUID()})).isError,true)
  const result=await send()
  assert.ok(!result.isError,'新聊天缺少标题时，应按任务首行与双份元数据核验')
  const {message}=result.structuredContent
  assert.equal(message.threadId,threadId)
  assert.match(draft,/不传 title/)
  assert.doesNotMatch(draft,/cwd、title/)
  assert.doesNotMatch(message.prompt,/create_thread|send_message_to_thread|list_projects/)
  await assert.rejects(bind())
  handoff.token=message.prompt.match(/token=([\w-]+)/)[1]
  assert.equal((await tasks.read(handoff.id,handoff.token)).status,'waiting')
  const approval={modId,jobId:job.jobId,id:handoff.id,settings:handoff.settings,confirm:true,projectId:config.recognitionProjectId,threadId}
  assert.equal((await host.dispatch('desktop-ai-release',{projectRoot:f.project,...approval,projectId:crypto.randomUUID()})).body.ok,false)
  assert.equal((await host.dispatch('desktop-ai-release',{projectRoot:f.project,...approval,confirm:false})).body.ok,false)
  const save=async next=>{
    const {revision}=await call('project-record-read',{kind:'design',name:'workspace'})
    await call('project-design-save',{kind:'design',name:'workspace',revision,value:next})
  }
  await save({...value,docs:[{...value.docs[0],content:'更新后'},value.docs[1]]})
  const outdated=await host.dispatch('desktop-ai-release',{projectRoot:f.project,...approval})
  if(outdated.body.ok)await call('review-ai-cancel',{jobId:job.jobId})
  assert.equal(outdated.body.ok,false)
  assert.equal((await tasks.read(handoff.id,handoff.token)).status,'waiting')
  await save(value)
  assert.equal((await call('desktop-ai-release',approval)).released,true)
  const input=await tasks.read(handoff.id,handoff.token)
  assert.deepEqual(input.settings,{model:'gpt-6.3-astra',effort:'max'})
  assert.match(input.prompt,/星火/)
  assert.match(input.prompt,/灯盏/)
  const resume={jobId:job.jobId,planId:job.planId,confirm:true}
  const pauseAndResume=async()=>{
    assert.equal((await call('review-ai-pause',resume)).paused,true)
    assert.equal((await tasks.read(handoff.id,handoff.token)).status,'paused')
    assert.equal((await call('review-ai-resume',resume)).paused,false)
  }
  if(mode==='quick'){
    await pauseAndResume()
    assert.equal((await tasks.read(handoff.id,handoff.token)).prompt,input.prompt)
  }
  if(mode==='deep'){
    assert.equal(input.stage,'understand')
    const submit=(stage,output)=>tasks.complete(handoff.id,handoff.token,output,stage)
    await submit('understand',{terms:[],categories:[],dependencies:[]})
    await pauseAndResume()
    assert.equal((await tasks.read(handoff.id,handoff.token)).stage,'extract')
    await submit('extract',{documents:[1,2].map(number=>({number,items:[]}))})
    assert.equal((await tasks.read(handoff.id,handoff.token)).stage,'audit')
    assert.equal((await call('review-ai-read',{jobId:job.jobId})).status,'running')
  }
  const stage=mode==='deep'?'audit':undefined
  const behaviors=[{line:3,quote:'回合开始时抽1张牌',origin:'explicit',trigger:'回合开始时',
    condition:{op:'always',keys:[],text:''},actions:['抽1张牌'],cleanup:'',dependencies:[],assets:[]}]
  await assert.rejects(tasks.complete(handoff.id,handoff.token,{documents:[]},stage),/编号/)
  if(mode==='deep'){
    const audit=await tasks.read(handoff.id,handoff.token)
    assert.ok(audit.schema.properties.documents.items.properties.items.items.properties.behaviors)
  }
  const submitted=tasks.complete(handoff.id,handoff.token,{documents:[
    {number:1,items:[{kind:'cards',name:'星火',line:2,end:4,parts:[],fields:[{key:'rarity',value:'白',line:1},{key:'cost',value:'1',line:3},{key:'damage',value:'6',line:4}]}]},
    {number:2,items:[{kind:'relics',name:'灯盏',line:2,end:3,parts:[],fields:[{key:'rarity',value:'初始',line:1},{key:'timing',value:'回合开始',line:3}],
      ...(mode==='deep'?{behaviors}:{})}]}
  ]},stage)
  let done
  for(let i=0;i<150;i++){
    done=await call('review-ai-read',{jobId:job.jobId})
    if(done.status!=='running')break
    await new Promise(r=>setTimeout(r,10))
  }
  assert.equal(done.status,'ready',done.message)
  assert.equal(done.count,2)
  const receipt=await submitted
  assert.equal(receipt.status,'accepted')
  assert.equal(receipt.links.length,2)
  assert.equal(receipt.finalReply,receipt.links.join('\n\n'))
  const {outlines}=await call('review-state',{modId})
  const items=outlines.flatMap(o=>o.items)
  assert.equal(items.find(i=>i.docId==='a').behaviors,undefined)
  assert.deepEqual(items.find(i=>i.docId==='b').behaviors,mode==='deep'?behaviors:undefined)
  const texts=await Promise.all(done.receipt.files.map(f=>readFile(f.path,'utf8')))
  assert.match(texts[0],/星火/);assert.doesNotMatch(texts[0],/灯盏/)
  assert.match(texts[1],/灯盏/);assert.doesNotMatch(texts[1],/星火/)
  const state=await call('state')
  assert.deepEqual(state.drafts.cards,[])
  assert.deepEqual(state.drafts.relics,[])
  if(mode==='deep'){
    const review=await call('review-inspect',{batchId:done.batchId})
    const row=review.rows.find(r=>r.item.docId==='b')
    assert.deepEqual(row.item.behaviors,behaviors)
    const result=await call('review-apply',{token:review.token,confirm:true,decisions:[{id:row.id}]})
    assert.deepEqual(result.workspace.items.find(i=>i.id===row.designId).behaviors,behaviors)
    const saved=await call('project-record-read',{kind:'design',name:'workspace'})
    assert.deepEqual(saved.value.items.find(i=>i.id===row.designId).behaviors,behaviors)
  }
})
