import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {DatabaseSync} from 'node:sqlite'
import {broker} from '../broker.mjs'
import {openChatStore} from '../chat-store.mjs'

const submit={action:'submit',id:'fixture-01',request:'仅本次测试的材料'}
const get={action:'get',id:submit.id}
const ttl=7*86400000
async function fixture(t,execute=async()=>({text:'仅本次测试的结果'}),targets){
  const root=await mkdtemp(join(tmpdir(),'bridge-chat-'))
  const file=join(root,'tasks.json')
  let time=Date.now(),queue,scope='测试',calls=0
  const routes={scope:()=>scope,inspect:async()=>({}),targets,execute:(...args)=>{calls++;return execute(...args)}}
  function start(){
    queue?.close()
    queue=broker(routes,file,openChatStore(root,()=>time))
    return queue
  }
  t.after(async()=>{queue?.close();await rm(root,{recursive:true,force:true})})
  return {start,root,file,calls:()=>calls,advance:n=>{time+=n},scope:value=>{scope=value}}
}
async function approve(queue){
  await queue.rpc('codex',submit)
  const [item]=(await queue.state()).tasks
  await queue.action({...item,action:'approve'})
}
async function finish(queue){
  await approve(queue)
  return queue.rpc('codex',{...get,action:'wait'})
}
test('重启后原会话凭编号取回，同编号不能换参数、身份或权限，元数据不含正文',async t=>{
  const f=await fixture(t)
  const first=f.start()
  assert.equal((await finish(first)).status,'completed')
  first.close()
  const db=new DatabaseSync(join(f.root,'chat.sqlite'),{readOnly:true})
  try{
    assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM tasks').all()),/仅本次测试/)
  }finally{db.close()}
  const again=f.start()
  assert.equal((await again.rpc('codex',get)).result,'仅本次测试的结果')
  await assert.rejects(again.rpc('codex',get,'other'))
  await assert.rejects(again.rpc('dsh',get))
  for(const change of [{mode:'agent'},{display:'visible'},{request:'其他'}])
    await assert.rejects(again.rpc('codex',{...submit,...change}))
  assert.equal((await again.rpc('codex',submit)).status,'completed')
  assert.equal(f.calls(),1)
})
test('旧 tasks.json 只读迁移一次，保留停用设置和开关，旧写入中断标记待核实',async t=>{
  const f=await fixture(t)
  const original=JSON.stringify({settings:{enabled:false,allowTools:true},tasks:[
    {id:'legacy-01',status:'applying',request:'旧正文',result:'不可恢复'}]})
  await writeFile(f.file,original)
  const q=f.start()
  assert.equal(q.enabled(),false)
  const {tasks:[row],settings}=await q.state()
  assert.equal(row.legacy,true)
  assert.equal(row.status,'unknown')
  assert.equal(row.request,undefined)
  assert.equal(row.result,undefined)
  assert.equal(settings.allowTools,true)
  await assert.rejects(q.action({...row,action:'cancel'}))
  await q.action({action:'settings',settings:{...settings,enabled:true}})
  assert.equal(f.start().enabled(),true)
  assert.equal(await readFile(f.file,'utf8'),original)
})
test('终态七天后自动清除，手动清除保留占用编号，未审批材料不受影响',async t=>{
  for(const manual of [false,true]){
    const f=await fixture(t)
    const q=f.start()
    await finish(q)
    const [row]=(await q.state()).tasks
    await q.rpc('codex',{...submit,id:'other-task'})
    f.advance(ttl-1)
    assert.ok((await q.rpc('codex',get)).result)
    if(manual)await q.action({...row,action:'purge'})
    else f.advance(1)
    assert.equal((await q.rpc('codex',get)).result,undefined)
    const restored=f.start()
    const {tasks}=await restored.state()
    const cleared=tasks.find(task=>task.id===row.id)
    assert.equal(cleared.purged,true)
    assert.equal(cleared.request,undefined)
    assert.equal(cleared.result,undefined)
    assert.equal(tasks.find(task=>task.id==='other-task').request,submit.request)
    assert.equal((await restored.rpc('codex',submit)).status,'completed')
    assert.equal(f.calls(),1)
  }
})
test('未审批任务可恢复但配置变化不可批准，已发任务断开变为未知，拒收迟到结果',async t=>{
  const delayed=Promise.withResolvers()
  const f=await fixture(t,()=>delayed.promise)
  await f.start().rpc('codex',submit)
  const q=f.start()
  const [row]=(await q.state()).tasks
  assert.equal(row.status,'pending')
  f.scope('不同的权限')
  await assert.rejects(q.action({...row,action:'approve'}))
  f.scope('测试')
  await q.action({...row,action:'approve'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.calls(),1)
  const restored=f.start()
  delayed.resolve({text:'迟到结果'})
  await new Promise(resolve=>setImmediate(resolve))
  const value=await restored.rpc('codex',submit)
  assert.equal(value.status,'unknown')
  assert.equal(value.result,undefined)
  assert.equal(f.calls(),1)
})

test('外部工具返回未知时重启仍占用目标，人工核实释放后才可继续',async t=>{
  const f=await fixture(t,async()=>{throw Error('未确认')},()=>['同一工具'])
  const q=f.start()
  const {settings}=await q.state()
  await q.action({action:'settings',settings:{...settings,allowTools:true}})
  const sample={...submit,layer:'tool',target:'fixture',request:'{}'}
  await q.rpc('codex',sample)
  const [first]=(await q.state()).tasks
  await q.action({...first,action:'approve'})
  assert.equal((await q.rpc('codex',{...get,action:'wait'})).status,'unknown')
  const restored=f.start()
  await restored.rpc('codex',{...sample,id:'fixture-02'})
  const [next,blocked]=(await restored.state()).tasks
  assert.equal(blocked.blocked,true)
  await assert.rejects(restored.action({...next,action:'approve'}),/冲突/)
  await assert.rejects(restored.action({...first,action:'release'}))
  await restored.action({...blocked,action:'release'})
  await assert.rejects(restored.action({...blocked,action:'release'}))
  await restored.action({...next,action:'approve'})
  await restored.rpc('codex',{id:next.id,action:'wait'})
  assert.equal(f.calls(),2)
})
