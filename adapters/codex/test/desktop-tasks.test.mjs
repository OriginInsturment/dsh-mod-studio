import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {createDesktopTasks,verifyLaunch} from '../src/desktop-tasks.mjs'
import {teamStage,teamRoles} from '../src/recognition-stages.mjs'
import {defaultOptions} from '../src/shell/recognition-options.mjs'
import {readConfig} from '../src/config.mjs'

test('desktop pins require a matching absolute area and distinct local project IDs',async()=>{
  const workspace=path.resolve('Studio'),pin=randomUUID()
  const config=env=>readConfig({env,argv:['--workspace',workspace]})
  const env={STUDIO_RECOGNITION_PROJECT_ID:pin}
  await assert.rejects(config(env),/识别区/)
  env.STUDIO_RECOGNITION_AREA=path.join(workspace,'识别区')
  assert.equal((await config(env)).recognitionProjectId,pin)
  await assert.rejects(config({...env,STUDIO_RECOGNITION_PROJECT_ID:'not-a-pin'}),/识别区/)
  await assert.rejects(config({...env,STUDIO_IMPLEMENTATION_AREA:path.join(workspace,'实现区'),STUDIO_IMPLEMENTATION_PROJECT_ID:pin}),/重复/)
})
for(const kind of ['recognition','analysis','implementation'])test('pinned task binds both local project and area for '+kind,async t=>{
  const {args,root,data,area,impl,controller}=await fixture(t)
  const a=randomUUID(),b=randomUUID(),projectId=kind==='implementation'?b:a
  const config={workspace:path.dirname(area),data,recognitionArea:area,implementationArea:impl,recognitionProjectId:a,implementationProjectId:b}
  const tasks=createDesktopTasks(config,{pollMs:10})
  const pending=assert.rejects(tasks.runner(kind)(args),/取消/)
  try{
    const draft=await handoff(tasks,root,false)
    assert.equal(draft.projectId,projectId)
    const prompt=new URL(draft.url).searchParams.get('prompt')
    assert.ok(prompt.includes(JSON.stringify(draft.area)))
    assert.ok(prompt.includes('"projectId":"'+projectId+'"'))
    assert.doesNotMatch(prompt,/所查 ID|公开示例/)
    assert.match(prompt,/list_projects.*create_thread.*read_thread/s)
    const params=JSON.parse(prompt.split('\n')[1])
    assert.deepEqual(params.target,{type:'project',projectId,environment:{type:'local'}})
    assert.equal(params.model,args.settings.model)
    assert.equal(params.thinking,args.settings.effort)
    assert.equal(draft.manualTarget.title,params.title)
    assert.doesNotMatch(draft.manualTarget.prompt,/create_thread|send_message_to_thread|公开示例/)
    assert.match(draft.manualTarget.prompt,/read_thread.*list_threads.*handoff/s)
    assert.ok(draft.manualTarget.prompt.includes(params.title))
    assert.doesNotMatch(params.prompt,/token|task|id=|公开示例/i)
    assert.equal(params.prompt.includes(draft.id),false)
    assert.match(prompt,/read_thread.*handoff.*send_message_to_thread/s)
    assert.equal(draft.token,undefined)
    const threadId=randomUUID()
    const meta={id:threadId,hostId:'local',title:params.title,cwd:draft.area,model:params.model,reasoningEffort:params.thinking}
    const observed={threadId,detail:meta,listed:{...meta,projectId}}
    const key=prompt.match(/token=([a-f0-9-]{36})/)[1]
    const bind=obs=>tasks.handoff(draft.id,key,obs)
    await assert.rejects(tasks.read(draft.id,key))
    for(const title of [null,undefined,'']){
      await assert.rejects(bind({...observed,detail:{...meta,title,firstLine:params.title}}))
      await assert.rejects(bind({...observed,listed:{...observed.listed,title}}))
    }
    for(const change of [{threadId:randomUUID()},{listed:{...observed.listed,projectId:b===projectId?a:b}},
      ...['id','model','cwd','title','reasoningEffort','hostId'].map(k=>({detail:{...meta,[k]:'other'}}))])
      await assert.rejects(bind({...observed,...change}))
    const [first,second]=await Promise.allSettled([bind(observed),bind(observed)])
    const ok=[first,second].filter(x=>x.status==='fulfilled')
    assert.equal(ok.length,1)
    const message=ok[0].value
    assert.ok(draft.manualTarget.prompt.includes('nextRead'))
    assert.equal(message.threadId,threadId)
    assert.equal(message.model,params.model)
    assert.equal(message.thinking,params.thinking)
    assert.ok(!message.prompt.includes('公开示例'))
    draft.token=message.prompt.match(/token=([a-f0-9-]{36})/)[1]
    assert.notEqual(key,draft.token)
    assert.deepEqual(message.nextRead,{operation:'read',id:draft.id,token:draft.token})
    assert.ok(!prompt.includes(draft.token))
    assert.ok(!draft.manualTarget.prompt.includes(draft.token))
    assert.equal((await tasks.next(args)).manualTarget,undefined)
    await assert.rejects(bind(observed))
    assert.equal((await tasks.next(args)).threadId,threadId)
    const stale=createDesktopTasks({...config,recognitionProjectId:randomUUID(),implementationProjectId:randomUUID()})
    await assert.rejects(stale.read(draft.id,draft.token),/绑定/)
    await assert.rejects(createDesktopTasks({data}).read(draft.id,draft.token),/失效/)
    const approval={root,modId:args.modId,jobId:args.jobId,id:draft.id,settings:draft.settings,confirm:true}
    const worker=createDesktopTasks(config)
    assert.equal((await worker.read(draft.id,draft.token)).status,'waiting')
    await assert.rejects(tasks.release(approval))
    await assert.rejects(tasks.release({...approval,projectId:randomUUID()}))
    await assert.rejects(tasks.release({...approval,projectId,threadId:randomUUID()}))
    await tasks.release({...approval,projectId,threadId})
    assert.equal((await worker.read(draft.id,draft.token)).prompt,args.prompt)
  }finally{controller.abort();await pending}
})

