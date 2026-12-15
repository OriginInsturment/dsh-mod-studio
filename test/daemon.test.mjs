import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile,rm,readdir,mkdir} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:net'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {startDaemon} from '../daemon.mjs'
import {connectWorker,workerHub,receipts} from '../worker.mjs'
import {callBridge,callDsh} from '../client.mjs'
import {broker} from '../broker.mjs'
import {routes} from '../routes.mjs'

const inspect=async()=>({codex:{available:true,models:[]}})
const capabilities=async()=>({available:true,background:true,models:['test/model']})
const task={project:'test',layer:'chat',mode:'text',display:'background',target:'default',request:'测试正文'}
const execute=(service,signal=AbortSignal.timeout(8000),onSession)=>service.adapters.execute({...task,to:'dsh'},signal,onSession)
const status=async service=>(await service.adapters.inspect()).dsh
async function until(check){
  for(let i=0;i<160;i++){
    if(await check())return
    await sleep(25)
  }
  assert.fail('执行端状态未更新')
}
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'bridge-daemon-'))
  const endpoints=[]
  async function start(run){
    const service=await startDaemon({root,overrides:{inspect,run}})
    endpoints.push(service)
    return service
  }
  function worker(run,inspect=capabilities){
    const w=connectWorker({},{root,interval:25,overrides:{run,inspect}})
    endpoints.push(w)
    return w
  }
  t.after(async()=>{
    for(const endpoint of endpoints.reverse())await endpoint.close()
    await rm(root,{recursive:true,force:true})
  })
  return {root,start,worker}
}

test('独立进程无 DSH 可启动，同目录互斥，普通客户端不能管理、执行或访问创作台',async t=>{
  const {root,start}=await fixture(t)
  const service=await start()
  assert.equal((await callBridge({action:'status'},root)).dsh.online,false)
  await assert.rejects(start(),/已运行/)
  const endpoint=JSON.parse(await readFile(join(root,'endpoint.json'),'utf8'))
  assert.equal(new Set([endpoint.client,endpoint.dsh,endpoint.worker,endpoint.studio]).size,4)
  for(const path of ['/worker','/api/state','/studio','/dsh']){
    const response=await fetch('http://127.0.0.1:'+service.port+path,{
      method:'POST',headers:{'X-Bridge-Client':endpoint.client,'Content-Type':'application/json'},body:'{}'})
    assert.equal(response.status,403)
  }
  const args={...task,action:'submit',id:'owner-test'}
  assert.equal((await callDsh(args,'agent-one',root)).status,'pending')
  await assert.rejects(callDsh({...args,action:'get'},'agent-two',root))
  await assert.rejects(callBridge({...args,action:'get'},root))
})

test('旧服务仍在线时不覆盖端点，退出后可接管',async t=>{
  const {root,start}=await fixture(t)
  const legacy=createServer(socket=>socket.destroy())
  await new Promise(resolve=>legacy.listen(0,'127.0.0.1',resolve))
  const file=join(root,'endpoint.json')
  const contents=JSON.stringify({port:legacy.address().port,client:'a'.repeat(64)})
  await writeFile(file,contents)
  try{
    await assert.rejects(start(),/旧版/)
    assert.equal(await readFile(file,'utf8'),contents)
  }finally{await new Promise(resolve=>legacy.close(resolve))}
  await start()
})

test('离线排队可取消，DSH 重连后只领取一次，回传会话编号，关闭后 Codex 继续',async t=>{
  const {start,worker}=await fixture(t)
  const resume=Promise.withResolvers()
  const service=await start(async(to,opts)=>{
    assert.equal(to,'codex')
    await resume.promise
    return opts.prompt
  })
  const stop=new AbortController()
  const cancelled=execute(service,stop.signal)
  await sleep(40)
  stop.abort()
  await assert.rejects(cancelled)
  let session,count=0
  const sent=execute(service,undefined,id=>{session=id})
  await sleep(40)
  const host=worker(async opts=>{count++;await opts.onSession('test-session');return opts.prompt})
  assert.equal((await sent).text,task.request)
  assert.equal(session,'test-session')
  assert.equal(count,1)
  const cli=service.adapters.execute({...task,to:'codex'},AbortSignal.timeout(8000))
  await host.close()
  assert.equal((await status(service)).online,false)
  resume.resolve()
  assert.equal((await cli).text,task.request)
})

test('执行中断开不重发，重启服务可自动重新注册',async t=>{
  const {start,worker}=await fixture(t)
  const service=await start()
  let count=0
  const host=worker(async({signal})=>{
    count++
    await sleep(8000,null,{signal})
    return '迟到回复'
  })
  const pending=assert.rejects(execute(service),/断开|核实/)
  await until(()=>count===1)
  await host.close()
  await pending
  worker(async()=>{count++;return '新任务'})
  await until(async()=>(await status(service)).online)
  await service.close()
  const next=await start()
  await until(async()=>(await status(next)).online)
  assert.equal((await execute(next)).text,'新任务')
  assert.equal(count,2)
})

