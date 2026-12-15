import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {createDesktopTasks} from '../src/desktop-tasks.mjs'
import {teamStage} from '../src/recognition-stages.mjs'
import {defaultOptions} from '../src/shell/recognition-options.mjs'

const output={items:[]}
async function fixture(t,checkpoint){
  const workspace=await mkdtemp(path.join(tmpdir(),'studio-resume-'))
  const data=path.join(workspace,'data'),taskId=randomUUID()
  const controller=new AbortController()
  const pending=[]
  t.after(async()=>{
    controller.abort()
    await Promise.allSettled(pending)
    await rm(workspace,{recursive:true,force:true})
  })
  const open=()=>createDesktopTasks({workspace,data},{pollMs:10,timeoutMs:5000,checkpoint})
  const panel=open(),worker=open()
  const args={root:path.join(workspace,'Example'),modId:'Example',jobId:'job-1',taskId,
    settings:defaultOptions,signal:controller.signal,mode:'quick',docs:[{}],prompt:'原文',
    schema:{type:'object',properties:{items:{type:'array',items:{type:'string'}}},required:['items'],additionalProperties:false}}
  const run=(owner,changes={})=>{
    const promise=owner.runner('recognition')({...args,...changes})
    promise.catch(()=>{})
    pending.push(promise)
    return promise
  }
  const start=async(changes={})=>{
    const {promise,resolve,reject}=Promise.withResolvers()
    const done=run(panel,{...changes,onStarted:resolve})
    done.catch(reject)
    assert.equal(await promise,taskId)
    const draft=await panel.next(args)
    const threadId=randomUUID(),projectId=randomUUID()
    const meta={id:threadId,hostId:'local',cwd:draft.area,title:draft.manualTarget.title,
      model:draft.settings.model,reasoningEffort:draft.settings.effort}
    const key=draft.manualTarget.prompt.match(/token=([\w-]+)/)[1]
    const bind=()=>worker.handoff(taskId,key,{threadId,detail:meta,listed:{...meta,projectId}})
    const release=()=>panel.release({...args,id:taskId,confirm:true,threadId,projectId})
    return {done,bind,release}
  }
  const directory=path.join(data,'codex','desktop-ai',taskId)
  return {args,panel,worker,open,run,start,directory,id:taskId,control:action=>open().recognitionControl(args,action)}
}

test('deep pause blocks binding, release and the next stage while saving a released result',async t=>{
  const {args,panel,worker,start,id,control}=await fixture(t)
  assert.equal(await control('inspect'),null)
  const {done,bind,release}=await start({mode:'deep',recover:true})
  assert.equal(await panel.recognitionControl({...args,root:'other'},'pause'),null)
  assert.deepEqual(await control('pause'),{id,status:'pending',stage:'understand',paused:true,released:false})
  await assert.rejects(bind(),/暂停/)
  assert.deepEqual(await panel.next(args),{id,paused:true,stage:'understand'})
  await control('resume')
  const {nextRead:{token}}=await bind()
  const read=()=>worker.read(id,token)
  assert.equal((await read()).status,'waiting')
  await control('pause')
  await assert.rejects(release(),/暂停/)
  assert.equal((await control('inspect')).released,false)
  await control('resume')
  await release()
  assert.equal((await read()).stage,'understand')
  await control('pause')
  const overview={terms:[],categories:[],dependencies:[]}
  assert.equal((await worker.complete(id,token,overview,'understand')).status,'paused')
  assert.deepEqual(Object.keys(await read()).sort(),['instructions','status'])
  assert.equal((await worker.complete(id,token,output,'extract')).status,'paused')
  assert.deepEqual(await panel.next(args),{id,stage:'extract',paused:true})
  await control('resume')
  assert.equal((await read()).stage,'extract')
  assert.equal((await worker.complete(id,token,output,'extract')).status,'continue')
  assert.equal((await read()).stage,'audit')
  assert.equal((await control('cancel')).status,'cancelled')
  await assert.rejects(done,/取消/)
  await assert.rejects(worker.complete(id,token,output,'audit'),/取消/)
  await assert.rejects(read(),/取消/)
  await assert.rejects(control('resume'),/取消/)
  assert.equal(await panel.next(args),null)
})

