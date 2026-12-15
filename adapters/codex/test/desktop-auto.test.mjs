import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js'
import {createServer} from '../src/server.mjs'
import {createDesktopTasks} from '../src/desktop-tasks.mjs'
import {teamRoles} from '../src/recognition-stages.mjs'
import {defaultOptions} from '../src/shell/recognition-options.mjs'

const jobs=prompt=>prompt.split('\n').filter(line=>line.startsWith('{')).map(line=>JSON.parse(line))
async function setup(t,mode='team'){
  const workspace=await mkdtemp(path.join(tmpdir(),'studio-auto-'))
  const config={workspace,data:path.join(workspace,'data'),recognitionArea:path.join(workspace,'识别区'),recognitionProjectId:randomUUID()}
  const pending=[],controller=new AbortController()
  t.after(async()=>{
    controller.abort()
    await Promise.allSettled(pending)
    await rm(workspace,{recursive:true,force:true})
  })
  await mkdir(config.recognitionArea)
  const open=(overrides={})=>createDesktopTasks({...config,...overrides},{pollMs:10})
  const panel=open(),worker=open(),batchId=randomUUID()
  const tasks=(mode==='team'?[...teamRoles,'audit']:[mode]).map(role=>({role,jobId:randomUUID(),taskId:randomUUID(),dispatchKey:randomUUID()}))
  const request={tasks,mode,modId:'Example',settings:{...defaultOptions,instruction:'secret-author-request'},deadline:Date.now()+60000}
  const args=(i=0)=>{
    const {jobId,taskId,dispatchKey,role}=tasks[i]
    return {jobId,taskId,mode,role:mode==='team'?role:undefined,modId:request.modId,settings:request.settings,
      automatic:{dispatchKey,...(mode==='team'?{batchId}:{}),...(i===0&&mode==='team'?{auditId:tasks[3].taskId}:{})},deadline:request.deadline,
      signal:controller.signal,docs:[{}],root:path.join(workspace,'private-mod-folder'),prompt:'private-source-text',
      schema:{type:'object',properties:{items:{type:'array',items:{type:'string'}}},required:['items']}}
  }
  async function start(i=0,changes={}){
    const {promise,resolve,reject}=Promise.withResolvers()
    const done=panel.runner('recognition')({...args(i),...changes,onStarted:resolve})
    done.catch(reject)
    pending.push(done)
    assert.equal(await promise,tasks[i].taskId)
    return {done}
  }
  const prompt=panel.automaticPrompt(request)
  const observe=(params=jobs(prompt)[0],threadId=randomUUID())=>{
    const detail={id:threadId,hostId:'local',title:params.title,model:params.model,reasoningEffort:params.thinking,cwd:config.recognitionArea}
    return {threadId,detail,listed:{...detail,projectId:config.recognitionProjectId}}
  }
  const {taskId:id,dispatchKey:key}=tasks[0]
  const poll=()=>worker.dispatch(id,key)
  async function finishFirst(){
    const {done}=await start()
    const {threadId,nextRead:{token}}=await worker.handoff(id,key,observe())
    assert.equal((await worker.read(id,token)).status,'waiting')
    await panel.release({...args(),id,automatic:true,confirm:true,threadId,projectId:config.recognitionProjectId})
    assert.equal((await worker.read(id,token)).role,teamRoles[0])
    await worker.complete(id,token,{items:[]})
    assert.deepEqual(await done,{items:[]})
    return threadId
  }
  return {panel,worker,config,request,tasks,prompt,open,args,start,observe,id,key,poll,finishFirst}
}

test('automatic area preflight requires the original, non-overlapping pinned directory',async t=>{
  const {panel,args,open,config}=await setup(t)
  const {root}=args()
  assert.equal(await panel.validateAutomaticArea(root),config.recognitionArea)
  await assert.rejects(open({recognitionProjectId:undefined}).validateAutomaticArea(root),/失效/)
  await assert.rejects(panel.validateAutomaticArea(config.workspace),/失效/)
  await assert.rejects(open({excludedRoots:[config.recognitionArea]}).validateAutomaticArea(root),/失效/)
  await assert.rejects(open({recognitionArea:path.join(config.workspace,'gone','识别区')}).validateAutomaticArea(root),{code:'ENOENT'})
})

test('two team handoffs racing with one thread can bind only one task',async t=>{
  const {start,prompt,tasks,open,observe,panel,args}=await setup(t)
  await start(0)
  await start(1)
  const threadId=randomUUID()
  const calls=jobs(prompt).slice(0,2).map((params,i)=>
    open().handoff(tasks[i].taskId,tasks[i].dispatchKey,observe(params,i?threadId.toUpperCase():threadId)))
  const replies=await Promise.allSettled(calls)
  assert.equal(replies.filter(r=>r.status==='fulfilled').length,1)
  const loser=replies.findIndex(r=>r.status==='rejected')
  assert.match(replies[loser].reason.message,/已交接/)
  assert.equal((await panel.next(args(loser))).threadId,undefined)
  assert.equal((await panel.next(args(1-loser))).threadId.toLowerCase(),threadId)
})