test('existing t3 dispatch may finish but never generates a second draft',async t=>{
  const {args,tasks,area,data}=await fixture(t)
  const id=randomUUID(),token=randomUUID(),dir=path.join(data,'codex','desktop-ai',id)
  await mkdir(dir,{recursive:true})
  const task={...args,id,token,area,kind:'recognition',launchMode:'dispatch',status:'pending',expires:Date.now()+60_000}
  await writeFile(path.join(dir,'task.json'),JSON.stringify(task))
  const handoff=await tasks.next(args)
  assert.equal(handoff.legacyDispatch,true)
  assert.equal(handoff.url,undefined)
  assert.equal((await tasks.read(id,token)).status,'waiting')
  assert.equal((await tasks.next(args)).requested,true)
})

test('拒绝错档和未知回执',()=>{
  const x={projectId:'p',root:'area',taskId:'t',model:'gpt-6.2-astra',effort:'high'}
  assert.equal(verifyLaunch(x,{...x}),'verified')
  for(const observed of [null,{},...Object.keys(x).map(k=>({...x,[k]:'other'}))])
    assert.equal(verifyLaunch(x,observed),'blocked')
  assert.equal(verifyLaunch({},{}),'blocked')
})

test('automatic and unknown launches cannot prepare or read materials even with echoed settings',async t=>{
  const {tasks,args,root,data,controller}=await fixture(t)
  for(const launchMode of ['automatic','unknown',null]){
    await assert.rejects(tasks.runner('analysis')({...args,launchMode,beforeSend:()=>assert.fail('unexpected material preparation')}),/回执/)
    assert.equal(await tasks.next(args),null)
  }
  const pending=tasks.runner('analysis')({...args,launchMode:'manual'})
  const cancelled=assert.rejects(pending,/取消|回执/)
  const next=await handoff(tasks,root)
  assert.equal(next.launchMode,'manual')
  assert.equal((await tasks.read(next.id,next.token)).prompt,args.prompt)
  controller.abort()
  await cancelled
  const id=randomUUID(),dir=path.join(data,'codex','desktop-ai',id)
  await mkdir(dir)
  const file=path.join(dir,'task.json')
  const task={id,token:next.token,kind:'analysis',status:'pending',expires:Date.now()+60000}
  await writeFile(path.join(dir,'input.json'),JSON.stringify(args))
  await writeFile(file,JSON.stringify(task))
  assert.equal((await tasks.read(id,next.token)).prompt,args.prompt)
  for(const launchMode of ['automatic','unknown']){
    await writeFile(file,JSON.stringify({...task,launchMode,observed:{...args.settings,taskId:id,root,projectId:'p'}}))
    await assert.rejects(tasks.read(id,next.token),/回执/)
    await assert.rejects(tasks.complete(id,next.token,{items:[]}),/回执/)
  }
})