test('resume reuses the same destination, input and handback without repeating chat setup',async t=>{
  const {args,panel,worker,open,run,start,directory,id,control}=await fixture(t)
  const {done,bind,release}=await start()
  const {nextRead:{token},threadId}=await bind()
  assert.equal((await worker.read(id,token)).status,'waiting')
  await release()
  const taskPath=path.join(directory,'task.json')
  const original=await readFile(taskPath,'utf8')
  assert.match(JSON.parse(original).inputHash,/^[0-9a-f]{64}$/)
  await control('pause')
  assert.equal((await worker.complete(id,token,output)).status,'paused')
  assert.deepEqual(await control('inspect'),{id,status:'complete',paused:true,released:true})
  assert.deepEqual(await panel.next(args),{id,paused:true})
  await control('resume')
  assert.deepEqual(await done,output)
  const restarted=open()
  const unexpected=()=>assert.fail('unexpected new chat')
  const started=[]
  const recovery={recover:true,onStarted:id=>started.push(id),onThread:unexpected}
  for(const mismatch of [{taskId:undefined},{taskId:randomUUID()},{mode:'deep'},{prompt:'changed'},{schema:{}},
    {root:path.join(args.root,'different')},{modId:'Other'},{jobId:'other'},{docs:[{},{}]},
    {settings:{...defaultOptions,effort:'high'}},{settings:{...defaultOptions,model:'gpt-6.2-astra'}}])
    await assert.rejects(run(restarted,{...recovery,...mismatch}),/失效/)
  assert.deepEqual(await run(restarted,recovery),output)
  assert.deepEqual(started,[id])
  assert.equal(await readFile(taskPath,'utf8'),original)
  assert.equal(JSON.parse(await readFile(path.join(directory,'destination','output.json'))).threadId,threadId)
  assert.deepEqual(await readdir(path.dirname(directory)),[id])
  await restarted.receipt(args,{links:['one.txt']})
  assert.deepEqual(await worker.read(id,token),{status:'accepted',links:['one.txt']})
  assert.deepEqual((await worker.complete(id,token)).links,['one.txt'])
})

test('interrupted manual team worker recovers only identical input, role and unexpired snapshot',async t=>{
  const {args,panel,worker,run,open,id,directory,control}=await fixture(t)
  const team={...teamStage(args,'cards'),mode:'team',role:'cards',launchMode:'manual'}
  // Stop after the task was durably created and before its poller was registered.
  await assert.rejects(run(panel,{...team,onStarted(){throw Error('interrupted')}}),/interrupted/)
  const {token}=await panel.next(args)
  const recovered={...team,recover:true}
  await assert.rejects(run(open(),{...recovered,role:'other'}),/失效/)
  const file=path.join(directory,'input.json'),input=await readFile(file,'utf8')
  await writeFile(file,input+' ')
  await assert.rejects(run(open(),recovered),/失效/)
  await assert.rejects(worker.read(id,token),/失效/)
  await writeFile(file,input)
  const done=run(open(),recovered)
  assert.equal((await worker.read(id,token)).role,'cards')
  await control('pause')
  assert.equal((await worker.complete(id,token,output)).status,'accepted')
  assert.deepEqual(await panel.next(args),{id,role:'cards',paused:true})
  await control('resume')
  assert.deepEqual(await done,output)
  const reply=await worker.read(id,token)
  assert.deepEqual(Object.keys(reply).sort(),['finalReply','status'])
  assert.match(reply.finalReply,/静默/)
  const task=path.join(directory,'task.json')
  await writeFile(task,JSON.stringify({...JSON.parse(await readFile(task)),expires:Date.now()-1}))
  assert.equal((await control('inspect')).status,'expired')
  await assert.rejects(run(open(),recovered),/失效/)
})