test('a pause after audit issue keeps exactly one instruction and still gates handoff',async t=>{
  const {start,panel,worker,args,config,id,key,observe,tasks,poll,finishFirst}=await setup(t)
  const originalThread=await finishFirst()
  await start(3)
  const dispatcher=createDesktopTasks(config,{checkpoint:async name=>{
    assert.equal(name,'after-issued')
    await panel.recognitionControl(args(),'pause')
    await panel.recognitionControl(args(3),'pause')
  }})
  const {status,instructions}=await dispatcher.dispatch(id,key)
  assert.equal(status,'paused')
  assert.match(instructions,/禁止现在建聊天.*不再查询 dispatch/)
  const [params]=jobs(instructions)
  const bind=thread=>worker.handoff(tasks[3].taskId,tasks[3].dispatchKey,observe(params,thread))
  await assert.rejects(bind(),/暂停/)
  await panel.recognitionControl(args(),'resume')
  await panel.recognitionControl(args(3),'resume')
  assert.equal((await poll()).status,'sent')
  await assert.rejects(bind(originalThread),/已交接/)
  assert.equal((await bind()).nextRead.id,tasks[3].taskId)
})

test('cancellation after audit issue still suppresses the instruction',async t=>{
  const {start,panel,args,config,id,key,finishFirst}=await setup(t)
  await finishFirst()
  await start(3)
  const dispatcher=createDesktopTasks(config,{checkpoint:()=>panel.recognitionControl(args(3),'cancel')})
  await assert.rejects(dispatcher.dispatch(id,key),/取消/)
})

test('team audit refuses a new batch and recovery verifies the thread claim',async t=>{
  const {start,config,open,args,finishFirst,poll}=await setup(t)
  const threadId=await finishFirst()
  const {automatic}=args()
  await start(3,{automatic:{...args(3).automatic,batchId:randomUUID()}})
  await assert.rejects(poll(),/失效/)
  const claim=path.join(config.data,'codex','desktop-ai-pinned','thread-'+automatic.batchId+'-'+threadId+'.json')
  await writeFile(claim,JSON.stringify(randomUUID()))
  await assert.rejects(open().runner('recognition')({...args(),recover:true}),/失效/)
  await assert.rejects(poll(),/失效/)
})

for(const mode of ['quick','deep','team'])test('automatic '+mode+' dispatch scopes the prompt and still requires a panel release',async t=>{
  const {panel,worker,config,request,tasks,prompt,open,args,start,observe,id,key,poll}=await setup(t,mode)
  assert.equal(panel.automaticReady,true)
  for(const overrides of [{recognitionProjectId:undefined},{recognitionArea:undefined},{recognitionProjectId:'bad'}]){
    const unbound=open(overrides)
    assert.equal(unbound.automaticReady,false)
    assert.throws(()=>unbound.automaticPrompt(request),/失效/)
    await assert.rejects(unbound.runner('recognition')(args()),/失效/)
  }
  assert.doesNotMatch(prompt,/private-|secret-|回面板核对放行/)
  assert.equal(jobs(prompt).length,mode==='team'?3:1)
  assert.equal(prompt.match(/send_message_to_thread/g).length,jobs(prompt).length)
  jobs(prompt).forEach((job,i)=>{
    assert.equal(job.target.projectId,config.recognitionProjectId)
    assert.ok(job.title.endsWith(tasks[i].taskId.slice(0,8)))
    assert.doesNotMatch(job.prompt,/token|handoff|private-|secret-/)
    assert.ok(prompt.includes('operation="handoff",id='+tasks[i].taskId+',token='+tasks[i].dispatchKey))
  })
  if(mode==='team'){
    assert.ok(prompt.includes('operation="dispatch",id='+id+',token='+key))
    assert.ok(!prompt.includes(tasks[3].dispatchKey)&&!prompt.includes(tasks[3].taskId))
  }else assert.doesNotMatch(prompt,/operation="dispatch"/)
  await start()
  const next=await panel.next(args())
  assert.equal(next.automatic,true)
  assert.equal(next.id,id)
  assert.equal(next.projectId,config.recognitionProjectId)
  for(const field of ['url','manualTarget','token','dispatchKey'])assert.ok(!Object.hasOwn(next,field))
  if(mode==='team')assert.equal((await poll()).status,'waiting')
  else await assert.rejects(poll(),/失效/)
  const wrong=observe()
  wrong.listed.projectId=randomUUID()
  await assert.rejects(worker.handoff(id,key,wrong),/不匹配/)
  const observed=observe()
  const {prompt:instruction,threadId,nextRead:{token}}=await worker.handoff(id,key,observed)
  assert.match(instruction,/自动核对放行/)
  await assert.rejects(worker.handoff(id,key,observed),/已交接/)
  await assert.rejects(worker.read(id,key),/失效/)
  const approved={...args(),id,automatic:true,confirm:true,threadId,projectId:config.recognitionProjectId}
  await assert.rejects(panel.release(approved),/尚未收到/)
  const wait=await worker.read(id,token)
  assert.match(wait.instructions,/自动核对放行/)
  assert.equal(wait.prompt,undefined)
  assert.equal((await panel.next(args())).requested,true)
  await assert.rejects(panel.release({...approved,automatic:false}),/失效/)
  await assert.rejects(worker.release(approved),/失效/)
  await panel.release(approved)
  assert.match((await worker.read(id,token)).prompt,/private-source-text/)
})