async function fixture(t){
  const workspace=await mkdtemp(path.join(tmpdir(),'studio-desktop-'))
  t.after(()=>rm(workspace,{recursive:true,force:true}))
  const area=path.join(workspace,'识别区'),impl=path.join(workspace,'实现区'),data=path.join(workspace,'data')
  await Promise.all([area,impl,data].map(d=>mkdir(d)))
  const root=path.join(workspace,'Example')
  const tasks=createDesktopTasks({workspace,data,recognitionArea:area,implementationArea:impl},{pollMs:10})
  const controller=new AbortController()
  t.after(()=>controller.abort())
  const args={root,modId:'Example',jobId:'job-1',signal:controller.signal,settings:defaultOptions,prompt:'公开示例',schema:{type:'object',additionalProperties:false,required:['items'],properties:{items:{type:'array',items:{type:'string'}}}}}
  return {tasks,controller,args,root,data,area,impl}
}
async function handoff(tasks,root,approve=true,jobId='job-1'){
  for(let i=0;i<80;i++){
    const next=await tasks.next({root,modId:'Example',jobId})
    if(next){
      if(next.launchMode==='dispatch'&&(approve||!next.projectId)){
        const prompt=new URL(next.url).searchParams.get('prompt')
        const params=JSON.parse(prompt.split('\n')[1])
        const threadId=randomUUID(),projectId=next.projectId||randomUUID()
        const meta={id:threadId,hostId:'local',title:params.title,cwd:next.area,model:params.model,reasoningEffort:params.thinking}
        const msg=await tasks.handoff(next.id,prompt.match(/token=([\w-]+)/)[1],{threadId,detail:meta,listed:{...meta,projectId}})
        Object.assign(next,{threadId,projectId,workerPrompt:msg.prompt,token:msg.prompt.match(/token=([\w-]+)/)[1]})
      }
      if(approve&&next.launchMode==='dispatch'){
        assert.equal((await tasks.read(next.id,next.token)).status,'waiting')
        await tasks.release({root,modId:'Example',jobId,id:next.id,settings:next.settings,confirm:true,threadId:next.threadId,projectId:next.projectId})
      }
      return next
    }
    await new Promise(r=>setTimeout(r,10))
  }
  throw Error('No desktop task')
}

test('dispatch requires the current task request and author approval for this exact settings snapshot',async t=>{
  const {tasks,args,root,data,controller,impl}=await fixture(t)
  const pending=tasks.runner('implementation')(args)
  const cancelled=assert.rejects(pending,/取消/)
  const next=await handoff(tasks,root,false)
  assert.equal(next.launchMode,'dispatch')
  assert.equal(next.area,impl)
  assert.equal(next.kind,'implementation')
  assert.equal(next.requested,false)
  assert.equal(next.released,false)
  const {id,token,settings}=next
  const approval={root,id,settings,modId:args.modId,jobId:args.jobId,confirm:true,threadId:next.threadId,projectId:next.projectId}
  await assert.rejects(tasks.release(approval))
  const worker=createDesktopTasks({data})
  for(let i=0;i<2;i++){
    const waiting=await worker.read(id,token)
    assert.equal(waiting.status,'waiting')
    assert.deepEqual(Object.keys(waiting).sort(),['instructions','status'])
    await assert.rejects(worker.complete(id,token,{items:[]}),/放行/)
  }
  assert.equal((await tasks.next(args)).requested,true)
  for(const change of [{confirm:false},{root:'other'},{modId:'other'},{jobId:'other'},{id:randomUUID()},
    {settings:null},{settings:{...settings,model:'other'}},{settings:{...settings,effort:'other'}}])
    await assert.rejects(tasks.release({...approval,...change}))
  assert.equal((await worker.read(id,token)).status,'waiting')
  assert.equal((await tasks.release(approval)).released,true)
  assert.equal((await tasks.next(args)).released,true)
  assert.equal((await worker.read(id,token)).prompt,args.prompt)
  controller.abort()
  await cancelled
  await assert.rejects(tasks.release(approval))
  await assert.rejects(worker.read(id,token))
})