test('a partial task directory is never replaced during recovery',async t=>{
  const {panel,run,directory}=await fixture(t)
  await mkdir(directory,{recursive:true})
  await writeFile(path.join(directory,'task.json'),'{')
  await assert.rejects(run(panel,{recover:true}),/失效/)
  assert.deepEqual(await readdir(directory),['task.json'])
})

test('detach keeps the pending release and completed output for an explicit second host',async t=>{
  const {panel,worker,open,run,start,args,id,control}=await fixture(t)
  const first=new AbortController()
  const {done,bind,release}=await start({signal:first.signal})
  const {nextRead:{token},threadId}=await bind()
  assert.equal((await worker.read(id,token)).status,'waiting')
  await control('pause')
  first.abort('recognition-detach')
  await assert.rejects(done,/断开/)
  assert.deepEqual(await control('inspect'),{id,status:'pending',paused:true,released:false})
  await control('resume')
  await assert.rejects(release(),/失效/)
  const second=new AbortController(),restarted=open()
  const h=await restarted.next(args)
  assert.equal(h.threadId,threadId)
  assert.equal(h.url,undefined)
  let checks=0
  const resumed=run(restarted,{recover:true,signal:second.signal,beforeRelease:()=>checks++})
  const approval={...args,id,threadId,confirm:true,projectId:h.projectId}
  // The owner registers its release callback after checking the disk snapshot.
  for(let i=0;i<50;i++){
    try{await restarted.release(approval);break}
    catch(e){if(!/失效/.test(e.message)||i===49)throw e}
    await new Promise(resolve=>setTimeout(resolve,10))
  }
  assert.equal(checks,1)
  assert.equal((await worker.read(id,token)).prompt,args.prompt)
  const accepted=worker.complete(id,token,output)
  assert.deepEqual(await resumed,output)
  second.abort('recognition-detach')
  assert.deepEqual(await run(panel,{recover:true}),output)
  await panel.receipt(args,{links:['restored.txt']})
  assert.deepEqual((await accepted).links,['restored.txt'])
  assert.equal((await control('inspect')).status,'complete')
})

test('deep checkpoints survive host detach and resume at extract',async t=>{
  const {start,worker,id,run,open,args,control}=await fixture(t)
  const controller=new AbortController()
  const {bind,release,done}=await start({mode:'deep',signal:controller.signal})
  const {nextRead:{token}}=await bind()
  await worker.read(id,token)
  await release()
  assert.equal((await worker.read(id,token)).stage,'understand')
  await worker.complete(id,token,{terms:[],categories:[],dependencies:[]},'understand')
  await control('pause')
  controller.abort('recognition-detach')
  await assert.rejects(done,/断开/)
  const restarted=open()
  const resumed=run(restarted,{mode:'deep',recover:true})
  assert.deepEqual(await restarted.next(args),{id,stage:'extract',paused:true})
  await control('resume')
  assert.equal((await worker.read(id,token)).stage,'extract')
  await worker.complete(id,token,output,'extract')
  assert.equal((await worker.read(id,token)).stage,'audit')
  const completion=worker.complete(id,token,output,'audit')
  assert.deepEqual(await resumed,output)
  await restarted.receipt(args,{links:['deep.txt']})
  assert.deepEqual((await completion).links,['deep.txt'])
})

