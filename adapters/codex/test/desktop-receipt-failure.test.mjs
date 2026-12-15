import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {createDesktopTasks} from '../src/desktop-tasks.mjs'
import {designDigest} from '../src/shell/design-model.mjs'

for(const omitted of [true,false])test('desktop complete terminates when '+(omitted?'all pages are missing':'TXT export fails'),async t=>{
  const f=await workflowFixture()
  const config={...f.config,recognitionArea:path.join(f.workspace,'识别区')}
  await mkdir(config.recognitionArea)
  const tasks=createDesktopTasks(config,{pollMs:10})
  const host=await createHost({...config,desktopTasks:tasks,chatRunner:tasks.runner('recognition')},f.load)
  await host.agent({action:'open',project:f.project})
  const call=async(action,args)=>{
    const {body}=await host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...args})
    assert.equal(body.ok,true,body.error?.message)
    return body
  }
  const docIds=['a','b'],value={version:1,items:[],docs:docIds.map(id=>({id,title:id,content:'设定'+id,category:'设计'}))}
  await call('project-design-save',{kind:'design',name:'workspace',value})
  const args={mode:'quick',docIds,designDigest:await designDigest(value,docIds),transport:'chat',textReceipt:true,
    settings:{model:'gpt-6.3-astra',effort:'high',instruction:''}}
  const {planId}=await call('review-ai-plan',args)
  const {jobId}=await call('review-ai-start',{...args,planId,confirm:true})
  t.after(()=>call('review-ai-cancel',{jobId}))
  let handoff
  for(let i=0;i<150&&!handoff;i++){
    handoff=(await call('desktop-ai-next',{jobId})).handoff
    if(!handoff)await delay(10)
  }
  assert.ok(handoff)
  const {id,settings}=handoff
  const draft=new URL(handoff.url).searchParams.get('prompt')
  const threadId=crypto.randomUUID(),projectId=crypto.randomUUID()
  const meta={id:threadId,hostId:'local',title:'公开示例',firstLine:draft.split('\n')[0],cwd:handoff.area,model:settings.model,reasoningEffort:settings.effort}
  const message=await tasks.handoff(id,draft.match(/token=([\w-]+)/)[1],{threadId,detail:meta,listed:{...meta,projectId}})
  const token=message.prompt.match(/token=([\w-]+)/)[1]
  assert.equal((await tasks.read(id,token)).status,'waiting')
  await call('desktop-ai-release',{jobId,id,settings,confirm:true,threadId,projectId})
  await tasks.read(id,token)
  if(omitted){
    await assert.rejects(tasks.complete(id,token,{documents:[]}),/遗漏/)
    return
  }
  await writeFile(path.join(config.data,'codex','recognition-text'),'blocked',{flag:'wx'})
  const documents=[1,2].map(number=>({number,items:[]}))
  const reply=await tasks.complete(id,token,{documents})
  assert.equal(reply.status,'failed')
  assert.deepEqual(reply.links,[])
  assert.match(reply.finalReply,/返回创作台/)
  assert.doesNotMatch(reply.finalReply,/complete|重试/)
  assert.deepEqual(await tasks.complete(id,token),reply)
  const job=await call('review-ai-read',{jobId})
  assert.equal(job.receipt.status,'error')
})