test('dispatch polls only the lead and issues one audit instruction across MCP clients',async t=>{
  const {worker,panel,args,start,observe,id,key,tasks,poll,finishFirst,open}=await setup(t)
  await finishFirst()
  await assert.rejects(worker.dispatch(id,randomUUID()),/失效/)
  assert.equal((await poll()).status,'waiting')
  await panel.recognitionControl(args(),'pause')
  assert.equal((await poll()).status,'paused')
  await panel.recognitionControl(args(),'resume')
  await start(1)
  await assert.rejects(worker.dispatch(tasks[1].taskId,tasks[1].dispatchKey),/失效/)
  await start(3)
  const {taskId:auditId,dispatchKey:auditKey}=tasks[3]
  await panel.recognitionControl(args(3),'pause')
  assert.equal((await poll()).status,'paused')
  await panel.recognitionControl(args(3),'resume')
  const server=createServer({studio:{parameters:{type:'object',properties:{}}},html:'',desktopTasks:worker})
  const client=new Client({name:'dispatcher',version:'1.0.0'})
  const [back,front]=InMemoryTransport.createLinkedPair()
  await server.connect(back)
  await client.connect(front)
  t.after(async()=>{await client.close();await server.close()})
  const call=()=>client.callTool({name:'creation_studio_ai_task',arguments:{operation:'dispatch',id,token:key}})
  const results=await Promise.all([call(),call()])
  const issued=results.filter(r=>r.structuredContent.status==='ready')
  assert.equal(issued.length,1)
  const data=JSON.parse(issued[0].content[0].text)
  assert.deepEqual(data,issued[0].structuredContent)
  assert.ok(data.instructions.includes('id='+auditId+',token='+auditKey))
  assert.doesNotMatch(data.instructions,/secret-|private-/)
  assert.equal((await open().dispatch(id,key)).status,'sent')
  const [params]=jobs(data.instructions)
  assert.match(params.title,/统一复核/)
  const handoff=await worker.handoff(auditId,auditKey,observe(params))
  assert.equal(handoff.nextRead.id,auditId)
  await panel.recognitionControl(args(3),'cancel')
  await assert.rejects(poll(),/取消/)
})

test('automatic recovery rejects changed credentials, audit binding or deadline and never recreates a draft',async t=>{
  const {open,args,finishFirst,key,id,config,poll}=await setup(t)
  await finishFirst()
  const automatic=args().automatic
  const recover=changes=>open().runner('recognition')({...args(),recover:true,...changes})
  for(const changes of [{automatic:undefined},{automatic:{dispatchKey:key}},{automatic:{...automatic,dispatchKey:randomUUID()}},
    {automatic:{...automatic,batchId:undefined}},{automatic:{...automatic,batchId:randomUUID()}},
    {automatic:{...automatic,auditId:randomUUID()}},{deadline:args().deadline+1000}])await assert.rejects(recover(changes),/失效/)
  assert.deepEqual(await recover({}),{items:[]})
  const file=path.join(config.data,'codex','desktop-ai-pinned',id,'task.json')
  const record=JSON.parse(await readFile(file,'utf8'))
  await writeFile(file,JSON.stringify({...record,expires:Date.now()-1}))
  await assert.rejects(poll(),/失效/)
})

test('incomplete automatic records cannot fall back to a fresh manual draft',async t=>{
  const {args,start,panel,config,id,open,poll}=await setup(t)
  await start()
  await assert.rejects(open({recognitionProjectId:randomUUID()}).next(args()),/绑定|失效/)
  const file=path.join(config.data,'codex','desktop-ai-pinned',id,'task.json')
  const record=JSON.parse(await readFile(file,'utf8'))
  for(const damaged of [{automatic:undefined},{automaticDeadline:undefined},{dispatchKey:randomUUID()}]){
    await writeFile(file,JSON.stringify({...record,...damaged}))
    await assert.rejects(panel.next(args()),/失效/)
    await assert.rejects(poll(),/失效/)
  }
})

for(const change of ['root','modId','deadline'])test('audit rejects a changed '+change+' even at the reserved ID',async t=>{
  const {finishFirst,poll,start,args}=await setup(t)
  await finishFirst()
  await start(3,{[change]:change==='deadline'?args().deadline+10:args()[change]+'-other'})
  await assert.rejects(poll(),/失效/)
})
