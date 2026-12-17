import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {createPlatform} from '../platform.mjs'
import {openStore} from '../store.mjs'
import {planBatch} from '../scheduler.mjs'
import {DatabaseSync} from 'node:sqlite'
import {readFile} from 'node:fs/promises'

test('a newer service never inherits legacy project bindings or dispatches their queue',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'bridge-upgrade-')))
  const file=join(root,'studio-v1.sqlite')
  const old=new DatabaseSync(file)
  old.exec('CREATE TABLE members(project TEXT,host TEXT,PRIMARY KEY(project,host));CREATE TABLE tasks(id TEXT PRIMARY KEY,project TEXT,revision TEXT,data TEXT NOT NULL)')
  old.prepare('INSERT INTO tasks VALUES(?,?,?,?)').run('legacy-job','legacy','r',JSON.stringify({
    id:'legacy-job',project:'legacy',revision:'r',status:'queued',dependsOn:[],to:'dsh',display:'background',timeoutMs:5000,request:'old'
  }))
  old.exec("INSERT INTO members VALUES('legacy','dsh')")
  old.close()
  const before=await readFile(file)
  const db=openStore(root)
  let calls=0
  const b=createPlatform({root,store:db,queue:{},adapters:{
    inspect:async()=>({dsh:{online:true,background:true,models:['demo']}}),
    execute:async()=>{calls++;return {text:'old'}}
  }})
  t.after(async()=>{await b.close();await rm(root,{recursive:true,force:true})})
  await sleep(50)
  assert.equal(calls,0)
  assert.equal(db.bound('legacy','dsh'),false)
  assert.deepEqual(db.rows(),[])
  assert.deepEqual(await readFile(file),before)
})

const child=(fields={})=>({id:randomUUID(),title:'示例',kind:'cards',request:'材料',to:'dsh',display:'background',
  snapshot:{name:'Example'},targetKey:randomUUID(),dependsOn:[],...fields})