test('离线批准显示等待，领取前取消有明确停止证据，重启后不派发',async t=>{
  const {root,start,worker}=await fixture(t)
  const service=await start()
  const id='cancel-offline'
  await callBridge({...task,id,action:'submit'},root)
  const [row]=(await service.state()).tasks
  await service.queue.action({...row,action:'approve'})
  const query={id,project:task.project,action:'get'}
  await until(async()=>(await callBridge(query,root)).waiting===true)
  await callBridge({...query,action:'cancel'},root)
  assert.equal((await callBridge({...query,action:'wait'},root)).status,'cancelled')
  await service.close()
  const replacement=await start()
  let count=0
  worker(async()=>{count++;return '不应调用'})
  await until(async()=>(await status(replacement)).online)
  assert.equal((await callBridge(query,root)).status,'cancelled')
  assert.equal(count,0)
})

test('已领取的任务可停止，迟到结果不可交付，模型切换拒绝发送',async t=>{
  const {start,worker}=await fixture(t)
  const service=await start()
  let received,stopped=false,count=0
  worker(async({signal})=>{
    count++
    received=true
    await sleep(8000,null,{signal}).catch(()=>{stopped=true})
    return '迟到回复'
  })
  const stop=new AbortController()
  const pending=assert.rejects(execute(service,stop.signal))
  await until(()=>received)
  stop.abort()
  await pending
  await until(()=>stopped)
  await assert.rejects(service.adapters.execute({...task,to:'dsh',model:'test/other'},AbortSignal.timeout(3000)),/模型/)
  assert.equal(count,1)
})

test('普通聊天绑定提交时的在线 DSH 模型，模型变动不会静默改派',async t=>{
  const {start,worker}=await fixture(t)
  const service=await start()
  let name='first',calls=0
  worker(async()=>{calls++;return '未授权'},async()=>({...await capabilities(),models:[name]}))
  await until(async()=>(await status(service)).online)
  const id='model-approval'
  await service.queue.rpc('codex',{...task,action:'submit',id})
  const [item]=(await service.state()).tasks
  assert.equal(item.model,'first')
  name='changed'
  await until(async()=>(await status(service)).models[0]===name)
  await service.queue.action({...item,action:'approve'})
  const result=await service.queue.rpc('codex',{id,project:task.project,action:'wait'})
  assert.equal(result.status,'failed')
  assert.equal(calls,0)
})

test('执行端无回执超时或过期后不能提交，另一端可接管未发任务',async()=>{
  const hub=workerHub({ttl:60})
  const signal=AbortSignal.timeout(3000)
  const state=await capabilities()
  const poll=worker=>hub.rpc({action:'poll',active:[],worker,state})
  const waiting=[1,2,3].map(n=>hub.run({prompt:String(n),display:'background',signal}))
  const missing=Promise.all(waiting.slice(0,2).map(p=>assert.rejects(p,/核实/)))
  const first=await poll('first')
  assert.deepEqual(first.jobs.map(job=>job.prompt),['1','2'])
  await assert.rejects(poll('second'),/在线/)
  await sleep(110)
  assert.equal(hub.inspect().online,false)
  await missing
  const {jobs}=await poll('second')
  assert.deepEqual(jobs.map(job=>job.prompt),['3'])
  await assert.rejects(hub.rpc({action:'finish',worker:'first',id:first.jobs[0].id,text:'迟到'}))
  await hub.rpc({action:'finish',worker:'second',id:jobs[0].id,text:'完成'})
  assert.equal(await waiting[2],'完成')
  hub.close()
})

test('DSH 插件先启动，服务后上线可登记真实适配器并只发送已批准正文',async t=>{
  const {root,start}=await fixture(t)
  const calls=[]
  const ctx={
    agentDefaultModel:{currentSelection:()=>({provider:'test',model:'mock'})},
    llm:{prepareCall:async config=>({config,async *stream(args){
      calls.push(args.messages[0].content[0].text)
      yield {type:'text-delta',index:0,text:'模拟结果'}
      yield {type:'finish',reason:{kind:'stop'}}
    }})}
  }
  const host=connectWorker(ctx,{root,interval:25})
  try{
    await sleep(40)
    const service=await start()
    await until(async()=>(await status(service)).background)
    const args={...task,id:'local-test-001',action:'submit'}
    await callBridge(args,root)
    const queued=(await service.state()).tasks.find(job=>job.id===args.id)
    assert.deepEqual(calls,[])
    await service.queue.action({id:args.id,revision:queued.revision,action:'approve'})
    const result=await callBridge({id:args.id,project:task.project,action:'wait'},root)
    assert.equal(result.result,'模拟结果')
    assert.deepEqual(calls,[task.request])
  }finally{await host.close()}
})