test('older hashless recognition snapshots compare the exact original payload on resume',async t=>{
  const {panel,worker,run,open,directory,args,id}=await fixture(t)
  const manual={launchMode:'manual'}
  await assert.rejects(run(panel,{...manual,onStarted(){throw Error('interrupted')}}),/interrupted/)
  const pathToTask=path.join(directory,'task.json')
  const legacy=JSON.parse(await readFile(pathToTask))
  delete legacy.inputHash
  await writeFile(pathToTask,JSON.stringify(legacy))
  await assert.rejects(run(open(),{...manual,recover:true,prompt:'different'}),/失效/)
  const owner=open(),done=run(owner,{...manual,recover:true})
  assert.equal((await worker.read(id,legacy.token)).prompt,args.prompt)
  const submitted=worker.complete(id,legacy.token,output)
  assert.deepEqual(await done,output)
  await owner.receipt(args,{links:['legacy.txt']})
  assert.deepEqual((await submitted).links,['legacy.txt'])
})

test('direct control matches every identity field and never falls back to another task',async t=>{
  const {panel,start,run,args,id,control}=await fixture(t)
  const {done}=await start()
  for(const change of [{jobId:'other'},{modId:'Other'},{root:'other'},{taskId:randomUUID()}]){
    assert.equal(await panel.recognitionControl({...args,...change},'cancel'),null)
    assert.equal(await panel.next({...args,...change}),null)
  }
  await assert.rejects(panel.recognitionControl({...args,taskId:'../invalid'},'cancel'))
  const second=randomUUID()
  const ready=Promise.withResolvers()
  const duplicate=run(panel,{taskId:second,onStarted:ready.resolve})
  await ready.promise
  await assert.rejects(panel.recognitionControl({...args,taskId:undefined},'inspect'))
  assert.equal((await control('pause')).id,id)
  assert.equal((await panel.recognitionControl({...args,taskId:second},'inspect')).paused,false)
  assert.equal((await control('cancel')).status,'cancelled')
  await assert.rejects(done,/取消/)
  await panel.recognitionControl({...args,taskId:second},'cancel')
  await assert.rejects(duplicate,/取消/)
})

test('concurrent TXT receipts have a single immutable winner across hosts',async t=>{
  const {args,worker,panel,open,start,id}=await fixture(t)
  const {done,bind,release}=await start()
  const {nextRead:{token}}=await bind()
  await worker.read(id,token)
  await release()
  const reply=worker.complete(id,token,output)
  await done
  const receipts=['first.txt','second.txt'].map(name=>({links:[name],finalReply:name}))
  const results=await Promise.allSettled(receipts.map(value=>open().receipt(args,value)))
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  const winner=receipts[results.findIndex(x=>x.status==='fulfilled')]
  assert.deepEqual((await reply).links,winner.links)
  await panel.receipt(args,{finalReply:winner.finalReply,links:winner.links})
  await assert.rejects(panel.receipt(args,{links:[]}),/不同/)
  assert.deepEqual((await worker.complete(id,token)).links,winner.links)
})

test('abort before creation and during initialization does not leave a usable draft',async t=>{
  const {panel,run,args,control}=await fixture(t)
  const early=new AbortController()
  await assert.rejects(run(panel,{signal:early.signal,beforeSend:()=>early.abort()}),/取消/)
  assert.equal(await control('inspect'),null)
  const late=new AbortController()
  await assert.rejects(run(panel,{signal:late.signal,onStarted:()=>late.abort()}),/取消/)
  assert.equal((await control('inspect')).status,'cancelled')
  assert.equal(await panel.next(args),null)
  await assert.rejects(run(panel,{recover:true}),/取消/)
})

test('same host can reattach immediately after detach without losing the new release callback',async t=>{
  const {args,panel,run,start,worker,id}=await fixture(t)
  const first=new AbortController()
  const {done,bind,release}=await start({signal:first.signal})
  const {nextRead:{token}}=await bind()
  await worker.read(id,token)
  const ready=Promise.withResolvers()
  let approvals=0
  first.abort('recognition-detach')
  const resumed=run(panel,{recover:true,onStarted:ready.resolve,beforeRelease:()=>approvals++})
  resumed.catch(ready.reject)
  assert.equal(await ready.promise,id)
  await assert.rejects(done,/断开/)
  await release()
  assert.equal(approvals,1)
  assert.equal((await worker.read(id,token)).prompt,args.prompt)
  const reply=worker.complete(id,token,output)
  await resumed
  await panel.receipt(args,{links:['same.txt']})
  assert.deepEqual((await reply).links,['same.txt'])
})