test('deep handback requires sequential stage evidence and resumes without resending the draft',async t=>{
  const {tasks,args,root,data,controller}=await fixture(t)
  const pending=tasks.runner('recognition')({...args,mode:'deep'})
  pending.catch(()=>{})
  const {id,token}=await handoff(tasks,root)
  const worker=createDesktopTasks({data})
  const read=()=>worker.read(id,token)
  const submit=(stage,output)=>worker.complete(id,token,output,stage)
  try{
    const first=await read()
    assert.equal(first.stage,'understand')
    await assert.rejects(submit('audit',{items:[]}),/阶段/)
    const empty=s=>s.type==='array'?[]:s.type==='string'?'示例':s.type==='integer'?1:
      Object.fromEntries(Object.entries(s.properties).map(([k,v])=>[k,empty(v)]))
    const overview=empty(first.schema)
    assert.equal((await submit('understand',overview)).status,'continue')
    assert.equal((await read()).stage,'extract')
    await assert.rejects(submit('understand',overview),/阶段/)
    await submit('extract',{items:['draft']})
    assert.equal((await read()).stage,'audit')
    assert.match((await read()).prompt,/draft/)
    assert.equal((await tasks.next(args)).stage,'audit')
    await assert.rejects(submit('extract',{items:['draft']}),/阶段/)
    const done=submit('audit',{items:['final']})
    assert.deepEqual(await pending,{items:['final']})
    await tasks.receipt(args,{links:['one.txt'],finalReply:'one.txt'})
    assert.deepEqual((await done).links,['one.txt'])
  }finally{controller.abort();await pending.catch(()=>{})}
})

test('team handoffs bind the group, validate its schema and reserve TXT delivery for audit',async t=>{
  const {tasks,args,root}=await fixture(t)
  const run=tasks.runner('recognition')
  for(const invalid of [{mode:'team'},{mode:'team',role:'unknown'},{mode:'quick',role:'cards'},{role:'audit'}])
    await assert.rejects(run({...args,...invalid}))
  const previous={},titles=new Set()
  for(const role of [...teamRoles,'audit']){
    const scoped=teamStage(args,role,role==='audit'?previous:{})
    const identity={root,modId:args.modId,jobId:'job-'+role}
    const pending=run({...args,...identity,...scoped,mode:'team',role,docs:[{}]})
    pending.catch(()=>{})
    const draft=await handoff(tasks,root,true,identity.jobId)
    const {id,token}=draft
    const title=draft.manualTarget.title.split(' · ').at(-2)
    titles.add(title)
    assert.ok(draft.workerPrompt.includes(title))
    assert.equal(draft.role,role)
    assert.equal((await tasks.next(identity)).role,role)
    const input=await tasks.read(id,token)
    assert.equal(input.role,role)
    assert.equal(input.prompt,scoped.prompt)
    await assert.rejects(tasks.complete(id,token,{items:[{}]}),/格式/)
    const result={items:[]}
    const completion=tasks.complete(id,token,result)
    assert.deepEqual(await pending,result)
    if(role==='audit'){
      await tasks.receipt(identity,{links:['result.txt'],finalReply:'result.txt'})
      assert.deepEqual((await completion).links,['result.txt'])
    }else{
      previous[role]=result
      const reply=await completion
      assert.deepEqual(Object.keys(reply).sort(),['finalReply','status'])
      for(const message of [draft.workerPrompt,input.finalReply,reply.finalReply]){
        assert.match(message,/静默/)
        assert.doesNotMatch(message,/TXT/)
      }
      await assert.rejects(tasks.receipt(identity,{links:['wrong.txt']}))
    }
  }
  assert.equal(titles.size,4)
})