test('独立服务从已连接执行端加载明确授权的 DSH 文本技能，来源变更拒用',async t=>{
  const {root,start}=await fixture(t)
  const approved={name:'fixture',provider:'test',source:'runtime',textOnly:true}
  const row={...approved,invocation:{modelInvocable:true},content:'只核对有来源的段落'}
  const skills={list:async()=>[row],get:async()=>row}
  await writeFile(join(root,'config.json'),JSON.stringify({dsh:{skills:{check:approved}}}))
  const service=await start()
  const calls=[]
  const host=connectWorker({skills},{root,interval:25,overrides:{
    inspect:capabilities,run:async({prompt})=>{calls.push(prompt);return '已核对'}
  }})
  const run=()=>service.adapters.execute({...task,to:'dsh',layer:'skill',target:'check'},AbortSignal.timeout(3000))
  try{
    assert.equal((await run()).text,'已核对')
    assert.match(calls[0],/只核对有来源的段落/)
    row.source='other'
    await assert.rejects(run())
    assert.equal(calls.length,1)
  }finally{await host.close()}
})

test('node daemon.mjs 在独立用户目录启动，子进程退出后目录可以重用',async t=>{
  const {root}=await fixture(t)
  const home=join(root,'.ai-bridge')
  const child=spawn(process.execPath,[fileURLToPath(new URL('../daemon.mjs',import.meta.url))],{
    stdio:'ignore',windowsHide:true,env:{...process.env,HOME:root,USERPROFILE:root,CODEX_HOME:join(root,'.codex')}
  })
  const done=once(child,'close')
  try{
    await until(async()=>Boolean(await readFile(join(home,'endpoint.json'),'utf8').catch(()=>'')))
    await assert.rejects(startDaemon({root:home,overrides:{inspect}}),/已运行/)
  }finally{child.kill();await done}
  const replacement=await startDaemon({root:home,overrides:{inspect}})
  await replacement.close()
})

test('同一工程允许只读并行，聊天与协作共用两个槽位，等待取消不会转发',async t=>{
  const {start}=await fixture(t)
  const resume=Promise.withResolvers()
  const calls=[]
  const service=await start(async(to,{prompt})=>{
    calls.push(prompt)
    await resume.promise
    return 'done'
  })
  try{
    for(const id of ['parallel-01','parallel-02']){
      await service.queue.rpc('dsh',{...task,id,request:id,action:'submit'})
      const row=(await service.state()).tasks.find(item=>item.id===id)
      await service.queue.action({...row,action:'approve'})
    }
    await until(()=>calls.length===2)
    const stop=new AbortController()
    const queued=service.adapters.execute({...task,to:'codex'},stop.signal)
    await sleep(50)
    stop.abort()
    await assert.rejects(queued)
    assert.deepEqual(calls.sort(),['parallel-01','parallel-02'])
  }finally{resume.resolve()}
  for(const id of calls)await service.queue.rpc('dsh',{project:task.project,id,action:'wait'})
})

test('受限文件任务按真实目录和文件区分，工程别名不能绕开冲突',async t=>{
  const {root}=await fixture(t)
  for(const file of ['a.txt','b.txt'])await writeFile(join(root,file),'素材')
  const projects={
    first:{root,files:['a.txt']},
    alias:{root:root+'/',files:['a.txt']},
    independent:{root,files:['b.txt']}
  }
  const resume=Promise.withResolvers()
  const adapters=routes({},{projects},{inspect,run:async()=>{await resume.promise;return '{"summary":"不修改"}'}})
  const q=broker(adapters)
  const {settings}=await q.state()
  await q.action({action:'settings',settings:{...settings,allowAgent:true}})
  const approve=async project=>{
    const id='demo-job-'+project
    await q.rpc('codex',{...task,project,id,mode:'agent',action:'submit'})
    const row=(await q.state()).tasks.find(item=>item.id===id)
    await q.action({...row,action:'approve'})
  }
  try{
    await approve('first')
    await assert.rejects(approve('alias'),/冲突/)
    await approve('independent')
  }finally{resume.resolve()}
  for(const project of ['first','independent']){
    const row=await q.rpc('codex',{id:'demo-job-'+project,project,action:'wait'})
    assert.equal(row.status,'completed')
  }
  q.close()
})