async function demo(t,execute=async t=>({text:'reply '+t.title})){
  const root=await realpath(await mkdtemp(join(tmpdir(),'bridge-plan-')))
  const hosts={codex:{available:true,models:[]},dsh:{online:true,available:true,background:true,models:['demo/model']}}
  const options={root,adapters:{inspect:async()=>hosts,execute},queue:{enabled:()=>true}}
  let b=createPlatform(options)
  const call=(from,action,args={})=>b.rpc({from,root,modId:'Demo',action,...args})
  const a=(...x)=>call('codex',...x),d=(...x)=>call('dsh',...x)
  t.after(async()=>{await b.close();await rm(root,{recursive:true,force:true})})
  await a('bind',{confirm:true})
  async function start(children){
    const plan=await a('plan',{children})
    return a('submit',{planId:plan.planId,confirm:true})
  }
  async function wait(id,status='review'){
    for(let n=0;n<100;n++){
      const {task}=await a('get',{id})
      if(task.status===status)return task
      await sleep(15)
    }
    assert.fail(JSON.stringify(await a('list')))
  }
  return {root,a,d,hosts,start,wait,restart:async()=>{await b.close();b=createPlatform(options)}}
}
test('binding, durable reply, no reissue, exact project',async t=>{
  let runs=0
  const f=await demo(t,async()=>{runs++;return {text:'持久结果'}})
  const c=child()
  await f.start([c]);await f.wait(c.id)
  await assert.rejects(f.d('list'))
  await f.d('bind',{confirm:true})
  assert.equal((await f.d('get',{id:c.id})).task.result,'持久结果')
  await f.restart()
  assert.equal((await f.d('get',{id:c.id})).task.result,'持久结果')
  await assert.rejects(f.a('get',{id:c.id,modId:'Other'}))
  assert.equal(runs,1)
})
test('parallel slots and dependencies; no auto-send while disconnected',async t=>{
  const gate=Promise.withResolvers(),calls=[]
  const f=await demo(t,async task=>{calls.push(task.title);await gate.promise;return {text:'ok'}})
  const a=child({title:'A'}), b=child({title:'B'}), c=child({title:'C',dependsOn:[a.id]})
  const p=await f.a('plan',{children:[a,b,c]})
  f.hosts.dsh.online=false
  await assert.rejects(f.a('submit',{confirm:true,planId:p.planId}))
  assert.equal(calls.length,0)
  f.hosts.dsh.online=true
  await f.start([a,b,c]);await f.wait(b.id,'running')
  assert.deepEqual(calls.sort(),['A','B'])
  gate.resolve()
  const blocked=await f.wait(c.id,'blocked')
  assert.equal(calls.length,2)
  const dep=await f.a('dependency',{id:c.id})
  assert.ok(dep.extra.includes('ok'))
  await f.a('dependency',{id:c.id,stamp:dep.stamp,revision:blocked.revision,confirm:true})
  await f.wait(c.id)
  assert.deepEqual(calls,['A','B','C'])
})
test('chained approval pauses descendants without permanently invalidating them',async t=>{
  const f=await demo(t),a=child(),b=child({dependsOn:[a.id]}),c=child({dependsOn:[b.id]})
  await f.start([a,b,c])
  await f.wait(b.id,'blocked')
  const tick=child()
  await f.start([tick]);await f.wait(tick.id)
  assert.equal((await f.a('get',{id:c.id})).task.status,'waiting')
  for(const {id} of [b,c]){
    const r=await f.wait(id,'blocked')
    assert.ok(r.awaitingDependency)
    const {stamp}=await f.a('dependency',{id})
    await f.a('dependency',{id,stamp,revision:r.revision,confirm:true})
    await f.wait(id)
  }
})
test('unchanged output survives approval, changed output requires a new decision without another model call',async t=>{
  const calls=[]
  const f=await demo(t,async r=>{calls.push(r.id);return {text:r.id}})
  const a=child(),b=child({dependsOn:[a.id]})
  await f.start([a,b])
  const paused=await f.wait(b.id,'blocked')
  const dep=await f.a('dependency',{id:b.id})
  await f.a('dependency',{id:b.id,revision:paused.revision,stamp:dep.stamp,confirm:true,interfaceText:'接口 A'})
  const done=await f.wait(b.id)
  const db=openStore(f.root)
  const parent=db.get(done.project,a.id)
  db.transition(a.id,parent.revision,'review','review',{result:'修订成果'})
  db.close()
  const args={id:b.id,revision:done.revision,operation:'apply',undo:{kind:'design'}}
  await assert.rejects(f.a('claim',args))
  const next=await f.a('dependency',{id:b.id})
  assert.match(next.previous,/接口 A/)
  assert.match(next.extra,/修订成果/)
  await assert.rejects(f.a('dependency',{...args,stamp:dep.stamp,confirm:true}))
  await f.a('dependency',{...args,stamp:next.stamp,confirm:true,interfaceText:'接口 B'})
  const fresh=await f.wait(b.id)
  await assert.rejects(f.a('claim',args))
  assert.ok((await f.a('claim',{...args,revision:fresh.revision})).claim)
  assert.equal(calls.length,2)
})
test('two clients cannot claim same write; recovery after lost receipt',async t=>{
  const f=await demo(t);await f.d('bind',{confirm:true})
  const c=child();await f.start([c])
  const {revision}=await f.wait(c.id)
  const data={id:c.id,revision,operation:'apply',undo:{before:'x'}}
  const token=await f.a('claim',data)
  const writing=(await f.d('get',{id:c.id})).task
  await assert.rejects(f.d('reconcile',{id:c.id,revision:writing.revision,observed:'before'}))
  await assert.rejects(f.d('claim',data))
  await assert.rejects(f.d('finish',{id:c.id,claim:token.claim,summary:'duplicate'}))
  await f.restart()
  const {task}=await f.d('get',{id:c.id})
  assert.equal(task.status,'unknown')
  assert.deepEqual(task.undo,{before:'x'})
  await f.d('reconcile',{id:c.id,revision:task.revision,observed:'after'})
  assert.equal((await f.a('get',{id:c.id})).task.status,'applied')
  await assert.rejects(f.a('claim',data))
})
test('cycles, forbidden scope, aliases and budget',async t=>{
  const f=await demo(t)
  const a=child(),b=child({dependsOn:[a.id]})
  assert.throws(()=>planBatch('project',[{...a,dependsOn:[b.id]},b]))
  assert.throws(()=>planBatch('project',[a,b],{maxRequests:1}))
  await assert.rejects(f.a('plan',{children:[{...a,mode:'agent'}]}))
  await assert.rejects(f.a('plan',{children:[{...a,to:'codex',display:'visible'}]}))
  await assert.rejects(f.a('plan',{children:[{...a,engine:'workflow'}]}))
  f.hosts.dsh.engines=['workflow']
  const approved=await f.a('plan',{children:[{...a,engine:'workflow'}]})
  f.hosts.dsh.engines=[]
  await assert.rejects(f.a('submit',{planId:approved.planId,confirm:true}))
  f.hosts.dsh.models=[]
  await assert.rejects(f.a('plan',{children:[{...a,display:'visible'}]}))
  await assert.rejects(f.a('plan',{children:[a]}))
})
test('ignores late results, blocks automatic retry',async t=>{
  const gate=Promise.withResolvers()
  const f=await demo(t,async()=>{await gate.promise;return {text:'late'}})
  const a=child();await f.start([a]);await f.wait(a.id,'running')
  await f.a('cancel',{id:a.id,confirm:true});gate.resolve()
  const job=await f.wait(a.id,'unknown')
  assert.equal(job.result,undefined)
  await assert.rejects(f.a('retry',{id:a.id,confirm:true}))
  await f.a('resolve',{id:a.id,confirm:true})
  await f.wait(a.id,'closed')
})
test('abandoned write can be reconciled under project lock after lease, without daemon restart',async t=>{
  const f=await demo(t), c=child()
  await f.start([c])
  const {revision}=await f.wait(c.id)
  await f.a('claim',{id:c.id,revision,operation:'apply',undo:{before:'x'}})
  const db=openStore(f.root)
  const job=db.rows()[0]
  const expired=db.transition(c.id,job.revision,'applying','applying',{claimAt:Date.now()-90000})
  db.close()
  await f.a('reconcile',{id:c.id,revision:expired.revision,observed:'before'})
  await f.wait(c.id)
})
test('purging an applied child retains the parent undo guard',async t=>{
  const f=await demo(t),a=child(),b=child({dependsOn:[a.id]})
  await f.start([a,b])
  const parent=await f.wait(a.id)
  const db=openStore(f.root)
  try{
    const saved=db.transition(a.id,parent.revision,'review','applied')
    const child=db.get(parent.project,b.id)
    db.transition(b.id,child.revision,child.status,'applied')
    await f.a('purge',{id:b.id,confirm:true})
    await assert.rejects(f.a('claim',{id:a.id,revision:saved.revision,operation:'undo',undo:{}}),/依赖/)
  }finally{db.close()}
})
test('expiry deletes stored content and preserves minimal accounting',async t=>{
  const f=await demo(t)
  const c=child();await f.start([c]);await f.wait(c.id)
  const db=openStore(f.root)
  assert.equal((await f.a('list')).tasks[0].result,undefined)
  db.purge(Date.now()+8*86400_000)
  assert.ok(!(await f.a('get',{id:c.id})).task.purged)
  const job=db.rows()[0]
  db.transition(job.id,job.revision,'review','applied')
  db.purge(Date.now()+8*86400_000)
  assert.ok((await f.a('get',{id:c.id})).task.purged)
  assert.equal((await f.a('get',{id:c.id})).task.result,undefined)
  db.close()
})
test('模型偏好双端共享，项目隔离，旧设置与计划失效',async t=>{
 const f=await demo(t)
 const empty=(await f.a('status')).settings
 assert.equal((await f.d('status')).settings,undefined)
 await f.d('bind',{confirm:true})
 const plan=await f.a('plan',{children:[child()],settingsRevision:empty.revision})
 const profile={dsh:{model:'test/model',effort:''}}
 const {settings}=await f.a('model-save',{confirm:true,settings:{...empty,project:profile,templates:[{name:'文档识别',profile}]}})
 assert.deepEqual((await f.d('status')).settings,settings)
 await assert.rejects(f.a('model-save',{confirm:true,settings:empty}))
 await assert.rejects(f.a('submit',{confirm:true,planId:plan.planId}))
 await f.a('bind',{modId:'Sample',confirm:true})
 const other=(await f.a('status',{modId:'Sample'})).settings
 assert.deepEqual(other.project,{})
 assert.deepEqual(other.templates,settings.templates)
 await f.restart()
 assert.deepEqual((await f.d('status')).settings,settings)
})
test('确认前模型失效被阻止，明确回报不符隔离、后续复核阻塞，用量采纳合法字段',async t=>{
 const executed=[]
 const f=await demo(t,async c=>{executed.push(c);return {text:'不可用于后续',reportedModel:'wrong',usage:{inputTokens:32,outputTokens:4,cachedInputTokens:7,private:'ignored'}}})
 const spec={id:'fake',label:'Fake',efforts:['high']}
 f.hosts.codex={available:true,models:['fake'],modelOptions:[spec]}
 const a=child({to:'codex',choice:{model:'fake',effort:'high'}})
 const b=child({kind:'audit',dependsOn:[a.id]})
 const p=await f.a('plan',{children:[a,b]})
 spec.efforts=[]
 await assert.rejects(f.a('submit',{planId:p.planId,confirm:true}))
 assert.equal(executed.length,0)
 spec.efforts=['high']
 await f.start([a,b])
 const task=await f.wait(a.id,'stale')
 await f.wait(b.id,'blocked')
 assert.equal(executed.length,1)
 assert.equal(task.result,undefined)
 assert.equal(task.reportedModel,'wrong')
 assert.ok(task.durationMs>=0)
 assert.deepEqual(task.usage,{inputTokens:32,outputTokens:4,cachedInputTokens:7})
})