test('pause and cancel while checking release never authorize the pending worker',async t=>{
  for(const action of ['pause','cancel']){
    const {worker,id,control,start}=await fixture(t)
    const gate=Promise.withResolvers(),entered=Promise.withResolvers()
    const {done,bind,release}=await start({beforeRelease:async()=>{entered.resolve();await gate.promise}})
    const {nextRead:{token}}=await bind()
    assert.equal((await worker.read(id,token)).status,'waiting')
    const approval=release()
    await entered.promise
    await control(action)
    gate.resolve()
    await assert.rejects(approval,/暂停|取消/)
    assert.equal((await control('inspect')).released,false)
    if(action==='pause'){
      assert.equal((await worker.read(id,token)).status,'paused')
      await control('cancel')
    }
    await assert.rejects(done,/取消/)
    await assert.rejects(worker.read(id,token),/取消/)
  }
})

test('a pause after binding preserves nextRead and a cancellation still blocks the handoff',async t=>{
  for(const action of ['pause','cancel']){
    const gate=Promise.withResolvers(),bound=Promise.withResolvers()
    const {start,worker,control,id}=await fixture(t,async event=>{
      if(event==='after-destination'){
        bound.resolve()
        await gate.promise
      }
    })
    const {bind,done}=await start()
    const handoff=bind()
    await bound.promise
    await control(action)
    gate.resolve()
    if(action==='pause'){
      const {nextRead}=await handoff
      assert.equal(nextRead.id,id)
      assert.equal((await worker.read(id,nextRead.token)).status,'paused')
      await control('resume')
      assert.equal((await worker.read(id,nextRead.token)).status,'waiting')
      await assert.rejects(bind(),/已交接/)
      await control('cancel')
    }else await assert.rejects(handoff,/取消/)
    await assert.rejects(done,/取消/)
  }
})

test('new publication runs under the host checkpoint and a reconnect skips publication',async t=>{
  const {panel,args,id,control,run,directory}=await fixture(t)
  const first=new AbortController(),events=[]
  const started=Promise.withResolvers()
  const done=run(panel,{signal:first.signal,publishTask:async write=>{
    await assert.rejects(readdir(directory),{code:'ENOENT'})
    events.push('begin')
    await write()
    assert.equal((await control('inspect')).id,id)
    assert.equal(JSON.parse(await readFile(path.join(directory,'input.json'))).prompt,args.prompt)
    await control('pause')
    events.push('published')
  },onStarted:()=>{events.push('started');started.resolve()}})
  done.catch(started.reject)
  await started.promise
  assert.deepEqual(events,['begin','published','started'])
  assert.deepEqual(await panel.next(args),{id,paused:true})
  first.abort('recognition-detach')
  await assert.rejects(done,/断开/)
  const resumed=Promise.withResolvers()
  const reconnect=run(panel,{recover:true,publishTask:()=>assert.fail('unexpected publication'),onStarted:resumed.resolve})
  reconnect.catch(resumed.reject)
  assert.equal(await resumed.promise,id)
  await control('cancel')
  await assert.rejects(reconnect,/取消/)
})

test('a checkpoint blocked by pause or cancelled before write cannot publish a new task',async t=>{
  const {panel,run,control,directory}=await fixture(t)
  await assert.rejects(run(panel,{publishTask:()=>{throw Error('paused')}}),/paused/)
  assert.equal(await control('inspect'),null)
  const controller=new AbortController()
  await assert.rejects(run(panel,{signal:controller.signal,publishTask:async write=>{
    controller.abort()
    await write()
  }}),/取消/)
  await assert.rejects(readdir(directory),{code:'ENOENT'})
})