test('创作台经 HTTP 派发 DSH，重启后另一端读取同工程回执，模型只收到原文一次',async t=>{
  const {start,root,worker}=await fixture(t)
  const calls=[]
  const service=await start()
  const studio=async(from,action,data={})=>{
    const address=JSON.parse(await readFile(join(root,'endpoint.json'),'utf8'))
    const result=await fetch('http://127.0.0.1:'+address.port+'/studio',{
      method:'POST',headers:{'Content-Type':'application/json','X-Bridge-Studio':address.studio},
      body:JSON.stringify({from,action,root,studioRevision:3,modId:'Fixture',...data})
    })
    const value=await result.json()
    assert.equal(result.status,200,JSON.stringify(value))
    return value
  }
  worker(async opts=>{calls.push(opts.prompt);return 'DSH 模拟提案'})
  await until(async()=>(await status(service)).online)
  await studio('codex','bind',{confirm:true})
  const id='fixture-plan-01'
  const child={id,title:'测试',kind:'cards',request:task.request,to:'dsh',display:'background',
    snapshot:{name:'隐藏'.repeat(100000)},targetKey:'demo-key',dependsOn:[]}
  const {planId}=await studio('codex','plan',{children:[child]})
  await studio('codex','submit',{planId,confirm:true})
  await until(async()=>{
    const item=(await studio('codex','get',{id})).task
    assert.ok(!['failed','unknown'].includes(item.status),item.error)
    return item.status==='review'
  })
  assert.equal((await service.state()).projects.length,1)
  await service.close()
  await start()
  await studio('dsh','bind',{confirm:true})
  assert.equal((await studio('dsh','get',{id})).task.result,'DSH 模拟提案')
  assert.deepEqual(calls,[task.request])
})

test('DSH 完成时服务已退出，换执行进程仅补寄已完成回执，不重发原稿',async t=>{
  const {start,root,worker}=await fixture(t)
  const service=await start()
  const dir=join(root,'dsh-receipts')
  let called=0,closing
  const original=worker(async opts=>{
    called++
    await opts.onSession('saved-session')
    closing=service.close()
    return '仅保存此结果'
  })
  const studio=async(action,data={})=>{
    const address=JSON.parse(await readFile(join(root,'endpoint.json'),'utf8'))
    const response=await fetch('http://127.0.0.1:'+address.port+'/studio',{
      method:'POST',headers:{'Content-Type':'application/json','X-Bridge-Studio':address.studio},
      body:JSON.stringify({from:'codex',action,root,studioRevision:3,modId:'Receipt',...data})
    })
    const value=await response.json()
    assert.equal(response.status,200,JSON.stringify(value))
    return value
  }
  await until(async()=>(await status(service)).online)
  await studio('bind',{confirm:true})
  const id='receipt-test-01'
  const child={id,title:'测试',kind:'cards',request:'测试原稿',to:'dsh',display:'background',
    snapshot:{},targetKey:'demo-key',dependsOn:[]}
  const {planId}=await studio('plan',{children:[child]})
  await studio('submit',{planId,confirm:true})
  await until(()=>closing!==undefined)
  await closing
  await original.close()
  const files=await readdir(dir)
  assert.equal(files.length,1)
  const body=await readFile(join(dir,files[0]),'utf8')
  assert.doesNotMatch(body,/测试原稿/)
  const saved=JSON.parse(body)
  assert.equal(saved.id,id)
  assert.ok(saved.project&&saved.digest&&saved.executionId)
  assert.equal(saved.session,'saved-session')
  await start()
  assert.equal((await studio('get',{id})).task.status,'unknown')
  const broken='1000000000000-'+randomUUID()+'.json'
  const invalid=Date.now()+'-'+randomUUID()+'.json'
  await writeFile(join(dir,broken),body)
  await writeFile(join(dir,invalid),JSON.stringify({...saved,digest:'wrong',text:'错误摘要'}))
  const holder=join(dir,files[0])
  await rm(holder)
  worker(async()=>{called++;return '重复调用'})
  await until(async()=>!(await readdir(dir)).length)
  assert.equal((await studio('get',{id})).task.status,'unknown')
  await writeFile(holder,body)
  await until(async()=>(await studio('get',{id})).task.status==='review')
  assert.equal((await studio('get',{id})).task.result,'仅保存此结果')
  await until(async()=>!(await readdir(dir)).length)
  assert.equal(called,1)
})

test('本机临时回执七天后删除，其他文件和未到期回执保持原样',async t=>{
  const {root}=await fixture(t)
  const dir=join(root,'dsh-receipts')
  await mkdir(dir)
  const now=Date.now(),ttl=7*86400000
  const expired=now+'-'+randomUUID()
  const current=(now+1)+'-'+randomUUID()+'.json'
  for(const file of [expired+'.tmp',expired+'.json',current,'notes.txt'])await writeFile(join(dir,file),'test')
  assert.deepEqual(await receipts(root,now+ttl),[join(dir,current)])
  assert.deepEqual((await readdir(dir)).sort(),[current,'notes.txt'].sort())
})
