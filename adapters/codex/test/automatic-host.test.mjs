import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdir,rename} from 'node:fs/promises'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from './fixtures.mjs'
import {docs} from './public-rule-fixture.mjs'
import {createHost} from '../src/host.mjs'
import {createDesktopTasks} from '../src/desktop-tasks.mjs'
import {designDigest} from '../src/shell/design-model.mjs'

async function setup(t,pinned=true,{skipBinding=false,automatic=true}={}){
  const f=await workflowFixture()
  const config={...f.config,recognitionArea:path.join(f.workspace,'识别区'),
    ...(pinned?{recognitionProjectId:crypto.randomUUID()}:{})}
  if(pinned!=='missing')await mkdir(config.recognitionArea)
  const tasks=createDesktopTasks(config,{pollMs:20})
  const host=await createHost({...config,desktopTasks:tasks,chatRunner:tasks.runner('recognition')},f.load)
  await host.agent({action:'open',project:f.project})
  const dispatch=async(action,args={})=>(await host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...args})).body
  const call=async(action,args)=>{
    const r=await dispatch(action,args)
    assert.ok(r.ok,action+' '+r.error?.message)
    return r
  }
  const save=async docs=>{
    const {revision}=await call('project-record-read',{kind:'design',name:'workspace'})
    await call('project-design-save',{kind:'design',name:'workspace',revision,value:{version:1,docs,items:[]}})
  }
  await save(docs)
  const docIds=docs.map(d=>d.id),instruction='仅用于本批的私有识别要求'
  const settings={model:'gpt-6.2-astra',effort:'high',instruction}
  const opts={mode:'quick',docIds,designDigest:await designDigest({version:1,docs,items:[]},docIds),
    transport:'chat',textReceipt:true,settings}
  const plan=await call('review-ai-plan',opts)
  assert.equal(plan.automaticAvailable,!!pinned)
  const start={...opts,planId:plan.planId,confirm:true,automatic}
  if(!pinned||pinned==='missing'){
    assert.equal((await dispatch('review-ai-start',start)).ok,false)
    assert.equal((await call('review-ai-read')).status,'idle')
    return
  }
  const job=await call('review-ai-start',start)
  const identity={jobId:job.jobId,planId:plan.planId}
  t.after(()=>dispatch('review-ai-cancel',identity))
  const status=()=>call('review-ai-read',identity)
  assert.equal(job.phase,'waiting')
  if(!automatic){
    assert.equal(job.dispatchPrompt,undefined)
    for(let i=0;i<90&&(await status()).tasks[0].status!=='running';i++)await delay(20)
    return {status,call,identity,dispatch,tasks,settings,config,root:f.project}
  }
  assert.equal(job.automatic,true)
  assert.ok(job.dispatchPrompt&&!job.dispatchPrompt.includes(instruction)&&!job.dispatchPrompt.includes(f.project))
  assert.doesNotMatch(job.dispatchPrompt,/双印共鸣|潮声|晨钟/)
  const [,id,key]=job.dispatchPrompt.match(/operation="handoff",id=([\w-]+),token=([\w-]+)/)
  const {title}=JSON.parse(job.dispatchPrompt.split('\n').find(line=>line.startsWith('{')))
  for(let i=0;i<90&&(await status()).tasks[0].status!=='running';i++)await delay(20)
  for(const reply of [await status(),await call('review-ai-start',start),await call('desktop-ai-next',{jobId:job.jobId})]){
    assert.ok(!JSON.stringify(reply).includes(key))
    assert.equal(reply.dispatchPrompt,undefined)
  }
  const threadId=crypto.randomUUID()
  const detail={id:threadId,hostId:'local',title,cwd:config.recognitionArea,model:settings.model,reasoningEffort:settings.effort}
  const bind=()=>tasks.handoff(id,key,{threadId,detail,listed:{...detail,projectId:config.recognitionProjectId}})
  if(skipBinding)return {bind,call,status,identity}
  const {nextRead}=await bind()
  const read=()=>tasks.read(id,nextRead.token)
  return {call,status,read,save,identity,dispatch,instruction,id,threadId,settings,projectId:config.recognitionProjectId}
}
test('缺少指定识别区拒绝自动模式',async t=>setup(t,false))
test('单聊天手动任务只允许一个窗口发起打开，另一窗口可查看同一份草稿',async t=>{
  const {call,identity,tasks,config,root}=await setup(t,true,{automatic:false})
  const {handoff}=await call('desktop-ai-next',identity)
  const target={root,modId:'ExampleMod',jobId:identity.jobId,taskId:handoff.id}
  const other=createDesktopTasks(config)
  const replies=await Promise.allSettled([tasks.opened(target),other.opened(target)])
  assert.equal(replies.filter(r=>r.status==='fulfilled').length,1)
  await other.opened({...target,copyOnly:true})
  await assert.rejects(tasks.opened(target),/打开记录/)
  const follow=(await call('desktop-ai-next',identity)).handoff
  assert.equal(follow.opened,true)
  assert.equal(follow.url,handoff.url)
})
test('已发布任务文件失踪可停止等待，原文件复原后拒绝交接',async t=>{
  const {call,status,identity,config}=await setup(t,true,{automatic:false})
  const {handoff}=await call('desktop-ai-next',identity)
  const file=path.join(config.data,'codex','desktop-ai-pinned',handoff.id,'task.json')
  await rename(file,file+'.moved')
  assert.equal((await call('review-ai-cancel',identity)).status,'cancelled')
  await rename(file+'.moved',file)
  assert.equal((await status()).status,'cancelled')
  assert.equal((await call('desktop-ai-next',identity)).handoff,null)
})
test('明确拒绝只暂停尚未绑定的原批次',async t=>{
  const {status,call,identity}=await setup(t,true,{skipBinding:true})
  await call('review-ai-pause',{...identity,confirm:true,dispatchRejected:true})
  assert.equal((await status()).paused,true)
  assert.match((await status()).message,/拒绝/)
  const bound=await setup(t)
  await bound.call('review-ai-pause',{...bound.identity,confirm:true,dispatchRejected:true})
  assert.equal((await bound.status()).paused,false)
})
test('手动未点开聊天不计时，点开后无回报则暂停；恢复不重复打开',async t=>{
  const {call,status,identity}=await setup(t,true,{automatic:false})
  const now=Date.now()
  let offset=180000
  t.mock.method(Date,'now',()=>now+offset)
  await delay(1650)
  assert.equal((await status()).paused,false)
  const {handoff}=await call('desktop-ai-next',identity)
  await call('desktop-ai-opened',{jobId:identity.jobId,id:handoff.id})
  await delay(1650)
  offset+=121000
  for(let i=0;i<50&&!(await status()).paused;i++)await delay(70)
  assert.equal((await status()).paused,true)
  const resumed=await call('review-ai-resume',{...identity,confirm:true})
  assert.equal(resumed.paused,false)
  assert.equal(resumed.dispatchPrompt,undefined)
})
test('自动调度仅打开聊天时，等待超时暂停、阻止迟到交接，可取消',async t=>{
  const {bind,call,status,identity}=await setup(t,true,{skipBinding:true})
  const now=Date.now()
  t.mock.method(Date,'now',()=>now+125000)
  for(let i=0;i<60&&!(await status()).paused;i++)await delay(60)
  const stopped=await status()
  assert.equal(stopped.paused,true)
  assert.match(stopped.message,/未收到.*聊天/)
  await assert.rejects(bind(),/暂停/)
  assert.equal((await call('review-ai-cancel',identity)).status,'cancelled')
})
test('手动模式按聊天回报显示等待、绑定、放行与结果阶段',async t=>{
  const {call,status,identity,tasks,settings,config}=await setup(t,true,{automatic:false})
  const {handoff}=await call('desktop-ai-next',identity)
  const prompt=new URL(handoff.url).searchParams.get('prompt')
  const title='手动识别',firstLine=prompt.split('\n')[0]
  const key=prompt.match(/token=([\w-]+)/)[1],threadId=crypto.randomUUID()
  const detail={id:threadId,hostId:'local',title,firstLine,cwd:config.recognitionArea,model:settings.model,reasoningEffort:settings.effort}
  const projectId=config.recognitionProjectId
  const {nextRead}=await tasks.handoff(handoff.id,key,{threadId,detail,listed:{...detail,projectId}})
  assert.equal((await status()).phase,'bound')
  assert.equal((await tasks.read(handoff.id,nextRead.token)).status,'waiting')
  assert.equal((await status()).phase,'requested')
  await call('desktop-ai-release',{...identity,id:handoff.id,threadId,projectId,settings,confirm:true})
  assert.equal((await status()).phase,'released')
})
test('识别区目录已不存在时不生成调度请求',async t=>setup(t,'missing'))
test('快速识别仅首次返回调度请求，暂停后显式恢复并自动放行',async t=>{
  const {call,status,read,identity,dispatch,instruction,id,threadId,settings,projectId}=await setup(t)
  assert.equal((await read()).status,'waiting')
  assert.equal((await dispatch('desktop-ai-release',{...identity,id,threadId,projectId,settings,confirm:true})).ok,false)
  await call('review-ai-pause',{...identity,confirm:true})
  assert.equal((await read()).status,'paused')
  assert.equal((await call('review-ai-resume',{...identity,confirm:true})).dispatchPrompt,undefined)
  for(let i=0;i<60;i++){
    const r=await read()
    if(r.prompt){
      assert.ok(r.prompt.includes(instruction))
      assert.equal((await status()).automatic,true)
      return
    }
    await delay(80)
  }
  assert.fail('自动放行超时')
})
test('聊天已绑定但正文变化时不得自动提供材料',async t=>{
  const {save,read,status}=await setup(t)
  await save([{...docs[0],content:'已重写'},docs[1]])
  assert.equal((await read()).status,'waiting')
  for(let i=0;i<60;i++){
    const j=await status()
    if(j.status==='error'||j.paused){
      assert.match(j.message,/变化|核对|停止/)
      const r=await read().catch(()=>null)
      assert.ok(!r?.prompt)
      return
    }
    await delay(80)
  }
  assert.fail('变化后没有停止')
})