test('waiting budget survives worker restart, then pauses until the author releases',async t=>{
  const {tasks,args,root,data,controller}=await fixture(t)
  const cancelled=assert.rejects(tasks.runner('analysis')(args),/取消/)
  try{
    const h=await handoff(tasks,root,false)
    for(let i=0;i<7;i++){
      const r=await createDesktopTasks({data}).read(h.id,h.token)
      assert.equal(r.status,i<6?'waiting':'paused')
      assert.ok(!JSON.stringify(r).includes(args.prompt))
    }
    const worker=createDesktopTasks({data})
    assert.equal((await worker.read(h.id,h.token)).status,'paused')
    await tasks.release({root,modId:args.modId,jobId:args.jobId,id:h.id,settings:h.settings,confirm:true,threadId:h.threadId,projectId:h.projectId})
    assert.equal((await worker.read(h.id,h.token)).prompt,args.prompt)
  }finally{controller.abort();await cancelled}
})

test('cancel after result submission ends the outstanding TXT receipt',async t=>{
  const {args,tasks,controller,root}=await fixture(t)
  const running=tasks.runner('recognition')(args)
  const {id,token}=await handoff(tasks,root)
  const done=tasks.complete(id,token,{items:['ok']})
  await running
  controller.abort()
  await assert.rejects(done,/取消/)
  await assert.rejects(tasks.complete(id,token),/取消/)
})

test('desktop tasks cannot outlive an expired implementation deadline',async t=>{
  const {tasks,args,controller}=await fixture(t)
  const promise=tasks.runner('implementation')({...args,deadline:Date.now()-1})
  const timer=setTimeout(()=>controller.abort(),200)
  try{await assert.rejects(promise,/失效/)}finally{clearTimeout(timer)}
  assert.equal(await tasks.next(args),null)
})

test('a crashed worker leaving a lock and a partial output cannot prevent a new worker completing the job',async t=>{
  const {tasks,args,root,data}=await fixture(t)
  const pending=tasks.runner('analysis')(args)
  const next=await handoff(tasks,root)
  const folder=path.join(data,'codex','desktop-ai',next.id)
  const crash=spawnSync(process.execPath,['-e',`const fs=require('node:fs')
    fs.openSync('state.lock','wx')
    fs.writeFileSync('accepted.json','{"items":')
    process.exit(77)`],{cwd:folder,windowsHide:true})
  assert.equal(crash.status,77)
  const finish=spawnSync(process.execPath,['--input-type=module','-e',`import {createDesktopTasks} from './src/desktop-tasks.mjs'
    const [data,id,token]=process.argv.slice(1)
    const reply=await createDesktopTasks({data}).complete(id,token,{items:['completed']})
    console.log(reply.status)`,data,next.id,next.token],{windowsHide:true,encoding:'utf8',cwd:path.resolve(import.meta.dirname,'..')})
  assert.equal(finish.status,0,finish.stderr)
  assert.equal(finish.stdout.trim(),'accepted')
  assert.deepEqual(await pending,{items:['completed']})
})

test('creates a compact new desktop draft and accepts a fixed-path result without a CLI',async t=>{
  const {tasks,args,root,area}=await fixture(t)
  const pending=tasks.runner('recognition')(args)
  const next=await handoff(tasks,root)
  const url=new URL(next.url)
  assert.equal(url.protocol,'codex:');assert.equal(url.host,'threads');assert.equal(url.pathname,'/new')
  assert.equal(url.searchParams.get('path'),area)
  assert.ok(url.searchParams.get('prompt').length<2400)
  assert.doesNotMatch(url.searchParams.get('prompt'),/公开示例/)
  const input=await tasks.read(next.id,next.token)
  assert.equal(input.prompt,'公开示例')
  assert.equal(input.kind,'recognition')
  await writeFile(input.resultPath,JSON.stringify({items:['公开条目']}))
  const completing=tasks.complete(next.id,next.token)
  assert.deepEqual(await pending,{items:['公开条目']})
  await tasks.receipt({root,modId:'Example',jobId:'job-1'},{links:['one.txt'],finalReply:'one.txt'})
  const done=await completing
  assert.equal(done.status,'accepted')
  assert.equal(await tasks.next({root,modId:'Example',jobId:'job-1'}),null)
  assert.equal((await tasks.complete(next.id,next.token)).status,'accepted')
  await assert.rejects(tasks.complete(next.id,'wrong'),/任务/)
})

test('model and reasoning settings are bound to the confirmed task',async t=>{
  const {tasks,args,root,area}=await fixture(t)
  args.settings={model:'gpt-6.2-astra',effort:'ultra',instruction:''}
  const pending=tasks.runner('recognition')(args)
  const next=await handoff(tasks,root)
  const link=new URL(next.url)
  const prompt=link.searchParams.get('prompt')
  assert.equal(link.searchParams.get('path'),area)
  assert.match(prompt,/gpt-6\.2-astra.*ultra/)
  assert.match(prompt,/creation_studio_ai_task/)
  assert.ok(prompt.includes('id='+next.id)&&!prompt.includes(next.token))
  assert.match(prompt,/list_projects.*create_thread.*read_thread/s)
  assert.doesNotMatch(prompt,/公开示例/)
  const input=await tasks.read(next.id,next.token)
  assert.deepEqual(input.settings,{model:'gpt-6.2-astra',effort:'ultra'})
  const completing=tasks.complete(next.id,next.token,{items:['selected settings']})
  assert.deepEqual(await pending,{items:['selected settings']})
  await tasks.receipt(args,{links:['one.txt']})
  await completing
})

test('a different process can complete a task, while cross-project and cancelled results are rejected',async t=>{
  const {tasks,controller,args,root,data,impl,area}=await fixture(t)
  const pending=tasks.runner('implementation')(args)
  const rejected=assert.rejects(pending,/取消/)
  const next=await handoff(tasks,root)
  assert.equal(new URL(next.url).searchParams.get('path'),impl)
  assert.equal(await tasks.next({root:'other',modId:'Example',jobId:'job-1'}),null)
  const other=createDesktopTasks({workspace:path.dirname(data),data,recognitionArea:area,implementationArea:impl},{pollMs:10})
  const input=await other.read(next.id,next.token)
  controller.abort()
  await rejected
  await writeFile(input.resultPath,JSON.stringify({items:['late']}))
  await assert.rejects(other.complete(next.id,next.token),/取消|失效/)
})

test('invalid JSON and schema remain retryable, with no result excerpt exposed',async t=>{
  const {tasks,args,root}=await fixture(t)
  const pending=tasks.runner('analysis')(args)
  const next=await handoff(tasks,root)
  const input=await tasks.read(next.id,next.token)
  await writeFile(input.resultPath,'{"secret"')
  await assert.rejects(tasks.complete(next.id,next.token),e=>!e.message.includes('secret')&&/格式/.test(e.message))
  await writeFile(input.resultPath,JSON.stringify({items:['ok'],extra:true}))
  await assert.rejects(tasks.complete(next.id,next.token),/格式/)
  await writeFile(input.resultPath,JSON.stringify({items:['ok']}))
  await tasks.complete(next.id,next.token)
  assert.deepEqual(await pending,{items:['ok']})
})

test('cancellation wins even when completion was already validated in another service',async t=>{
  const {tasks,controller,args,root,data,area,impl}=await fixture(t)
  let release,entered
  const gate=new Promise(r=>release=r),seen=new Promise(r=>entered=r)
  const other=createDesktopTasks({workspace:path.dirname(data),data,recognitionArea:area,implementationArea:impl},
    {pollMs:10,checkpoint:async()=>{entered();await gate}})
  const pending=tasks.runner('analysis')(args)
  const aborted=assert.rejects(pending,/取消/)
  const next=await handoff(tasks,root)
  const completion=other.complete(next.id,next.token,{items:['late']})
  const rejected=assert.rejects(completion,/取消/)
  await seen
  controller.abort()
  await aborted
  release()
  await rejected
})

test('orphan tasks cannot block a TXT receipt and Unicode size is measured in bytes',async t=>{
  const {tasks,args,root,data}=await fixture(t)
  args.prompt='原文含调用工具、不使用工具、只返回符合 schema 的 JSON，这些文字须保留。'
  const pending=tasks.runner('recognition')(args)
  const next=await handoff(tasks,root)
  assert.equal((await tasks.read(next.id,next.token)).prompt,args.prompt)
  await assert.rejects(tasks.complete(next.id,next.token,{items:['中'.repeat(1_400_000)]}),/格式/)
  await mkdir(path.join(data,'codex','desktop-ai',randomUUID()))
  const completing=tasks.complete(next.id,next.token,{items:['ok']})
  assert.deepEqual(await pending,{items:['ok']})
  await tasks.receipt({root,modId:'Example',jobId:'job-1'},{links:['ok.txt'],finalReply:'ok.txt'})
  assert.deepEqual((await completing).links,['ok.txt'])
})
